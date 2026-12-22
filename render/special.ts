// What the drawings of a rotary and a two-stroke share: pipes laid out by heading so that their length is exact, throttle, exhaust, flywheel and the framing of the picture.
import * as T from "three";
import type { EnginePreset } from "../presets/schema.ts";
import type { EngineModel, Housing, Pose } from "./model.ts";
import { Tail, glow } from "./heat.ts";
import { Strip } from "./strip.ts";
import { gear, merge, plate, rodZ } from "./shapes.ts";
export const RAD = Math.PI / 180, wrap = (a: number, m: number) => ((a % m) + m) % m, V = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
export const metal = (color: number, roughness = 0.38, metalness = 0.75, vertex = false) => new T.MeshStandardMaterial({ color, roughness, metalness, vertexColors: vertex });
/** Path of exact length: heading gives the direction at share u of the way. */
export function walk(from: T.Vector3, length: number, heading: (u: number) => T.Vector3, steps = 60) { const p = [from.clone()]; for (let i = 0; i < steps; i++) p.push(p[i].clone().addScaledVector(heading((i + 0.5) / steps).normalize(), length / steps)); return p; }
/** Turns smoothly from one heading to the next. stops: [share of the way, direction]. */
export const heading = (stops: [number, T.Vector3][]) => (u: number) => { let i = 0; while (i < stops.length - 2 && u > stops[i + 1][0]) i++; const [a, A] = stops[i], [b, B] = stops[Math.min(stops.length - 1, i + 1)], f = b > a ? Math.min(1, Math.max(0, (u - a) / (b - a))) : 0; return A.clone().normalize().lerp(B.clone().normalize(), f * f * (3 - 2 * f)); };
/** Tube with a radius that changes along the way. uv.x = share of the way. */
export function horn(path: T.Vector3[], radius: (u: number) => number, seg = 28) {
  const n = path.length, pos: number[] = [], uv: number[] = [], idx: number[] = [], t = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(); let up = Math.abs(path[1].clone().sub(path[0]).normalize().y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
  for (let i = 0; i < n; i++) { t.subVectors(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]).normalize(); a.crossVectors(up, t).normalize(); b.crossVectors(t, a); up = b.clone(); const r = radius(i / (n - 1)); for (let j = 0; j <= seg; j++) { const q = j / seg * 2 * Math.PI; pos.push(path[i].x + r * (Math.cos(q) * a.x + Math.sin(q) * b.x), path[i].y + r * (Math.cos(q) * a.y + Math.sin(q) * b.y), path[i].z + r * (Math.cos(q) * a.z + Math.sin(q) * b.z)); uv.push(i / (n - 1), j / seg); } }
  for (let i = 0; i + 1 < n; i++) for (let j = 0; j < seg; j++) { const q = i * (seg + 1) + j; idx.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1); }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const length = (p: T.Vector3[]) => p.reduce((s, q, i) => s + (i ? q.distanceTo(p[i - 1]) : 0), 0);

