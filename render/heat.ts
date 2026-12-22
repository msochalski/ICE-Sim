// What heat does to the picture: the glow of hot steel, flames at the tailpipe and vapour from a cold engine (spec 4.5, 8.4).
import * as T from "three";
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** Glow of steel at K kelvin: nothing below 500 deg C, then dark red, bright red near 700 and orange near 900. Returns the strength 0..1 and writes the colour. */
export function glow(K: number, c: T.Color): number { const t = clamp((K - 773) / 430); c.setRGB(1, 0.03 + 0.4 * t * t, 0.01 + 0.08 * t ** 3); return t ** 1.35; }
/** Soft gas: dense where one looks through the middle, nothing at the rim. uv.y runs from the pipe to the tip. */
const soft = (color: number, tip: boolean) => new T.ShaderMaterial({ uniforms: { c: { value: new T.Color(color) }, a: { value: 0 } }, transparent: true, depthWrite: false, side: T.FrontSide,
  vertexShader: "varying vec3 n; varying vec3 e; varying float s; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); e=-p.xyz; n=normalMatrix*normal; s=uv.y; gl_Position=projectionMatrix*p; }",
  fragmentShader: `uniform vec3 c; uniform float a; varying vec3 n; varying vec3 e; varying float s; void main(){ float f=abs(dot(normalize(n),normalize(e))); gl_FragColor=vec4(c,a*f*f${tip ? "*(1.-s*s)" : ""});\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
/** Flame of length 1 and radius 1 along -z: wide just behind the pipe, then pointed. */
function tongue() { const p = Array.from({ length: 19 }, (_, i) => { const q = i / 18; return new T.Vector2(Math.max(1e-4, (0.8 + 1.1 * q) * (1 - q) ** 0.75), q); }); return new T.LatheGeometry(p, 24).rotateX(-Math.PI / 2); }
const PUFFS = 14;
export class Tail {
  readonly group = new T.Group(); private flame: { mesh: T.Mesh; mat: T.ShaderMaterial; k: number }[] = []; private puffs: { mesh: T.Mesh; mat: T.ShaderMaterial }[] = []; private r: number; private shown = 0;
  constructor(at: T.Vector3, r: number, smoke = 0xc9d0d6) {
    this.r = r; this.group.position.copy(at); const g = tongue(); // still invisible and tiny, so it does not count for the camera
    const add = (geo: T.BufferGeometry, mat: T.ShaderMaterial) => { const mesh = new T.Mesh(geo, mat); mesh.visible = false; mesh.scale.setScalar(1e-4); this.group.add(mesh); return mesh; };
    for (const [color, k] of [[0xff4a08, 1], [0xff9a20, 0.72], [0xfff0c0, 0.42]] as const) { const mat = soft(color, true); this.flame.push({ mesh: add(g, mat), mat, k }); }
    const ball = new T.SphereGeometry(1, 20, 14); for (let i = 0; i < PUFFS; i++) { const mat = soft(smoke, false); this.puffs.push({ mesh: add(ball, mat), mat }); }
  }
  /** f = flame 0..1, vapour 0..1, t in seconds */
  set(f: number, vapour: number, t: number) {
    this.shown = Math.max(f, this.shown * 0.95); const s = this.shown, flick = 0.86 + 0.14 * Math.sin(t * 91) * Math.sin(t * 57);
    for (const { mesh, mat, k } of this.flame) { if (!(mesh.visible = s > 0.01)) continue; const len = this.r * (4 + 14 * s) * flick * (0.3 + 0.7 * k), w = this.r * (0.95 + 0.6 * s) * k; mesh.scale.set(w, w, len); mat.uniforms.a.value = clamp(s * 3) * 0.95; }
    this.puffs.forEach(({ mesh, mat }, i) => { if (!(mesh.visible = vapour > 0.01)) return; const a = (t * 0.5 + i / PUFFS) % 1, w = this.r * (0.9 + 3.2 * a); mesh.scale.setScalar(w); mesh.position.set(Math.sin(i * 2.4) * w * 0.35, a * a * this.r * 6 + Math.cos(i * 1.7) * w * 0.2, -a * this.r * 20); mat.uniforms.a.value = 0.5 * vapour * (1 - a) * clamp(a * 8); });
  }
}
