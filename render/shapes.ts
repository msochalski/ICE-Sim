// Procedural geometry for engine parts. All sizes in metres.
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kinematics, Throw } from "./kinematics.ts";

const RAD = Math.PI / 180;
/** Joins shapes into one geometry with position, normal and optionally a colour per part. */
export function merge(parts: (T.BufferGeometry | [T.BufferGeometry, number])[], colours = false): T.BufferGeometry {
  const list = parts.map(q => { let g = Array.isArray(q) ? q[0] : q; if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && !(colours && k === "color")) g.deleteAttribute(k);
    if (colours && !g.getAttribute("color")) paint(g, Array.isArray(q) ? q[1] : 0xffffff); return g; });
  const m = mergeGeometries(list)!; for (const g of list) g.dispose(); return m;
}
/** Triangles that meet in the same corner share it afterwards, so the graphics chip works it out once instead of up to six times. The shape stays exactly the same. */
export function shareCorners(g: T.BufferGeometry) {
  const list = Object.values(g.attributes) as T.BufferAttribute[], n = g.getAttribute("position")?.count ?? 0; if (g.index || n < 150 || list.some(a => !(a.array instanceof Float32Array) || a.usage !== T.StaticDrawUsage)) return;
  let size = 16; while (size < n * 2) size *= 2; const table = new Int32Array(size).fill(-1), index = new Uint32Array(n), keep = new Uint32Array(n), bits = list.map(a => new Int32Array(a.array.buffer as ArrayBuffer, a.array.byteOffset, a.array.length)), w = list.map(a => a.itemSize); let m = 0;
  for (let i = 0; i < n; i++) {
    let h = 0; for (let k = 0; k < bits.length; k++) for (let j = 0; j < w[k]; j++) h = Math.imul(h ^ bits[k][i * w[k] + j], 0x9e3779b1) ^ (h >>> 15); let at = (h ^ (h >>> 13)) & (size - 1);
    for (;;) { const c = table[at]; if (c < 0) { table[at] = m; keep[m] = i; index[i] = m++; break; }
      let same = true; for (let k = 0; same && k < bits.length; k++) for (let j = 0; j < w[k]; j++) if (bits[k][keep[c] * w[k] + j] !== bits[k][i * w[k] + j]) { same = false; break; } if (same) { index[i] = c; break; } at = (at + 1) & (size - 1); }
  }
  if (m > n * 0.8) return; for (const name of Object.keys(g.attributes)) { const a = g.getAttribute(name) as T.BufferAttribute, q = a.itemSize, out = new Float32Array(m * q); for (let i = 0; i < m; i++) for (let j = 0; j < q; j++) out[i * q + j] = a.array[keep[i] * q + j]; g.setAttribute(name, new T.BufferAttribute(out, q)); }
  g.setIndex(new T.BufferAttribute(m < 65536 ? Uint16Array.from(index) : index, 1));
}
/** Parts that sit in the same group, wear the same material and never move against each other become one part, so the browser has fewer orders to give. userData.own = moves or hides by itself. */
function joinParts(group: T.Object3D) {
  const sets = new Map<T.Material, T.Mesh[]>();
  for (const o of group.children) { const m = o as T.Mesh; if (!m.isMesh || (m as T.InstancedMesh).isInstancedMesh || !m.visible || m.children.length || m.userData.own || m.geometry.userData.moves || Array.isArray(m.material) || !(m.material instanceof T.MeshStandardMaterial) || m.onBeforeRender !== T.Object3D.prototype.onBeforeRender) continue; const l = sets.get(m.material); if (l) l.push(m); else sets.set(m.material, [m]); }
  for (const [mat, all] of sets) for (const order of new Set(all.map(m => m.renderOrder))) { const l = all.filter(m => m.renderOrder === order); if (l.length < 2) continue; const has = (k: string) => l.every(m => m.geometry.getAttribute(k)), names = ["position", "normal", ...["uv", "color"].filter(k => (k === "uv" ? !!(mat as T.MeshStandardMaterial).map : mat.vertexColors))]; if (!names.every(has)) continue;
    const parts = l.map(m => { m.updateMatrix(); const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!names.includes(k)) g.deleteAttribute(k); g.applyMatrix4(m.matrix); return g; }), one = mergeGeometries(parts); if (!one) continue;
    const made = new T.Mesh(one, mat); made.renderOrder = order; for (const g of parts) g.dispose(); for (const m of l) { group.remove(m); m.geometry.dispose(); } group.add(made); }
}
/** Same picture with less work: joins parts and lets triangles share their corners. */
export function lighten(root: T.Object3D) {
  const groups: T.Object3D[] = [], seen = new Set<T.BufferGeometry>(); root.traverse(o => { if (o.children.length > 1) groups.push(o); }); groups.forEach(joinParts);
  root.traverse(o => { const g = (o as T.Mesh).geometry as T.BufferGeometry | undefined; if (g && !seen.has(g)) { seen.add(g); if (!g.userData.moves) shareCorners(g); } });
}
export function paint(g: T.BufferGeometry, colour: number | ((a: T.Vector3, b: T.Vector3, c: T.Vector3) => number)) {
  const p = g.getAttribute("position"), out = new Float32Array(p.count * 3), c = new T.Color(), v = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  for (let i = 0; i < p.count; i += 3) { if (typeof colour === "number") c.set(colour); else { for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, i + k); c.set(colour(v[0], v[1], v[2])); } for (let k = 0; k < 3; k++) c.toArray(out, 3 * (i + k)); }
  g.setAttribute("color", new T.BufferAttribute(out, 3)); return g;
}
/** Cylinder along z from z0 to z1. */
export const rodZ = (r: number, z0: number, z1: number, x = 0, y = 0, seg = 32) => new T.CylinderGeometry(r, r, Math.abs(z1 - z0), seg).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2);
/** Flat plate in the xy plane, thickness along z from z0. */
export function plate(shape: T.Shape, z0: number, z1: number, bevel = 0, seg = 24) {
  const b = Math.min(bevel, (z1 - z0) * 0.3); return new T.ExtrudeGeometry(shape, { depth: z1 - z0 - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: seg }).translate(0, 0, z0 + b);
}
const polar = (r: (deg: number) => number, step = 4) => { const s = new T.Shape(); for (let a = 0; a < 360; a += step) { const q = r(a), x = q * Math.sin(a * RAD), y = q * Math.cos(a * RAD); if (a) s.lineTo(x, y); else s.moveTo(x, y); } s.closePath(); return s; };
/** Distance along a ray at angle deg (from y towards x) from the origin to the edge of a disk whose centre lies h up the y axis. */
const diskRay = (deg: number, h: number, r: number) => { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD), q = r * r - h * h * s * s; return q < 0 ? 0 : Math.max(0, h * c + Math.sqrt(q)); };

