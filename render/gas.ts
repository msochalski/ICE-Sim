// The gas inside a cylinder: a glowing volume from the crown to the roof. Colour comes from the temperature, the flame grows from the plug with the burned fraction.
import * as T from "three";
const VERT = `varying vec3 vP; void main(){ vP = position; vec4 w = modelMatrix*vec4(position,1.); gl_Position = projectionMatrix*viewMatrix*w; }`;
// Mesh space: axis y, real sizes in metres. The ray from the eye is followed through the gas and through the flame ball inside it.
const FRAG = `precision highp float; varying vec3 vP; uniform vec3 eye, plug, cool, hot; uniform float R, y0, y1, rf, glow, dens, flame;
void main(){ vec3 d = normalize(vP-eye); float a = dot(d.xz,d.xz), b = dot(vP.xz,d.xz), c = dot(vP.xz,vP.xz)-R*R; float t = a>1e-6 ? (-b+sqrt(max(0.,b*b-a*c)))/a : 1e3;
 if(d.y>1e-5) t=min(t,(y1-vP.y)/d.y); else if(d.y<-1e-5) t=min(t,(y0-vP.y)/d.y); t=max(t,0.);
 vec3 o=vP-plug; float q=dot(o,d), h=q*q-dot(o,o)+rf*rf; float in1=0.; if(h>0.){ h=sqrt(h); in1=max(0.,min(t,-q+h)-max(0.,-q-h)); }
 float ac=1.-exp(-dens*(t-in1)/R), af=flame*(1.-exp(-(1.2+3.2*glow)*in1/R)); vec3 col=mix(cool,hot,af/max(1e-4,af+ac*(1.-af))); float al=1.-(1.-ac)*(1.-af);
 gl_FragColor=vec4(col,al);
 #include <colorspace_fragment>
}`;
const STOPS: [number, number, number, number][] = [[250, 0.10, 0.26, 0.75], [420, 0.16, 0.36, 0.78], [750, 0.42, 0.38, 0.46], [1100, 0.72, 0.30, 0.12], [1500, 0.98, 0.42, 0.06], [2000, 1.0, 0.70, 0.22], [2500, 1.0, 0.95, 0.80], [3500, 1, 1, 1]];
/** Blue at 300 K, orange at 1500 K, white at 2500 K. */
export function heat(T0: number, out: T.Color) { let i = 0; while (i < STOPS.length - 2 && T0 > STOPS[i + 1][0]) i++; const a = STOPS[i], b = STOPS[i + 1], f = Math.min(1, Math.max(0, (T0 - a[0]) / (b[0] - a[0]))); return out.setRGB(a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f, T.SRGBColorSpace); }
export class GasMesh {
  readonly mesh: T.Mesh<T.CylinderGeometry, T.ShaderMaterial>; private R: number; private top: number; private inv = new T.Matrix4(); private low: boolean[];
  constructor(R: number, top: number, plug: T.Vector3) {
    this.R = R; this.top = top; const u = { eye: { value: new T.Vector3() }, plug: { value: plug }, cool: { value: new T.Color() }, hot: { value: new T.Color() }, R: { value: R }, y0: { value: NaN }, y1: { value: top }, rf: { value: 0 }, glow: { value: 0 }, dens: { value: 0.4 }, flame: { value: 0 } };
    this.mesh = new T.Mesh(new T.CylinderGeometry(R, R, 1, 48), new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, transparent: true, depthWrite: false })); const y = this.mesh.geometry.getAttribute("position"); this.low = Array.from({ length: y.count }, (_, i) => y.getY(i) < 0); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    this.mesh.onBeforeRender = (_r, _s, cam) => { u.eye.value.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(this.inv.copy(this.mesh.matrixWorld).invert()); };
  }
  /** crown and top heights in m, p in Pa, temperature in K, xb = burned share of the charge now, burning = the flame is alive, old = share of gas from earlier cycles */
  set(crown: number, p: number, temp: number, xb: number, burning: boolean, old: number) {
    const u = this.mesh.material.uniforms; // move the real vertices, so that the shader works in metres
    if (u.y0.value !== crown) { const y = this.mesh.geometry.getAttribute("position"); for (let i = 0; i < y.count; i++) y.setY(i, this.low[i] ? crown : this.top); y.needsUpdate = true; u.y0.value = crown; }
    const h = Math.max(1e-4, this.top - crown), burnt = xb <= 0 ? 0 : 4 * xb / (1 + 3 * xb), far = Math.hypot(this.R, h) * 1.03; // burned gas takes about four times the room
    u.rf.value = burning ? far * Math.cbrt(burnt) : 0; u.flame.value = burning ? 1 : 0; u.glow.value = burning ? 1 : 0;
    heat(burning ? Math.min(900, temp * 0.6) : temp, u.cool.value); heat(Math.max(1700, temp), u.hot.value); const dense = Math.min(1, Math.log10(1 + p / 1e5) / 1.9); u.dens.value = 0.16 + 0.75 * dense + (burning ? 0 : 0.28 * old);
  }
}
