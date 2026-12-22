// The whole engine as a 3D model, built from the numbers in the preset and posed from one crank angle.
import * as T from "three";
import { Kinematics } from "./kinematics.ts";
import { beltPath, crankEnds, crankshaft, gear, lobe, mains, merge, paint, piston, plate, rod, rodZ, spring, valve } from "./shapes.ts";
import { GasMesh } from "./gas.ts";
import { Pipes } from "./pipes.ts";
import { TAB, type CycleTable } from "../sim/core.ts";
import type { EnginePreset } from "../presets/schema.ts";
const RAD = Math.PI / 180, RED = 0xb8231a, wrap = (a: number, m: number) => ((a % m) + m) % m;
export type Housing = "cut" | "glass" | "none";
export interface Pose { deg: number /* crank angle, grows without limit */; table: CycleTable | null; running: boolean /* combustion is alive */; cam: number; plate: number; spark: number /* deg before top dead centre */; cranking: boolean; rpm: number; /** angle of every turbo shaft in degrees */ shafts: number[]; /** wastegate, 0 shut to 1 open */ gate: number; /** bar above the pressure outside, in the charge pipes */ boost: number; /** exhaust metal, K */ metal: number; /** at the tailpipes, 0..1 */ flames: number[]; /** 0..1 */ vapour: number; /** s, for things that move by themselves */ time: number }

/** Many equal parts in one draw call. */
class Copies {
  readonly mesh: T.InstancedMesh; constructor(g: T.BufferGeometry, m: T.Material, n: number) { this.mesh = new T.InstancedMesh(g, m, n); this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); }
  set(i: number, m: T.Matrix4) { this.mesh.setMatrixAt(i, m); } done() { this.mesh.instanceMatrix.needsUpdate = true; }
}
const metal = (color: number, roughness = 0.38, metalness = 0.75, vertex = false) => new T.MeshStandardMaterial({ color, roughness, metalness, vertexColors: vertex });

export class Engine3D {
  readonly root = new T.Group(); readonly k: Kinematics; readonly pipes: Pipes; readonly block = new T.Group(); readonly gas: GasMesh[] = [];
  private shaken = new T.Group(); private crank = new T.Group(); private bank: T.Matrix4[]; private rods: Copies; private pistons: [Copies, Copies]; private valvesIn: Copies; private valvesEx: Copies; private springs: Copies; private caps: Copies;
  private cams: { group: T.Group; profiles: T.Object3D[] }[] = []; private chains: { path: ReturnType<typeof beltPath>; copies: Copies; z: number; r: number }[] = []; private rockers: Copies | null = null; private pushrods: Copies | null = null; private lifters: Copies | null = null; private train: { top: T.Vector3; bottom: T.Vector3; tip: T.Vector3; lift: number; cyl: number; ex: boolean }[] = [];
  private sparks: T.Mesh[] = []; private sprays: T.Mesh[] = []; private pinion: T.Group; private belts: T.Group[] = []; private beltR: number[] = []; private housing: T.MeshStandardMaterial; private cutSide: number[]; private pose1 = { x: 0, y: 0, angle: 0 };
  private m = new T.Matrix4(); private m2 = new T.Matrix4(); private q = new T.Quaternion(); private v = new T.Vector3(); private s = new T.Vector3(); private w = new T.Vector3(); private readonly xAxis = new T.Vector3(1, 0, 0);
  readonly bounds: { near: T.Box3; far: T.Box3 };