/** Whole crankshaft at crank angle 0, turning about z. */
export function crankshaft(k: Kinematics): T.BufferGeometry {
  const { B, a, crankPinR: rp, mainR: rm, webR } = k.dims, out: [T.BufferGeometry, number][] = [], forged = 0x74777a, ground = 0xd7dadc, th = k.throws, n = th.length;
  const web = (t: Throw, z0: number, z1: number, weight = true) => {
    const s = polar(d => { const q = Math.min(d, 360 - d); let r = 0; for (let i = 0; i <= 8; i++) r = Math.max(r, diskRay(d, a * i / 8, (rm * (8 - i) + rp * i) / 8 * 1.24)); if (weight && q > 96) r = Math.max(r, rm * 1.24 + (webR - rm * 1.24) * Math.min(1, (q - 96) / 13)); return r; });
    out.push([plate(s, z0, z1, 0.0022).rotateZ(-t.pin * RAD), forged]);
  };
  for (const t of th) out.push([rodZ(rp, t.z - t.length / 2, t.z + t.length / 2, a * Math.sin(t.pin * RAD), a * Math.cos(t.pin * RAD)), ground]);
  for (let i = 0; i + 1 < n; i++) { const A = th[i], C = th[i + 1], hi = A.z - A.length / 2, lo = C.z + C.length / 2, g = hi - lo, w = Math.min(0.2 * B, g * 0.37);
    if (g > 0.3 * B) { web(A, hi - w, hi); web(C, lo, lo + w); out.push([rodZ(rm, lo + w, hi - w), ground]); }
    else { web(A, lo, hi, false); web(C, lo, hi, false); } } // split pins: one thin plate between them
  const w = 0.2 * B, A = th[0], Z = th[n - 1], f = A.z + A.length / 2, r = Z.z - Z.length / 2, m = 0.34 * B;
  web(A, f, f + w); web(Z, r - w, r); out.push([rodZ(rm, f + w, f + w + m), ground], [rodZ(rm, r - w - m, r - w), ground], [rodZ(rm * 0.55, f + w + m, f + w + m + 0.75 * B), forged], [rodZ(rm * 1.15, r - w - m - 0.1 * B, r - w - m), forged]);
  return merge(out, true);
}
/** Front and rear end of the main journals. */
export const crankEnds = (k: Kinematics) => { const B = k.dims.B, A = k.throws[0], Z = k.throws[k.throws.length - 1]; return { front: A.z + A.length / 2 + 0.54 * B, rear: Z.z - Z.length / 2 - 0.64 * B }; };
export const mains = (k: Kinematics) => { const { B } = k.dims, th = k.throws, out: [number, number][] = [], e = crankEnds(k); out.push([e.front - 0.34 * B, e.front]);
  for (let i = 0; i + 1 < th.length; i++) { const hi = th[i].z - th[i].length / 2, lo = th[i + 1].z + th[i + 1].length / 2, g = hi - lo, w = Math.min(0.2 * B, g * 0.37); if (g > 0.3 * B) out.push([lo + w, hi - w]); }
  out.push([e.rear + 0.1 * B, e.rear + 0.44 * B]); return out; };