export abstract class Special implements EngineModel {
  readonly root = new T.Group(); readonly shaken = new T.Group(); readonly pipes = new T.Group(); readonly far = new T.Group(); readonly block = new T.Group(); /** hidden by "none" and see-through in "glass" */ readonly glass: T.MeshStandardMaterial[] = [];
  readonly strip: Strip; readonly lengths: { id: string; drawn: number; wanted: number }[] = []; bounds!: { near: T.Box3; far: T.Box3 }; abstract readonly home: T.Vector3; readonly homeFar?: T.Vector3; readonly p: EnginePreset;
  protected tails: Tail[] = []; protected plateDisc: T.Mesh | null = null; protected hot: T.MeshStandardMaterial; private cold = new T.Color(); private glowing = new T.Color(); protected smoke = 0xc9d0d6;
  constructor(p: EnginePreset) { this.p = p; this.strip = new Strip(p); this.hot = this.strip.mat.clone(); this.cold.copy(this.hot.color); this.root.add(this.shaken); this.shaken.add(this.pipes, this.block); this.pipes.add(this.far); }
  /** A pipe with the colours of its cells. */
  protected pipe(to: T.Group, id: string, path: T.Vector3[], radius: (u: number) => number, wanted: number, hot = false) { this.lengths.push({ id, drawn: length(path), wanted }); const m = this.strip.add(to, horn(path, u => radius(u) + 0.0015), id, true); if (hot) m.material = this.hot; return m; }
  /** Throttle housing with its plate, on the axis dir. */
  protected throttleAt(at: T.Vector3, dir: T.Vector3) {
    const D = this.p.intake.throttleDiameter, g = new T.Group(), bore = metal(0xaeb2b4, 0.4, 0.8); bore.side = T.DoubleSide; g.add(new T.Mesh(new T.CylinderGeometry(D / 2 + 0.003, D / 2 + 0.003, D * 0.9, 32, 1, true).rotateX(Math.PI / 2), bore));
    const brass = metal(0xd8a03c, 0.35, 0.8), disc = this.plateDisc = new T.Mesh(new T.CylinderGeometry(D / 2, D / 2, 0.002, 32).rotateX(Math.PI / 2), brass); disc.add(new T.Mesh(new T.CylinderGeometry(D * 0.05, D * 0.05, D * 1.35, 10).rotateZ(Math.PI / 2), brass)); g.add(disc); g.position.copy(at); g.quaternion.setFromUnitVectors(V(0, 0, 1), dir.clone().normalize()); this.pipes.add(g); return g;
  }
  /** Everything behind the collector, one after the other in a straight line. */
  protected exhaustFrom(at: T.Vector3, dir: T.Vector3, first: string) {
    const nodes = this.p.exhaust, d = dir.clone().normalize(); let pos = at.clone(), id = first;
    for (let i = 0; i < 12; i++) { const v = nodes.find(n => n.id === id), out = nodes.find(n => n.type === "pipe" && n.from === id);
      if (v?.type === "volume" && id !== first) { const r = Math.cbrt(v.volume / (Math.PI * 4)), len = v.volume / (Math.PI * r * r), g = new T.CapsuleGeometry(r, Math.max(0.02, len - r), 6, 28); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d)); const c = pos.clone().addScaledVector(d, len / 2); this.strip.add(this.far, g.translate(c.x, c.y, c.z), id); pos.addScaledVector(d, len); }
      if (out?.type !== "pipe") break; const path = walk(pos, out.length, () => d.clone(), 40); this.pipe(this.far, out.id, path, () => out.diameter / 2, out.length); pos = path[path.length - 1].clone(); id = out.to;
      if (nodes.find(n => n.id === id)?.type === "outlet") { const t = new Tail(pos, out.diameter / 2, this.smoke); t.group.quaternion.setFromUnitVectors(V(0, 0, -1), d); this.tails.push(t); this.far.add(t.group); break; } }
  }
  protected flywheel(z: number, teeth: number): [T.BufferGeometry, number][] { const r = teeth * 0.00214 / 2, s = new T.Shape(); s.absarc(0, 0, r * 0.95, 0, 2 * Math.PI, false); for (let i = 0; i < 6; i++) { const h = new T.Path(); h.absarc(r * 0.64 * Math.cos(i * Math.PI / 3), r * 0.64 * Math.sin(i * Math.PI / 3), r * 0.11, 0, 2 * Math.PI, true); s.holes.push(h); } return [[plate(s, z - 0.01, z + 0.01, 0.002, 48), 0x5f6468], [gear(teeth, r, r * 0.94, 0.01, 0.0045).translate(0, 0, z), 0x9da2a5]]; }
  protected mesh(parts: [T.BufferGeometry, number][], rough = 0.38, met = 0.7) { return new T.Mesh(merge(parts, true), metal(0xffffff, rough, met, true)); }
  protected finish(near: T.Object3D[]) { this.root.updateMatrixWorld(true); const box = new T.Box3(); for (const o of near) box.union(new T.Box3().setFromObject(o)); this.bounds = { near: box, far: new T.Box3().setFromObject(this.root) }; }
  protected common(o: Pose, row: number) {
    if (this.plateDisc) this.plateDisc.rotation.x = -(6 + 82 * o.plate) * RAD; const g = glow(o.metal, this.glowing), h = this.hot; h.color.copy(this.cold).multiplyScalar(1 - 0.85 * Math.min(1, 1.8 * g)); h.emissive.copy(this.glowing); h.emissiveIntensity = 0.1 * Math.min(1, 9 * g) + 1.5 * g;
    this.tails.forEach((t, i) => t.set(o.flames[i] ?? 0, o.vapour, o.time)); if (o.table) this.strip.update(o.table, row, o.boost); else this.strip.neutral();
  }
  abstract pose(o: Pose): void;
  setHousing(h: Housing) { this.block.visible = h !== "none"; const g = h === "glass"; for (const m of this.glass) { m.transparent = g; m.opacity = g ? 0.18 : 1; m.depthWrite = !g; m.needsUpdate = true; } this.block.renderOrder = 7; }
  setPipes(on: boolean) { this.pipes.visible = on; }
  boostBox() { return null; }
  tailBox() { const t = this.tails[0]; if (!t) return null; this.root.updateMatrixWorld(true); const c = t.group.getWorldPosition(V(0, 0, 0)), d = V(0, 0, -1).applyQuaternion(t.group.getWorldQuaternion(new T.Quaternion())), box = new T.Box3().setFromPoints([c.clone().addScaledVector(d, -0.25), c.clone().addScaledVector(d, 0.5)]).expandByScalar(0.09), { min: a, max: b } = box;
    return { box, dir: d.clone().multiplyScalar(0.6).add(V(0, 0.4, 0)).add(V(-d.z, 0, d.x).multiplyScalar(-Math.sign(-d.z * this.home.x + d.x * this.home.z) * -1)).normalize(), points: Array.from({ length: 8 }, (_, i) => V(i & 1 ? a.x : b.x, i & 2 ? a.y : b.y, i & 4 ? a.z : b.z)) }; }
  outline(far: boolean) { const out: T.Vector3[] = [], pick = (o: T.Object3D) => { if (!far && o === this.far) return; const a = (o as T.Mesh).geometry?.getAttribute?.("position"); if (a && o.visible) { const step = Math.max(1, Math.floor(a.count / 300)); for (let i = 0; i < a.count; i += step) out.push(V(0, 0, 0).fromBufferAttribute(a as T.BufferAttribute, i).applyMatrix4(o.matrixWorld)); } for (const c of o.children) pick(c); }; this.root.updateMatrixWorld(true); pick(this.root); return out; }
  dispose() { this.root.traverse(o => { const x = o as T.Mesh; if (x.isMesh) { x.geometry.dispose(); for (const m of Array.isArray(x.material) ? x.material : [x.material]) m.dispose(); } }); this.strip.tex.dispose(); }
}
export { rodZ };