  constructor(p: EnginePreset) {
    const k = this.k = new Kinematics(p), D = k.dims, B = D.B, n = k.cyl.length, inline = k.banks.length < 2;
    this.root.add(this.shaken); this.shaken.add(this.crank); this.bank = k.cyl.map(c => new T.Matrix4().makeRotationZ(-c.bank * RAD).setPosition(0, 0, c.z));
    this.cutSide = k.cyl.map(c => (inline || k.flat ? 1 : -1) * this.side(c.bank));
    const steel = metal(0xffffff, 0.3, 0.85, true); this.crank.add(new T.Mesh(crankshaft(k), steel));
    this.rods = this.copies(rod(k), metal(0x868b90, 0.36, 0.8), n); const pm = metal(0xffffff, 0.42, 0.55, true); pm.side = T.DoubleSide; this.pistons = [this.copies(piston(k, 1), pm, n), this.copies(piston(k, -1), pm, n)];
    const vi = k.valves.filter(v => !v.exhaust), ve = k.valves.filter(v => v.exhaust), all = k.valves.length * n;
    this.valvesIn = this.copies(valve(vi[0].r, D.valveL), metal(0x86a9cf, 0.3, 0.7), vi.length * n); this.valvesEx = this.copies(valve(ve[0].r, D.valveL), metal(0xc98f63, 0.35, 0.7), ve.length * n);
    const rs = Math.min(0.13 * B, vi[0].r * 0.82); this.springs = this.copies(spring(rs, 0.016 * B, D.springL), metal(0x3c4044, 0.35, 0.8), all); this.caps = this.copies(new T.CylinderGeometry(rs * 1.18, rs * 1.18, 0.06 * B, 24), metal(0xb9bdc0, 0.35, 0.8), all);
    // ---- block and heads
    this.housing = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.1, side: T.DoubleSide }); this.shaken.add(this.block); this.buildHousing();
    // ---- gas, plugs, injectors
    const direct = p.fuel.injection === "direct", mean = D.deck + (D.roofH > 0 ? D.roofH * 0.55 : 0.0004);
    for (let i = 0; i < n; i++) { const g = new T.Group(); g.matrixAutoUpdate = false; g.matrix.copy(this.bank[i]); this.shaken.add(g); const s = this.side(k.cyl[i].bank), single = k.valves.length === 2, top = D.deck + k.roof(0);
      const gas = new GasMesh(B / 2 - 0.0002, mean, new T.Vector3(single ? s * 0.2 * B : 0, top - 0.004, 0)); g.add(gas.mesh); this.gas.push(gas);
      const tool = new T.Group(); tool.position.set(single ? s * 0.2 * B : 0, top - 0.002, 0); if (single) tool.rotation.z = -s * 0.3; g.add(tool);
      if (p.ignition === "si") tool.add(new T.Mesh(merge([[new T.CylinderGeometry(0.006, 0.006, 0.02, 16).translate(0, 0.01, 0), 0xb7babd], [new T.CylinderGeometry(0.009, 0.009, 0.012, 6).translate(0, 0.026, 0), 0x9a9da0], [new T.CylinderGeometry(0.0045, 0.0055, 0.05, 16).translate(0, 0.057, 0), 0xf4f2ee], [new T.CylinderGeometry(0.0012, 0.0012, 0.006, 8).translate(0, -0.002, 0), 0xe5c07a]], true), metal(0xffffff, 0.35, 0.3, true)));
      const flash = new T.Mesh(new T.SphereGeometry(0.0045, 12, 8), new T.MeshBasicMaterial({ color: 0xcfe4ff })); flash.position.set(0, -0.005, 0); flash.visible = false; tool.add(flash); this.sparks.push(flash);
      const nozzle = new T.Group(); // petrol: from the intake side of the roof, diesel: in the middle
      if (p.ignition === "ci") nozzle.position.set(0, top, 0); else nozzle.position.set(s * 0.36 * B, D.deck + k.roof(0.36 * B) + 0.002, 0); if (p.ignition !== "ci") nozzle.rotation.z = -s * 62 * RAD;
      if (direct) { nozzle.add(new T.Mesh(merge([[new T.CylinderGeometry(0.004, 0.003, 0.03, 14).translate(0, 0.015, 0), 0x9ea3a6], [new T.CylinderGeometry(0.009, 0.009, 0.045, 16).translate(0, 0.052, 0), 0x2b2e31]], true), metal(0xffffff, 0.4, 0.5, true)));
        const cones: T.BufferGeometry[] = [], jets = p.ignition === "ci" ? 8 : 6, open = p.ignition === "ci" ? 74 : 24, len = (p.ignition === "ci" ? 0.27 : 0.5) * B; for (let j = 0; j < jets; j++) cones.push(new T.ConeGeometry(len * 0.09, len, 10, 1, true).translate(0, -len / 2, 0).rotateX(open * RAD).rotateY(j * 2 * Math.PI / jets));
        const sp = new T.Mesh(merge(cones), new T.MeshBasicMaterial({ color: 0xe9f1ff, transparent: true, opacity: 0.55, depthWrite: false, side: T.DoubleSide })); sp.renderOrder = 6; sp.visible = false; nozzle.add(sp); this.sprays.push(sp); }
      g.add(nozzle); }
    this.buildTrain(); this.pinion = this.buildEnds();
    this.pipes = new Pipes(k, b => this.side(b), b => this.cutSide[k.cyl.findIndex(c => c.bank === b)]); this.shaken.add(this.pipes.group);
    this.pose({ deg: 0, table: null, running: false, cam: 0, plate: 0, spark: 10, cranking: false, rpm: 0, shafts: [0, 0, 0], gate: 0, boost: 0, metal: 300, flames: [0, 0], vapour: 0, time: 0 });
    const far = this.pipes.far; this.pipes.group.remove(far); this.root.updateMatrixWorld(true); const near = new T.Box3().setFromObject(this.crank); for (const i of [0, 1]) { const top = D.deck + 1.6 * B; for (const c of k.cyl) near.expandByPoint(this.v.set(c.u[0] * top, c.u[1] * top, c.z)); void i; } near.union(new T.Box3().setFromObject(this.pipes.intake)); near.expandByPoint(this.v.set(0, this.pipes.throttle.position.y + 0.02, 0)); near.expandByPoint(this.v.set(0, -D.webR - 0.3 * B, 0)); this.pipes.group.add(far); this.bounds = { near, far: new T.Box3().setFromObject(this.pipes.group).union(near) };
  }
  /** The end of the exhaust with room for a flame behind it, seen from behind and the side. */
  tailBox(): { box: T.Box3; dir: T.Vector3; points: T.Vector3[] } | null {
    const t = this.pipes.tails; if (!t.length) return null; const box = new T.Box3(); for (const q of t) { const c = q.group.position; box.expandByPoint(new T.Vector3(c.x - 0.1, c.y - 0.09, c.z - 0.5)); box.expandByPoint(new T.Vector3(c.x + 0.1, c.y + 0.09, c.z + 0.25)); }
    const { min: a, max: b } = box; return { box, dir: new T.Vector3(1, 0.4, -0.55), points: Array.from({ length: 8 }, (_, i) => new T.Vector3(i & 1 ? a.x : b.x, i & 2 ? a.y : b.y, i & 4 ? a.z : b.z)) };
  }
  /** Points on the surface of the engine, for framing the picture. far = with the whole exhaust, otherwise up to the headers. */
  outline(far: boolean): T.Vector3[] {
    const out: T.Vector3[] = [], pick = (o: T.Object3D) => { if (!far && o === this.pipes.far) return; const g = (o as T.Mesh).geometry as T.BufferGeometry | undefined;
      if (g?.getAttribute("position") && !(o as T.InstancedMesh).isInstancedMesh) { const a = g.getAttribute("position"), step = Math.max(1, Math.floor(a.count / 300)); for (let i = 0; i < a.count; i += step) out.push(new T.Vector3().fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld)); } for (const c of o.children) pick(c); };
    this.root.updateMatrixWorld(true); pick(this.pipes.group); pick(this.crank); const D = this.k.dims, top = D.deck + 1.7 * D.B;
    for (const c of this.k.cyl) for (const x of [-0.6, 0.6]) for (const z of [-0.6, 0.6]) out.push(new T.Vector3(c.u[0] * top + c.p[0] * x * D.B, c.u[1] * top + c.p[1] * x * D.B, c.z + z * D.B)); return out;
  }
  /** Intake valves lie towards the middle of a V and on top of a flat engine. +1 or -1 along p. */
  side(bank: number) { return bank > 0 ? -1 : 1; }
  private copies(g: T.BufferGeometry, m: T.Material, n: number) { const c = new Copies(g, m, n); this.shaken.add(c.mesh); return c; }

  /** Half of every bank, cut through the middle of the bores. The cut face is red, as on a real cutaway engine. */
  private buildHousing() {
    const k = this.k, D = k.dims, { B, deck, wall, headH, roofH, webR } = D, R = B / 2, cast = 0x7b8083, head = 0xaeb3b6, liner = 0xc3c6c8, parts: T.BufferGeometry[] = [], inline = k.banks.length < 2, ends = crankEnds(k);
    for (const b of k.banks) { const cs = k.cyl.filter(c => c.bankIndex === b).sort((x, y) => x.z - y.z), out = -this.cutSide[cs[0].index], z0 = cs[0].z - D.pitch / 2 - 0.05 * B, z1 = cs[cs.length - 1].z + D.pitch / 2 + 0.05 * B, y0 = Math.max(D.l - D.a - D.skirt + 0.02 * B, k.flat ? webR * 0.9 : 0), turn = -cs[0].bank * RAD;
      // block: shape in (z, distance from the cut), pushed along the bore
      const s = new T.Shape(); s.moveTo(z0, 0); for (const c of cs) { s.lineTo(c.z - R, 0); s.absarc(c.z, 0, R, Math.PI, 0, true); } s.lineTo(z1, 0); s.lineTo(z1, wall); s.lineTo(z0, wall); s.closePath();
      const place = (g: T.BufferGeometry, y: number) => g.applyMatrix4(new T.Matrix4().set(0, out, 0, 0, 0, 0, 1, y, 1, 0, 0, 0, 0, 0, 0, 1)).applyMatrix4(new T.Matrix4().makeRotationZ(turn));
      const tag = (g: T.BufferGeometry, body: number, hole?: number) => paint(g, (a, c, d) => { if (Math.max(Math.abs(a.y), Math.abs(c.y), Math.abs(d.y)) < 1e-6) return RED; if (hole !== undefined && [a, c, d].every(q => cs.some(w => Math.abs(Math.hypot(q.x - w.z, q.y) - R) < 1e-5))) return hole; return body; });
      const slab = new T.ExtrudeGeometry(s, { depth: deck - y0, bevelEnabled: false, curveSegments: 28 }); parts.push(place(tag(slab, cast, liner), y0));
      // head: a slab whose underside rises to the ridge of the chamber roof at every cylinder
      const h = new T.Shape(); h.moveTo(z0, 0); for (const c of cs) { h.lineTo(c.z - R, 0); if (roofH > 0) { h.lineTo(c.z - R, roofH); h.lineTo(c.z + R, roofH); } h.lineTo(c.z + R, 0); } h.lineTo(z1, 0); h.lineTo(z1, headH); h.lineTo(z0, headH); h.closePath();
      const hg = new T.ExtrudeGeometry(h, { depth: R, bevelEnabled: false }), hp = hg.getAttribute("position"); for (let i = 0; i < hp.count; i++) if (hp.getZ(i) > R - 1e-6 && Math.abs(hp.getY(i) - roofH) < 1e-7) hp.setY(i, 1e-5); hg.computeVertexNormals();
      paint(hg, (a, c, d) => (Math.max(a.z, c.z, d.z) < 1e-6 ? RED : head)); parts.push(hg.applyMatrix4(new T.Matrix4().set(0, 0, out, 0, 0, 1, 0, deck + 0.0012, 1, 0, 0, 0, 0, 0, 0, 1)).applyMatrix4(new T.Matrix4().makeRotationZ(turn)));
      parts.push(paint(new T.BoxGeometry(wall - R, headH, z1 - z0).toNonIndexed().translate(out * (wall + R) / 2, deck + 0.0012 + headH / 2, (z0 + z1) / 2).applyMatrix4(new T.Matrix4().makeRotationZ(turn)), head));
      if (inline) { // crankcase wall on the side that stays
        const W = webR + 0.12 * B, w = new T.Shape(), t = 0.07 * B; w.moveTo(out * wall, y0 + 0.02 * B); w.lineTo(out * W, y0 - 0.25 * B); w.lineTo(out * W, -0.2 * B); w.absarc(0, -0.2 * B, W, out > 0 ? 0 : Math.PI, out > 0 ? -Math.PI / 2 : -Math.PI / 2, out > 0); w.lineTo(0, -0.2 * B - W + t); w.absarc(0, -0.2 * B, W - t, -Math.PI / 2, out > 0 ? 0 : -Math.PI, out < 0); w.lineTo(out * (W - t), y0 - 0.3 * B); w.lineTo(out * (wall - t), y0 + 0.02 * B); w.closePath();
        parts.push(paint(plate(w, z0, z1), (a, c, d) => (Math.max(Math.abs(a.x), Math.abs(c.x), Math.abs(d.x)) < 1e-6 ? RED : cast))); } }
    if (!inline) { const W = webR + 0.12 * B, t = 0.06 * B, w = new T.Shape(), a0 = -Math.PI / 2 - 0.95, a1 = -Math.PI / 2 + 0.95; w.absarc(0, 0, W, a0, a1, false); w.absarc(0, 0, W - t, a1, a0, true); w.closePath(); parts.push(paint(plate(w, ends.rear + 0.05 * B, ends.front), cast)); }
    // walls that carry the main bearings
    const upTo = Math.max(D.l - D.a - D.skirt, webR) + 0.04 * B; for (const [a, b] of mains(k)) { const z = (a + b) / 2, t = Math.min(b - a, 0.3 * B) * 0.82, r = D.mainR + 0.0008, o = D.mainR * 1.55, w = new T.Shape(), out = -this.cutSide[0];
      if (inline) { w.moveTo(0, r); w.absarc(0, 0, r, Math.PI / 2, -Math.PI / 2, out > 0); w.lineTo(0, -o); w.lineTo(out * o * 0.8, -o); w.lineTo(out * o, -o * 0.4); w.lineTo(out * (webR + 0.08 * B), 0.1 * B); w.lineTo(out * (webR + 0.08 * B), upTo - 0.3 * B); w.lineTo(out * wall * 0.9, upTo); w.lineTo(0, upTo); w.closePath(); }
      else { w.absarc(0, 0, o, 0, 2 * Math.PI, false); const h = new T.Path(); h.absarc(0, 0, r, 0, 2 * Math.PI, true); w.holes.push(h); }
      parts.push(paint(plate(w, z - t / 2, z + t / 2), (p, q, s) => (inline && Math.max(Math.abs(p.x), Math.abs(q.x), Math.abs(s.x)) < 1e-6 ? RED : cast)));
      if (!inline && !k.flat) parts.push(paint(new T.BoxGeometry(o * 0.9, upTo - r, t).toNonIndexed().translate(0, (upTo + r) / 2 + 0.05 * B, z), cast)); }
    this.block.add(new T.Mesh(merge(parts, true), this.housing));
  }

  private valveBase(cyl: number, vi: number, out: T.Matrix4) { // frame with the valve face at the origin and the stem along +y
    const v = this.k.valves[vi], s = this.side(this.k.cyl[cyl].bank); return out.copy(this.bank[cyl]).multiply(this.m2.makeRotationZ(-v.tilt * s * RAD).setPosition(v.p * s, this.k.dims.deck + this.k.roof(v.p), v.z));
  }
  private buildTrain() {
    const k = this.k, D = k.dims, B = D.B, shaft = metal(0xffffff, 0.3, 0.8, true), front = crankEnds(k).front, profiles = k.p.valves.profiles.length, rBase = 0.17 * B, teeth = k.p.timingChainTeeth, r1 = Math.min(0.36 * B, Math.max(0.2 * B, teeth * 0.008 / (2 * Math.PI))), chain = metal(0x55595d, 0.35, 0.85), link = () => merge([new T.BoxGeometry(0.0088, 0.0062, 0.0016).translate(0, 0, 0.0042), new T.BoxGeometry(0.0088, 0.0062, 0.0016).translate(0, 0, -0.0042), rodZ(0.0021, -0.0042, 0.0042, 0.004, 0, 10)]);
    const camshaft = (cx: number, cy: number, lobes: { fire: number; ex: boolean; z: number; contact: number }[], zEnd: number, sprocketZ: number, ratio: number) => {
      const g = new T.Group(); g.position.set(cx, cy, 0); this.shaken.add(g); const zs = lobes.map(l => l.z), zLo = Math.min(...zs) - 0.2 * B, w = 0.115 * B, base = ratio > 1 ? 0.15 * B : rBase;
      g.add(new T.Mesh(merge([[rodZ(base * 0.62, zLo, zEnd, 0, 0, 24), 0xb7bbbe], [gear(2 * teeth, 2 * r1, 2 * r1 * 0.72, 0.007, 0.006).translate(0, 0, sprocketZ), 0x7c8084], ...[0, 1, 2, 3, 4].map(i => [new T.BoxGeometry(2 * r1 * 0.16, 2 * r1 * 0.8, 0.005).translate(0, 2 * r1 * 0.4, 0).rotateZ(i * 72 * RAD).translate(0, 0, sprocketZ), 0x7c8084] as [T.BufferGeometry, number])], true), shaft));
      const sets: T.Object3D[] = []; for (let c = 0; c < profiles; c++) { const m = new T.Mesh(merge(lobes.map(l => [lobe(d => k.lobe(d, l.contact, l.fire, l.ex, c, base, ratio), w).translate(0, 0, l.z), 0xe0e2e4] as [T.BufferGeometry, number]), true), shaft); g.add(m); sets.push(m); } this.cams.push({ group: g, profiles: sets }); return { x: cx, y: cy, r: 2 * r1 };
    };
    const chainOn = (cams: { x: number; y: number; r: number }[], z: number) => { const path = beltPath([{ x: 0, y: 0, r: r1 }, ...cams], 0.008); this.chains.push({ path, copies: this.copies(link(), chain, path.count), z, r: r1 }); this.crank.add(new T.Mesh(paint(gear(teeth, r1, 0, 0.007, 0.006).translate(0, 0, z), 0x7c8084), shaft)); };
    if (k.train !== "ohv") k.banks.forEach((b, bi) => { const cs = k.cyl.filter(c => c.bankIndex === b), sprocketZ = front + (0.1 + bi * 0.14) * B, centres: { x: number; y: number; r: number }[] = [];
      for (const ex of [false, true]) { const vs = k.valves.map((v, i) => ({ v, i })).filter(q => q.v.exhaust === ex); this.valveBase(cs[0].index, vs[0].i, this.m); const c = this.v.set(0, D.valveL + 0.05 * B + rBase, 0).applyMatrix4(this.m), x = c.x, y = c.y, s = this.side(cs[0].bank), contact = cs[0].bank + vs[0].v.tilt * s + 180;
        centres.push(camshaft(x, y, cs.flatMap(q => vs.map(w => ({ fire: q.fire, ex, z: q.z + w.v.z, contact }))), sprocketZ + 0.01, sprocketZ, 1)); }
      chainOn(centres, sprocketZ); });
    else { // cams in the block, pushrods and rockers
      const ratio = 1.7, narrow = k.banks.length > 1 && Math.abs(k.cyl[0].bank) < 30, wide = k.banks.length > 1 && Math.abs(k.cyl[0].bank) >= 30, sprocketZ = front + 0.1 * B, lobes: { fire: number; ex: boolean; z: number; contact: number }[] = [], cx = k.banks.length > 1 ? 0 : 0.55 * B, cy = wide ? D.webR + 0.3 * B : D.webR + 0.12 * B; if (narrow) { this.buildSideTrain(ratio, camshaft, chainOn, sprocketZ); return; }
      for (const c of k.cyl) for (const ex of [false, true]) { const vi = k.valves.findIndex(v => v.exhaust === ex), s = this.side(c.bank); this.valveBase(c.index, vi, this.m); const tip = new T.Vector3(0, D.valveL + 0.04 * B, 0).applyMatrix4(this.m), top = new T.Vector3(s * 0.44 * B, D.valveL + 0.03 * B, 0).applyMatrix4(this.m), contact = Math.atan2(top.x - cx, top.y - cy) / RAD;
        lobes.push({ fire: c.fire, ex, z: tip.z, contact }); const dir = new T.Vector3(Math.sin(contact * RAD), Math.cos(contact * RAD), 0); this.train.push({ top, tip, bottom: new T.Vector3(cx, cy, tip.z).addScaledVector(dir, 0.15 * B), lift: 0, cyl: c.index, ex }); }
      chainOn([camshaft(cx, cy, lobes, sprocketZ + 0.01, sprocketZ, ratio)], sprocketZ);
      const n = this.train.length, arm = this.train[0].top.distanceTo(this.train[0].tip); this.rockers = this.copies(merge([new T.BoxGeometry(arm * 1.16, 0.075 * B, 0.1 * B), rodZ(0.075 * B, -0.08 * B, 0.08 * B, 0.13 * arm, 0, 20)]), metal(0xc2a15a, 0.4, 0.7), n); this.pushrods = this.copies(new T.CylinderGeometry(0.004, 0.004, 1, 12), metal(0xb4b8bb, 0.3, 0.85), n); this.lifters = this.copies(new T.CylinderGeometry(0.1 * B, 0.1 * B, 0.3 * B, 20).translate(0, 0.15 * B, 0), metal(0x8a8e92, 0.35, 0.8), n);
    }
  }
  /** Narrow V-twins: one cam per cylinder in a case at the end of the crank, pushrods beside the cylinders, rockers along the head. */
  private buildSideTrain(ratio: number, camshaft: (cx: number, cy: number, lobes: { fire: number; ex: boolean; z: number; contact: number }[], zEnd: number, sprocketZ: number, ratio: number) => { x: number; y: number; r: number }, chainOn: (cams: { x: number; y: number; r: number }[], z: number) => void, sprocketZ: number) {
    const k = this.k, D = k.dims, B = D.B, z0 = k.throws[0].z + k.throws[0].length / 2 + 0.66 * B, cams: { x: number; y: number; r: number }[] = [];
    for (const c of k.cyl) { const cx = Math.sign(c.bank) * 0.42 * B, cy = 0.62 * B, lobes: { fire: number; ex: boolean; z: number; contact: number }[] = [];
      for (const ex of [false, true]) { const vi = k.valves.findIndex(v => v.exhaust === ex), z = z0 + (ex ? 0.14 : 0) * B; this.valveBase(c.index, vi, this.m); const tip = new T.Vector3(0, D.valveL + 0.04 * B, 0).applyMatrix4(this.m), top = new T.Vector3(tip.x + (ex ? -0.12 : 0.12) * B, tip.y, z), contact = Math.atan2(top.x - cx, top.y - cy) / RAD, dir = new T.Vector3(Math.sin(contact * RAD), Math.cos(contact * RAD), 0);
        lobes.push({ fire: c.fire, ex, z, contact }); this.train.push({ top, tip, bottom: new T.Vector3(cx, cy, z).addScaledVector(dir, 0.15 * B), lift: 0, cyl: c.index, ex }); }
      cams.push(camshaft(cx, cy, lobes, sprocketZ + 0.35 * B, sprocketZ + 0.3 * B, ratio)); }
    chainOn(cams, sprocketZ + 0.3 * B);
    const n = this.train.length; this.rockers = this.copies(new T.BoxGeometry(1, 0.08 * B, 0.09 * B), metal(0xc2a15a, 0.4, 0.7), n); this.pushrods = this.copies(new T.CylinderGeometry(0.005, 0.005, 1, 12), metal(0xb4b8bb, 0.3, 0.85), n); this.lifters = this.copies(new T.CylinderGeometry(0.09 * B, 0.09 * B, 0.3 * B, 20).translate(0, 0.15 * B, 0), metal(0x8a8e92, 0.35, 0.8), n); this.long = true;
  }
  private long = false;
  /** Flywheel, starter, front pulley and belt. Returns the starter pinion. */
  private buildEnds() {
    const k = this.k, D = k.dims, B = D.B, e = crankEnds(k), teeth = k.p.starter.ringGearTeeth, r = teeth * 0.00214 / 2, z = e.rear - 0.15 * B, dark = metal(0xffffff, 0.4, 0.75, true); // ring gear module 2.14 mm
    const holes = new T.Shape(); holes.absarc(0, 0, r * 0.95, 0, 2 * Math.PI, false); for (let i = 0; i < 6; i++) { const h = new T.Path(); h.absarc(r * 0.66 * Math.cos(i * Math.PI / 3), r * 0.66 * Math.sin(i * Math.PI / 3), r * 0.1, 0, 2 * Math.PI, true); holes.holes.push(h); }
    this.crank.add(new T.Mesh(merge([[plate(holes, z - 0.012, z + 0.012, 0.002, 48), 0x5f6468], [gear(teeth, r, r * 0.94, 0.012, 0.0045).translate(0, 0, z), 0x9da2a5]], true), dark));
    const fz = e.front + (0.36 + 0.14 * k.banks.length) * B, rp = 0.62 * B, pulley = (q: number, x: number, y: number) => { const g = new T.Group(); g.position.set(x, y, 0); const lip = q * 1.05; g.add(new T.Mesh(merge([[rodZ(q, fz - 0.011, fz + 0.011, 0, 0, 40), 0x34383b], [rodZ(lip, fz - 0.013, fz - 0.011, 0, 0, 40), 0x6e7377], [rodZ(lip, fz + 0.011, fz + 0.013, 0, 0, 40), 0x6e7377], [rodZ(q * 0.35, fz + 0.012, fz + 0.02, 0, 0, 6), 0xb9bdc0], ...[0, 1, 2].map(i => [new T.BoxGeometry(q * 0.18, q * 0.45, 0.003).translate(0, q * 0.62, fz + 0.0135).rotateZ(i * 120 * RAD), 0x8b9094] as [T.BufferGeometry, number])], true), dark)); return g; };
    if (k.cyl.length < 3) return new T.Group(); // motorcycles have no belt and no car starter
    const front = pulley(rp, 0, 0); this.crank.add(front); const s = -1, alt = k.flat ? { x: s * 1.1 * B, y: -1.15 * B, r: 0.3 * B } : { x: s * (k.banks.length < 2 ? 1.75 : 2.1) * B, y: 0.75 * B, r: 0.3 * B }, pump = k.flat ? { x: 0.95 * B, y: -0.75 * B, r: 0.36 * B } : { x: 0, y: 1.35 * B, r: 0.42 * B };
    for (const q of [alt, pump]) { const g = pulley(q.r, q.x, q.y); this.shaken.add(g); this.belts.push(g); this.beltR.push(rp / q.r); }
    this.shaken.add(new T.Mesh(rodZ(0.62 * B, fz - 0.05 - 0.9 * B, fz - 0.03, alt.x, alt.y, 32), metal(0x9fa4a7, 0.5, 0.6)));
    const path = beltPath([{ x: 0, y: 0, r: rp }, alt, pump], 0.01), sh = new T.Shape(), o = { x: 0, y: 0, angle: 0 }; for (let i = 0; i < path.count; i++) { path.point(i * path.length / path.count, o); const nx = -Math.sin(o.angle) * 0.0035, ny = Math.cos(o.angle) * 0.0035; if (i) sh.lineTo(o.x + nx, o.y + ny); else sh.moveTo(o.x + nx, o.y + ny); } sh.closePath(); const inner = new T.Path(); for (let i = 0; i < path.count; i++) { path.point(i * path.length / path.count, o); if (i) inner.lineTo(o.x, o.y); else inner.moveTo(o.x, o.y); } inner.closePath(); sh.holes.push(inner); this.shaken.add(new T.Mesh(plate(sh, fz - 0.009, fz + 0.009), metal(0x17191a, 0.8, 0.05)));
    const pin = new T.Group(), a = (k.flat ? 150 : 118) * RAD * s, d = r + 0.0118; pin.position.set(d * Math.sin(a), d * Math.cos(a), z); pin.add(new T.Mesh(paint(gear(10, 0.0118, 0, 0.018, 0.0045), 0xc8ccce), dark)); this.shaken.add(pin); const body = new T.Mesh(merge([[rodZ(0.034, 0.03, 0.15, 0, 0, 32), 0x303438], [rodZ(0.006, -0.01, 0.04, 0, 0, 16), 0xb9bdc0], [rodZ(0.017, 0.045, 0.13, 0, 0.05, 24), 0x8a8f93]], true), dark); body.position.copy(pin.position); this.shaken.add(body); return pin;
  }

  setHousing(h: Housing) { this.block.visible = h !== "none"; const g = h === "glass", m = this.housing; m.transparent = g; m.opacity = g ? 0.16 : 1; m.depthWrite = !g; m.needsUpdate = true; this.block.renderOrder = 7; }
  /** The turbos or the supercharger with a little room around them, and the side they are seen best from. */
  boostBox() {
    const t = this.pipes.turning; if (!t.length) return null; this.root.updateMatrixWorld(true); const box = new T.Box3(), points: T.Vector3[] = []; for (const q of t) box.expandByObject(q.group); const c = box.getCenter(new T.Vector3()); box.expandByScalar(0.07);
    for (let i = 0; i < 8; i++) points.push(new T.Vector3(i & 1 ? box.min.x : box.max.x, i & 2 ? box.min.y : box.max.y, i & 4 ? box.min.z : box.max.z)); const s = Math.sign(Math.abs(c.x) < 0.02 ? 1 : c.x), turbo = t[0].axis === "x";
    return { box, points, dir: turbo ? new T.Vector3(s, this.k.flat ? -0.3 : 0.35, -0.55).normalize() : t[0].group.position.y > this.k.dims.deck && t.length > 1 ? new T.Vector3(0.55, 1, 0.6).normalize() : new T.Vector3(s * 0.5, 0.25, 1).normalize() };
  }
  setPipes(on: boolean) { this.pipes.group.visible = on; }

  /** Moves everything to one crank angle. No memory is allocated here. */
  pose(o: Pose) {
    const k = this.k, D = k.dims, B = D.B, th = o.deg, { m, m2, v, s, q } = this, deg = wrap(th, 720); this.crank.rotation.z = -deg * RAD;
    for (const c of k.cyl) { const i = c.index, a = k.local(i, th), side = this.side(c.bank), h = k.pinHeight(a), lean = k.rodAngle(a), ph = k.crownHeight(a);
      m.copy(this.bank[i]).multiply(m2.makeTranslation(D.d, h, 0)); this.pistons[side > 0 ? 0 : 1].set(i, m); this.pistons[side > 0 ? 1 : 0].set(i, m2.makeScale(0, 0, 0));
      m.copy(this.bank[i]).multiply(m2.makeRotationZ(lean * RAD).setPosition(D.a * Math.sin(a * RAD), D.a * Math.cos(a * RAD), 0)); this.rods.set(i, m);
      const t = o.table && o.table.nc === k.cyl.length ? o.table.cyl : null, row = Math.floor(deg), f = deg - row, at = (n: number) => t ? t[(row * k.cyl.length + i) * TAB.fields + n] * (1 - f) + t[(((row + 1) % 720) * k.cyl.length + i) * TAB.fields + n] * f : [101325, 320, 0, 0, 0, 0][n];
      const burning = o.running && (a < 180 || a > 690) && at(TAB.burn) > 0; this.gas[i].set(ph, at(TAB.p), at(TAB.T), at(TAB.burn), burning && at(TAB.burn) < 0.995, at(TAB.burned));
      const before = a > 360 ? a - 720 : a; this.sparks[i].visible = o.running && k.p.ignition === "si" && before >= -o.spark && before < -o.spark + 7;
      if (this.sprays.length) { const spray = this.sprays[i], ci = k.p.ignition === "ci", from = ci ? wrap(-o.spark - 7, 720) : 420, len = Math.min(140, ci ? 6 + 0.006 * o.rpm : 12 + 0.012 * o.rpm), w = wrap(a - from, 720); spray.visible = o.running && w < len; if (spray.visible) spray.scale.setScalar(0.35 + 0.65 * Math.min(1, w / 8)); }
    }
    let a = 0, b = 0, n = 0; for (const c of k.cyl) for (let j = 0; j < k.valves.length; j++) { const w = k.valves[j], L = k.lift(k.local(c.index, th), w.exhaust, o.cam); this.valveBase(c.index, j, m); m.multiply(m2.makeTranslation(0, -L, 0)); if (w.exhaust) this.valvesEx.set(b++, m); else this.valvesIn.set(a++, m);
      m.multiply(m2.makeTranslation(0, D.valveL + 0.018 * B, 0)); this.caps.set(n, m); m.multiply(m2.makeTranslation(0, -0.03 * B - D.springL + L, 0)); m.multiply(m2.makeScale(1, D.springL - L, 1)); this.springs.set(n++, m); }
    for (const c of this.cams) { c.group.rotation.z = -deg * RAD / 2; c.profiles.forEach((g, i) => { g.visible = i === Math.min(o.cam, c.profiles.length - 1); }); }
    if (this.rockers) this.train.forEach((t, i) => { const L = k.lift(k.local(t.cyl, th), t.ex, o.cam), up = L / 1.7; v.subVectors(t.top, t.bottom).normalize(); s.copy(t.bottom).addScaledVector(v, up); // lifter, rod, rocker
      q.setFromUnitVectors(T.Object3D.DEFAULT_UP, v); m.makeRotationFromQuaternion(q).setPosition(s); this.lifters!.set(i, m); const len = t.top.distanceTo(t.bottom) - 0.2 * B; s.addScaledVector(v, 0.2 * B + len / 2); m.makeRotationFromQuaternion(q).multiply(m2.makeScale(1, len, 1)).setPosition(s); this.pushrods!.set(i, m);
      if (this.long) { s.copy(t.top).addScaledVector(v, up); const w = this.w.copy(t.tip); this.valveBase(t.cyl, k.valves.findIndex(x => x.exhaust === t.ex), m2); w.y -= L * m2.elements[5]; w.x -= L * m2.elements[4]; v.subVectors(s, w); const len2 = v.length(); q.setFromUnitVectors(this.xAxis, v.normalize()); m.makeRotationFromQuaternion(q).multiply(m2.makeScale(len2 * 1.06, 1, 1)).setPosition((s.x + w.x) / 2, (s.y + w.y) / 2 + 0.03 * B, (s.z + w.z) / 2); this.rockers!.set(i, m); return; }
      const dx = t.top.x - t.tip.x, dy = t.top.y - t.tip.y, arm = Math.hypot(dx, dy), turn = Math.asin(Math.min(1, (L + up) / arm)) * Math.sign(this.side(k.cyl[t.cyl].bank)); s.addVectors(t.top, t.tip).multiplyScalar(0.5); const px = dx / arm * 0.13 * arm, py = dy / arm * 0.13 * arm; m.makeRotationZ(Math.atan2(dy, dx) + turn); s.x += px - Math.cos(Math.atan2(dy, dx) + turn) * 0.13 * arm; s.y += py - Math.sin(Math.atan2(dy, dx) + turn) * 0.13 * arm; m.setPosition(s.x, s.y + 0.04 * B, s.z); this.rockers!.set(i, m); });
    for (const c of this.chains) { const p = this.pose1, base = wrap(th * RAD * c.r, 2 * c.path.length / c.path.count); for (let i = 0; i < c.path.count; i++) { c.path.point(base + i * c.path.length / c.path.count, p); m.makeRotationZ(p.angle).setPosition(p.x, p.y, c.z); c.copies.set(i, m); } c.copies.done(); }
    this.belts.forEach((g, i) => { g.rotation.z = -wrap(th * this.beltR[i], 360) * RAD; }); this.pinion.rotation.z = wrap(th * k.p.starter.ringGearTeeth / 10, 360) * RAD; this.pinion.visible = true; this.pinion.position.z = crankEnds(k).rear - 0.15 * B + (o.cranking ? 0 : 0.026);
    for (const c of [this.rods, ...this.pistons, this.valvesIn, this.valvesEx, this.springs, this.caps, this.rockers, this.pushrods, this.lifters]) c?.done();
    this.pipes.plateDisc.rotation.x = -(6 + 82 * o.plate) * RAD; for (const t of this.pipes.turning) { const a = t.ratio ? wrap(th * t.ratio, 720) * RAD * t.dir : o.shafts[t.stage] * RAD; if (t.axis === "x") t.group.rotation.x = a; else t.group.rotation.z = a; } for (const f of this.pipes.flaps) f.group.rotation.x = 1.1 * o.gate; 
    this.pipes.heat(o.metal, o.flames, o.vapour, o.time);
    if (o.table) this.pipes.update(o.table, deg, o.boost); else this.pipes.neutral();
    this.shakeTo(o, deg);
  }
  /** The engine moves on soft mounts: free forces of the pistons against the engine mass, shown five times larger. */
  private shakeTo(o: Pose, deg: number) {
    if (o.rpm < 100) { this.shaken.position.set(0, 0, 0); this.shaken.rotation.set(0, 0, 0); return; }
    const k = this.k, D = k.dims, f = k.shake(deg), n = k.cyl.length, lam = D.a / D.l, mr = k.p.reciprocatingMass, M = 60 + 45000 * n * Math.PI / 4 * D.B * D.B * 2 * D.a, g = 5 * mr * D.a / M, J = M * (k.length ** 2 / 12 + 0.02), gm = 5 * mr * D.a * D.pitch / J;
    const half = 0.5; // counterweights carry half of the first order
    this.shaken.position.set(-g * (half * f.f1[0] + lam / 4 * f.f2[0]), -g * (half * f.f1[1] + lam / 4 * f.f2[1]), 0); this.shaken.rotation.set(gm * (half * f.m1[1] + lam / 4 * f.m2[1]), -gm * (half * f.m1[0] + lam / 4 * f.m2[0]), 0);
  }
  dispose() { this.root.traverse(o => { const x = o as T.Mesh; if (x.isMesh) { x.geometry.dispose(); for (const m of Array.isArray(x.material) ? x.material : [x.material]) m.dispose(); (x as T.InstancedMesh).isInstancedMesh && (x as T.InstancedMesh).dispose(); } }); this.pipes.dispose(); }
}