/** Connecting rod: big end at the origin, small end at (0, l). */
export function rod(k: Kinematics): T.BufferGeometry {
  const { l, rodW, crankPinR: rp, pinR } = k.dims, w = rodW * 0.94, big = rp * 1.42, small = pinR * 1.6, y0 = Math.sqrt(big * big - 0.0001), n0 = big * 0.62, n1 = small * 0.66;
  const ring = (R: number, r: number, y: number, t: number) => { const s = new T.Shape(); s.absarc(0, y, R, 0, 2 * Math.PI); const h = new T.Path(); h.absarc(0, y, r, 0, 2 * Math.PI, true); s.holes.push(h); return plate(s, -t / 2, t / 2, 0.0015, 40); };
  const quad = (x0: number, x1: number, x2: number, x3: number, ya: number, yb: number, t: number) => { const s = new T.Shape(); s.moveTo(x0, ya); s.lineTo(x1, ya); s.lineTo(x2, yb); s.lineTo(x3, yb); s.closePath(); return plate(s, -t / 2, t / 2, 0.001); };
  const ya = y0 * 0.7, yb = l - small * 0.75, f = 0.2; // an I section: two flanges and a thin plate between them
  const bolts = [-1, 1].map(s => new T.CylinderGeometry(rp * 0.17, rp * 0.17, big * 1.25, 10).translate(s * big * 0.93, -big * 0.02, 0));
  const lugs = [-1, 1].map(s => new T.BoxGeometry(big * 0.36, big * 0.95, w * 0.9).translate(s * big * 0.92, 0, 0));
  return merge([ring(big, rp * 1.02, 0, w), ring(small, pinR, l, w * 0.95), quad(-n0, n0, n1, -n1, ya, yb, w * 0.3), quad(-n0, -n0 * (1 - f * 1.6), -n1 * (1 - f * 2), -n1, ya, yb, w * 0.74), quad(n0 * (1 - f * 1.6), n0, n1, n1 * (1 - f * 2), ya, yb, w * 0.74), ...bolts, ...lugs]);
}
/** Piston with its pin at the origin, crown up. side mirrors the valve pockets. */
export function piston(k: Kinematics, side: number): T.BufferGeometry {
  const { B, compHeight: h, skirt, pinR } = k.dims, R = B / 2 - 0.0004, out: [T.BufferGeometry, number][] = [], alu = 0xd3d6d8, dark = 0x26282a, coat = 0x4b4e50;
  const deep = Math.max(k.maxPocket(), k.p.ignition === "ci" ? k.bowl(0.1 * B) : 0), land = 0.055 * B, groove = [0.018, 0.017, 0.026].map(x => x * B), pt: T.Vector2[] = [new T.Vector2(R, h)]; let y = h - land;
  const v = (r: number, q: number) => pt.push(new T.Vector2(r, q)); for (const g of groove) { v(R, y); v(R * 0.94, y); v(R * 0.94, y - g); v(R, y - g); out.push([new T.CylinderGeometry(R * 1.005, R * 1.005, g * 0.82, 64, 1, true).translate(0, y - g / 2, 0), dark]); y -= g + 0.032 * B; }
  v(R, y); v(R * 0.86, y - 0.01 * B); v(R * 0.84, Math.min(y - 0.05 * B, h - deep - 0.004)); v(0, Math.min(y - 0.05 * B, h - deep - 0.004)); out.push([new T.LatheGeometry(pt.reverse(), 48), alu]);
  for (const s of [0, 1]) out.push([new T.CylinderGeometry(R, R * 0.995, y + skirt, 24, 1, true, (s ? 1.5 : 0.5) * Math.PI - 0.95, 1.9).translate(0, (y - skirt) / 2, 0), coat], [new T.CylinderGeometry(R * 0.9, R * 0.9, y + skirt, 24, 1, true, (s ? 1.5 : 0.5) * Math.PI - 0.95, 1.9).translate(0, (y - skirt) / 2, 0), alu]);
  for (const s of [-1, 1]) { const a = k.dims.rodW * 0.52, b = R * 0.8; out.push([rodZ(pinR * 1.5, s * a, s * b, 0, 0, 24), alu], [new T.BoxGeometry(pinR * 2.4, y, b - a).translate(0, y / 2, s * (a + b) / 2), alu]); }
  out.push([rodZ(pinR, -R * 0.84, R * 0.84, 0, 0, 24), 0xa9adb0]);
  // the crown is a fine disk, pushed down where the valve pockets and the bowl are
  const rings = 24, seg = 72, pos: number[] = [], idx: number[] = []; for (let i = 0; i <= rings; i++) for (let j = 0; j < seg; j++) { const r = R * i / rings, a = j / seg * 2 * Math.PI, x = r * Math.cos(a), z = r * Math.sin(a); pos.push(x, h - (i === rings ? 0 : Math.max(k.pocket(x * side, z), k.bowl(r))), z); }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + (j + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  const c = new T.BufferGeometry(); c.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); c.setIndex(idx); const flat = c.toNonIndexed(); flat.computeVertexNormals(); out.push([flat, 0xc4c8ca]);
  return merge(out, true);
}
/** Valve with the middle of its face at the origin and the stem along +y. */
export function valve(r: number, L: number) { const s = Math.max(0.0024, r * 0.17), p = [[0, 0], [r * 0.97, 0], [r, r * 0.05], [r, r * 0.1], [r * 0.86, r * 0.2], [r * 0.5, r * 0.4], [r * 0.28, r * 0.75], [s, r * 1.25], [s, L], [0, L]]; return new T.LatheGeometry(p.map(q => new T.Vector2(q[0], q[1])), 36); }
/** Coil spring from y = 0 to 1, to be scaled along y. The wire gets thinner with it, which is not visible at these sizes. */
export function spring(r: number, wire: number, h: number, turns = 6) {
  class Helix extends T.Curve<T.Vector3> { override getPoint(t: number, v = new T.Vector3()) { const a = t * turns * 2 * Math.PI; return v.set(r * Math.cos(a), wire / h + t * (1 - 2 * wire / h), r * Math.sin(a)); } }
  const g = new T.TubeGeometry(new Helix(), turns * 14, wire, 6); const p = g.getAttribute("position"), c = new Helix(), q = new T.Vector3();
  for (let i = 0; i <= turns * 14; i++) { c.getPoint(i / (turns * 14), q); for (let j = 0; j <= 6; j++) { const n = i * 7 + j; p.setY(n, q.y + (p.getY(n) - q.y) / h); } } return g;
}
/** Cam lobe: radius as a function of the angle from y towards x. Axis along z, centred on z = 0. */
export function lobe(radius: (deg: number) => number, width: number) { return plate(polar(radius, 3), -width / 2, width / 2, 0.0006); }
/** Toothed ring. Teeth are drawn as trapezoids. */
export function gear(teeth: number, r: number, bore: number, width: number, tooth: number) {
  const s = new T.Shape(); for (let i = 0; i < teeth; i++) for (const [f, d] of [[0, 0], [0.22, 1], [0.5, 1], [0.72, 0]]) { const a = (i + f) / teeth * 2 * Math.PI, q = r - tooth / 2 + d * tooth, x = q * Math.sin(a), y = q * Math.cos(a); if (i || f) s.lineTo(x, y); else s.moveTo(x, y); } s.closePath();
  if (bore > 0) { const h = new T.Path(); h.absarc(0, 0, bore, 0, 2 * Math.PI, true); s.holes.push(h); } return plate(s, -width / 2, width / 2);
}
/** Closed path around a set of circles, clockwise as seen from the front, with points at equal steps. */
export function beltPath(circles: { x: number; y: number; r: number }[], step: number) {
  const pts: [number, number][] = []; for (const c of circles) for (let i = 0; i < 120; i++) { const a = i * 3 * RAD; pts.push([c.x + c.r * Math.cos(a), c.y + c.r * Math.sin(a)]); }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => { const h: [number, number][] = []; for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) >= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = [...half(pts), ...half([...pts].reverse())], at = [0]; for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; at.push(at[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const length = at[hull.length], n = 2 * Math.round(length / step / 2);
  return { length, count: n, point(s: number, out: { x: number; y: number; angle: number }) { s = ((s % length) + length) % length; let lo = 0, hi = hull.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; } const a = hull[lo], b = hull[(lo + 1) % hull.length], f = (s - at[lo]) / (at[lo + 1] - at[lo]); out.x = a[0] + (b[0] - a[0]) * f; out.y = a[1] + (b[1] - a[1]) * f; out.angle = Math.atan2(b[1] - a[1], b[0] - a[0]); } };
}
