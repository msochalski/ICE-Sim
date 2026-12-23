// The picture: camera, light, motion blur and the time scale of the visible crank (spec 8.2 and 8.4).
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Engine3D } from "./engine3d.ts";
import { Rotary3D } from "./rotary3d.ts";
import { TwoStroke3D } from "./twostroke3d.ts";
import type { EngineModel, Housing, Pose } from "./model.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { Pacer } from "./pace.ts";
import { lighten } from "./shapes.ts";
export type Camera = "engine" | "front" | "exhaust" | "boost" | "tail";
export class EngineView {
  engine: EngineModel | null = null; readonly pacer = new Pacer(matchMedia("(pointer: coarse)").matches ? 2 : 0); /* phones start with less and work their way up */ get fps() { return this.pacer.fps; } /** pictures averaged in the last frame */ samples = 1;
  /** false: nothing is drawn, for example while the picture is scrolled out of view */ visible = true; private skip = 1; private count = 0; private calmAt = 0;
  private r: T.WebGLRenderer; private scene = new T.Scene(); private cam = new T.PerspectiveCamera(30, 1, 0.05, 60); private orbit: OrbitControls; private canvas: HTMLCanvasElement;
  private one: T.WebGLRenderTarget; private sum: T.WebGLRenderTarget; private quad: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>; private out: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>; private flatCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); private flatScene = new T.Scene(); private outScene = new T.Scene();
  private lastDeg = 0; private seen = new Float64Array(9); private key = new Float64Array(9); private groundAt = -1e9; private heavy = false; private madeAt = 0; private dirty = true; private lastTime = 0; private density = 1; private housing: Housing = "cut"; private pipesOn = true; private ground = "";
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas; const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; this.density = Math.min(2, devicePixelRatio);
    const pm = new T.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose(); this.scene.environmentIntensity = 0.75;
    const key = new T.DirectionalLight(0xfff4ea, 2.0); key.position.set(2.5, 3, 2.5); const back = new T.DirectionalLight(0xdfe8ff, 0.9); back.position.set(-3, 1.5, -2); this.scene.add(key, back);
    const opt = { type: T.HalfFloatType, magFilter: T.NearestFilter, minFilter: T.NearestFilter }; this.one = new T.WebGLRenderTarget(1, 1, opt); this.sum = new T.WebGLRenderTarget(1, 1, { ...opt, depthBuffer: false });
    const vs = "varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }";
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ vertexShader: vs, fragmentShader: "uniform sampler2D t; uniform float w; varying vec2 v; void main(){ vec4 c=texture2D(t,v); gl_FragColor=vec4(min(c.rgb,vec3(20.)),c.a)*w; }", uniforms: { t: { value: this.one.texture }, w: { value: 1 } }, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor, depthTest: false, depthWrite: false, toneMapped: false })); this.flatScene.add(this.quad);
    this.out = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ vertexShader: vs, fragmentShader: "uniform sampler2D t; uniform vec3 bg; varying vec2 v; void main(){ vec4 c=texture2D(t,v); gl_FragColor=vec4(c.rgb/max(c.a,1e-4),1.);\n#include <tonemapping_fragment>\ngl_FragColor.rgb=mix(bg,gl_FragColor.rgb,min(1.,c.a));\n#include <colorspace_fragment>\n}", uniforms: { t: { value: this.sum.texture }, bg: { value: new T.Color() } }, depthTest: false, depthWrite: false })); this.outScene.add(this.out); this.quad.frustumCulled = this.out.frustumCulled = false;
    const o = this.orbit = new OrbitControls(this.cam, canvas); o.enableDamping = false; o.minDistance = 0.2; o.maxDistance = 12; o.enableZoom = false; o.addEventListener("change", () => { this.dirty = true; });
    canvas.addEventListener("pointerdown", () => { o.enableZoom = true; }); canvas.addEventListener("pointerleave", () => { o.enableZoom = false; }); // the wheel scrolls the page until the engine has been touched
    canvas.addEventListener("webglcontextrestored", () => { this.dirty = true; });
  }
  /** What draws the picture, as far as the browser tells. */
  get chip(): string { const g = this.r.getContext(), x = g.getExtension("WEBGL_debug_renderer_info"); return String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); }
  setEngine(p: EnginePreset, keepCamera = false) {
    if (this.engine) { this.scene.remove(this.engine.root); this.engine.dispose(); }
    const made = this.engine = p.kind === "wankel" ? new Rotary3D(p) : p.kind === "piston2" ? new TwoStroke3D(p) : new Engine3D(p); this.heavy = keepCamera; /* while a size is being dragged the new engine has to appear quickly */ if (!keepCamera) lighten(made.root); made.setHousing(this.housing); made.setPipes(this.pipesOn); this.scene.add(made.root); if (!keepCamera) this.look("engine"); this.dirty = true; this.madeAt = performance.now();
  }
  setHousing(h: Housing) { this.housing = h; this.engine?.setHousing(h); this.dirty = true; }
  setPipes(on: boolean) { this.pipesOn = on; this.engine?.setPipes(on); this.dirty = true; }
  look(which: Camera) {
    const e = this.engine; if (!e) return; const near = which === "boost" || which === "tail", close = which === "boost" ? e.boostBox() : which === "tail" ? e.tailBox() : null; if (near && !close) return; const box = close?.box ?? (which === "exhaust" ? e.bounds.far : e.bounds.near), c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3());
    const dir = close ? close.dir : which === "front" ? new T.Vector3(0.12, 0.12, 1) : which === "exhaust" ? (e.homeFar ?? new T.Vector3(1.3, 0.8, 0.55)).clone() : e.home.clone(); dir.normalize();
    this.size(); const h = Math.tan(this.cam.fov * Math.PI / 360), right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), dir).normalize(), up = new T.Vector3().crossVectors(dir, right), at = c.clone(), v = new T.Vector3(); let d = s.length();
    // move until the engine's real outline fills the picture between a small margin above and the cylinder cards below
    const pts = close ? close.points : e.outline(which === "exhaust"), hi = 0.9, lo = -0.72, side = 0.94;
    for (let i = 0; i < 24; i++) { let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const p of pts) { v.copy(p).sub(at); const z = Math.max(0.05, d - v.dot(dir)), x = v.dot(right) / (z * h * this.cam.aspect), y = v.dot(up) / (z * h); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      at.addScaledVector(right, (x0 + x1) / 2 * d * h * this.cam.aspect).addScaledVector(up, ((y0 + y1) / 2 - (hi + lo) / 2) * d * h); d *= Math.max((x1 - x0) / (2 * side), (y1 - y0) / (hi - lo)); }
    this.cam.position.copy(at).addScaledVector(dir, d); this.orbit.target.copy(at); this.orbit.update(); this.dirty = true;
  }
  zoom(f: number) { this.cam.position.sub(this.orbit.target).multiplyScalar(f).add(this.orbit.target); this.orbit.update(); this.dirty = true; }
  private size() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; const q = Math.max(Math.min(0.7, this.density), this.density * this.pacer.step.pixels), W = Math.round(w * q), H = Math.round(h * q);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.r.setPixelRatio(1); this.r.setSize(W, H, false); this.one.setSize(W, H); this.sum.setSize(W, H); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = true; }
  }
  /** The page colour behind the engine. Asking the browser for it is slow, so only twice a second. */
  private background(now: number) { if (now - this.groundAt < 500) return; this.groundAt = now; const c = getComputedStyle(this.canvas).backgroundColor; if (c !== this.ground) { this.ground = c; const b = new T.Color().setStyle(c || "#e9e6e4"); this.scene.background = b; this.out.material.uniforms.bg.value = b; this.dirty = true; } }
  /** True when nothing on screen would change. Compares numbers, so nothing is allocated. */
  private same(o: Pose) {
    const k = this.key, s = this.seen; k[0] = o.deg; k[1] = o.cam; k[2] = Math.round(o.plate * 1000); k[3] = +o.cranking; k[4] = +o.running; k[5] = Math.round(o.shafts[0] * 10); k[6] = Math.round(o.metal / 8); k[7] = o.flames[0] + o.flames[1] + o.vapour > 0.01 ? o.time : 0; k[8] = +!!o.table;
    let same = true; for (let i = 0; i < k.length; i++) if (k[i] !== s[i]) { same = false; s[i] = k[i]; } return same;
  }
  /** The sound had a gap: draw less at once. Picture quality comes back after ten quiet seconds. */
  relieve(now: number) { this.calmAt = now; const last = this.pacer.at; this.pacer.relieve(); if (this.pacer.at === last) this.skip = Math.min(6, this.skip + 1); }
  /** Draws one frame. blurred: average several crank positions between the last frame and this one. */
  draw(pose: Pose, now: number, blurred: boolean) {
    const e = this.engine; if (!e || !this.visible || !this.canvas.clientWidth) return; if (this.skip > 1) { if (now - this.calmAt > 10000) { this.calmAt = now; this.skip--; } if (this.count++ % this.skip) return; } if (this.heavy && now - this.madeAt > 1000) { this.heavy = false; lighten(e.root); } this.size(); this.background(now);
    const still = this.same(pose) && !this.dirty; if (still && (!pose.table || Math.abs(pose.rpm) < 1)) { this.lastTime = now; return; }
    this.pacer.frame(now - this.lastTime); this.lastTime = now; const from = this.lastDeg, step = pose.deg - from, n = blurred && Math.abs(step) < 2000 && step !== 0 ? Math.min(this.pacer.step.samples, Math.max(1, Math.ceil(Math.abs(step) / 3))) : 1; this.samples = n; const { r, cam } = this;
    if (n < 2) { e.pose(pose); r.setRenderTarget(null); r.render(this.scene, cam); }
    else { const W = this.canvas.width, H = this.canvas.height, end = pose.deg, back = this.scene.background; this.scene.background = null; r.setRenderTarget(this.sum); r.setClearColor(0, 0); r.clear(); this.quad.material.uniforms.w.value = 1 / n;
      for (let i = 0; i < n; i++) { pose.deg = from + step * (i + 1) / n; pose.between = i < n - 1; e.pose(pose); cam.setViewOffset(W, H, (i * 0.618) % 1 - 0.5, (i + 0.5) / n - 0.5, W, H); r.setRenderTarget(this.one); r.render(this.scene, cam); r.autoClear = false; r.setRenderTarget(this.sum); r.render(this.flatScene, this.flatCam); r.autoClear = true; }
      cam.clearViewOffset(); this.scene.background = back; pose.deg = end; r.setRenderTarget(null); r.render(this.outScene, this.flatCam); }
    this.lastDeg = pose.deg; this.dirty = false;
  }
}
