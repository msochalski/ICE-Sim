// Where every moving part is, in closed form from the crank angle (spec 8.1). No graphics here, so tests can compare it with the physics.
// Engine axes in metres: x to the side, y up, z along the crank with the front of the engine at +z. Seen from the front the crank turns clockwise.
// Each cylinder has its own axes: u along the bore away from the crank, p across it. All angles in degrees.
import type { CamProfile, EnginePreset } from "../presets/schema.ts";
const RAD = Math.PI / 180, wrap = (a: number, m: number) => ((a % m) + m) % m;

export interface ValveSpec { exhaust: boolean; p: number; z: number /* centre of the head on the seat, from the bore axis */; tilt: number /* deg, stem leans outward */; r: number }
export interface Cylinder { index: number; bank: number; bankIndex: number; fire: number; z: number; throw: number; u: [number, number]; p: [number, number] }
export interface Throw { z: number; length: number; pin: number /* deg from y towards x */; cylinders: number[] }
export interface Dims {
  B: number; a: number; l: number; d: number; sMax: number; pitch: number; compHeight: number; skirt: number; pinR: number;
  gap: number /* piston to deck at top dead centre */; deck: number /* height of the block face above the crank axis */; roofTan: number; roofH: number;
  crankPinR: number; mainR: number; rodW: number; webR: number; wall: number /* half width of block and head */; headH: number; valveL: number; springL: number;
}
export type Train = "dohc" | "sohc" | "ohv";
const FLAT = 60; // bank angles above this belong to a flat engine

export class Kinematics {
  readonly p: EnginePreset; readonly dims: Dims; readonly cyl: Cylinder[]; readonly throws: Throw[]; readonly valves: ValveSpec[]; readonly train: Train;
  readonly flat: boolean; readonly length: number; readonly banks: number[];
  private pocketCache = new Map<string, number>();
  constructor(p: EnginePreset) {
    this.p = p; const g = p.geometry, B = g.bore, a = g.stroke / 2, l = g.rod, d = g.pinOffset ?? 0, sMax = Math.sqrt((a + l) ** 2 - d * d);
    this.train = p.valvetrain ?? "dohc"; this.flat = p.cylinders.some(c => Math.abs(c.bankAngle) > FLAT); this.banks = [...new Set(p.cylinders.map(c => c.bankIndex))].sort();
    const Ap = Math.PI * B * B / 4, Vd = Ap * (sMax - Math.sqrt((l - a) ** 2 - d * d)), Vc = Vd / (g.compression - 1), ci = p.ignition === "ci";
    // roof of the combustion chamber: a tent whose volume, 1.8 tan(angle) R^3, holds what the gap at the top does not
    const gap = 0.0008, R = B / 2, roofTan = ci ? 0 : Math.min(Math.tan(30 * RAD), Math.max(0, Vc - gap * Ap) / (1.808 * R ** 3)), roofH = roofTan * R;
    const compHeight = 0.36 * B, skirt = Math.min(0.30 * B, l - a - 0.5 * B), deck = sMax + compHeight + gap, pitch = g.boreSpacing ?? 1.13 * B;
    this.dims = { B, a, l, d, sMax, pitch, compHeight, skirt, pinR: 0.13 * B, gap, deck, roofTan, roofH, crankPinR: 0.285 * B, mainR: 0.32 * B, rodW: (this.flat ? 0.235 : 0.255) * B,
      webR: Math.max(a + 0.2 * B, Math.min(a + 0.42 * B, l - a - skirt - 0.03 * B)), wall: 0.62 * B, headH: 0.42 * B, valveL: 1.12 * B, springL: 0.36 * B };
    this.valves = this.placeValves(); this.cyl = []; this.throws = []; this.placeCylinders();
    const zs = this.cyl.map(c => c.z); this.length = Math.max(...zs) - Math.min(...zs) + pitch;
  }
  private placeValves(): ValveSpec[] {
    const { B, roofTan } = this.dims, v = this.p.valves, tilt = Math.atan(roofTan) / RAD, out: ValveSpec[] = [];
    for (const [k, s] of [[false, v.intake], [true, v.exhaust]] as const) { const r = s.diameter / 2, o = k ? v.intake.diameter / 2 : v.exhaust.diameter / 2;
      if (s.count === 1) { const z = (k ? -1 : 1) * (B / 2 - r - 0.002); // one of each: side by side along the crank
        const span = r + o + 0.002, room = Math.abs(z) + (B / 2 - o - 0.002); out.push({ exhaust: k, p: 0, z: room < span ? z * span / room : z, tilt: 0, r }); }
      else for (let i = 0; i < s.count; i++) { const sgn = k ? -1 : 1, z = (i - (s.count - 1) / 2) * (2 * r + 0.0025);
        const far = Math.max(r * Math.cos(tilt * RAD) + 0.0012, Math.sqrt(Math.max(0, (B / 2 - 0.0012) ** 2 - z * z)) - r); // as far out as the bore allows
        out.push({ exhaust: k, p: sgn * Math.min(far, 0.3 * B), z, tilt: sgn * tilt, r }); } }
    return out;
  }
  private placeCylinders() {
    const { pitch, rodW, crankPinR } = this.dims, cs = this.p.cylinders, mid = (Math.min(...cs.map(c => c.axial)) + Math.max(...cs.map(c => c.axial))) / 2;
    const key = (c: { axial: number }) => c.axial, rows = [...new Set(cs.map(key))].sort((x, y) => x - y), two = this.banks.length > 1;
    for (const row of rows) { // cylinders in the same row of a V sit side by side on the crank
      const here = cs.map((c, i) => ({ c, i })).filter(q => q.c.axial === row).sort((x, y) => x.c.bankIndex - y.c.bankIndex), z0 = (mid - row) * pitch;
      const pin = here.map(q => wrap(q.c.bankAngle - q.c.firingAngle, 360)), shared = here.length === 2 && !this.flat && Math.abs(wrap(pin[0] - pin[1] + 180, 360) - 180) < 0.01;
      here.forEach((q, k) => {
        const off = !two ? 0 : this.flat ? (q.c.bankIndex ? -pitch / 4 : pitch / 4) : (q.c.bankIndex ? -1 : 1) * rodW * (shared ? 0.5 : 0.68), b = q.c.bankAngle * RAD;
        if (shared && k === 1) this.throws[this.throws.length - 1].cylinders.push(q.i);
        else this.throws.push({ z: shared ? z0 : z0 + off, length: shared ? 2 * rodW : rodW * (two && !this.flat ? 1 : 1.06), pin: pin[k], cylinders: [q.i] });
        this.cyl.push({ index: q.i, bank: q.c.bankAngle, bankIndex: q.c.bankIndex, fire: q.c.firingAngle, z: z0 + off, throw: this.throws.length - 1, u: [Math.sin(b), Math.cos(b)], p: [Math.cos(b), -Math.sin(b)] });
      });
    }
    this.throws.sort((x, y) => y.z - x.z); this.cyl.sort((x, y) => x.index - y.index); for (const c of this.cyl) c.throw = this.throws.findIndex(t => t.cylinders.includes(c.index)); void crankPinR;
  }
  /** Crank angle of cylinder i from its own firing top dead centre, 0 to 720. */
  local(i: number, theta: number) { return wrap(theta - this.cyl[i].fire, 720); }
  /** Height of the piston pin above the crank axis. */
  pinHeight(local: number) { const { a, l, d } = this.dims, s = Math.sin(local * RAD), c = Math.cos(local * RAD); return a * c + Math.sqrt(l * l - (a * s - d) ** 2); }
  crownHeight(local: number) { return this.pinHeight(local) + this.dims.compHeight; }
  /** Lean of the rod from the bore axis: positive when the crank end is on the p side. */
  rodAngle(local: number) { const { a, l, d } = this.dims; return Math.asin((a * Math.sin(local * RAD) - d) / l) / RAD; }
  /** Crank pin centre in engine axes, found through the bore axes of cylinder i. */
  crankPin(i: number, theta: number): [number, number] {
    const c = this.cyl[i], t = (theta - c.fire) * RAD, a = this.dims.a, cu = a * Math.cos(t), cp = a * Math.sin(t); return [cu * c.u[0] + cp * c.p[0], cu * c.u[1] + cp * c.p[1]];
  }
  /** The same point from the crankshaft itself. */
  throwPin(k: number, theta: number): [number, number] { const t = (theta + this.throws[k].pin) * RAD; return [this.dims.a * Math.sin(t), this.dims.a * Math.cos(t)]; }
  profile(cam = 0): CamProfile { return this.p.valves.profiles[Math.min(cam, this.p.valves.profiles.length - 1)]; }
  /** Valve lift in m, the same curve the physics uses: L sin(pi x)^1.5 from seat to seat. */
  lift(local: number, exhaust: boolean, cam = 0) {
    const c = this.profile(cam), from = exhaust ? 180 - c.exhaustOpenBBDC : 360 - c.intakeOpenBTDC, len = exhaust ? c.exhaustOpenBBDC + 180 + c.exhaustCloseATDC : c.intakeOpenBTDC + 180 + c.intakeCloseABDC;
    const x = wrap(local - from, 720) / len; return x >= 1 ? 0 : (exhaust ? c.exhaustLift : c.intakeLift) * Math.sin(Math.PI * x) ** 1.5;
  }
  /** Radius of a cam lobe in direction delta (deg from y towards x) at crank angle 0. contact = direction from the cam to its follower. */
  lobe(delta: number, contact: number, fire: number, exhaust: boolean, cam: number, base: number, ratio = 1) { return base + this.lift(wrap(2 * (contact - delta) - fire, 720), exhaust, cam) / ratio; }

  /** Height of the chamber roof above the deck at distance p from the ridge. */
  roof(p: number) { const { roofH, roofTan } = this.dims; return Math.max(0, roofH - Math.abs(p) * roofTan); }
  /** Lowest height of a valve face above the crown plane over the whole cycle, at the lateral position p. Negative: a pocket is needed. */
  private reach(v: ValveSpec, p: number) {
    const s = Math.sin(v.tilt * RAD), c = Math.cos(v.tilt * RAD); let m = 1;
    for (let cam = 0; cam < this.p.valves.profiles.length; cam++) for (let a = 300; a <= 420; a++) { const L = this.lift(a, v.exhaust, cam); if (L <= 0) continue;
      const y = this.dims.deck + this.roof(v.p) - L * c - (p - (v.p - L * s)) * s / c - this.crownHeight(a); if (y < m) m = y; }
    return m;
  }
  /** Depth of the valve pockets in the piston crown at p, z, in m. Cut so that an open valve keeps 1.5 mm. */
  pocket(p: number, z: number) {
    if (this.p.ignition === "ci") { let d = 0; for (const v of this.valves) d = Math.max(d, this.pocketOf(v, p, z)); return d; }
    let d = 0; for (const v of this.valves) d = Math.max(d, this.pocketOf(v, p, z)); return d;
  }
  private pocketOf(v: ValveSpec, p: number, z: number) {
    if ((p - v.p) ** 2 + (z - v.z) ** 2 > (v.r + 0.0025) ** 2) return 0;
    const k = `${v.exhaust}${v.p.toFixed(5)}`; let r0 = this.pocketCache.get(k + "a"), r1 = this.pocketCache.get(k + "b");
    if (r0 === undefined) { this.pocketCache.set(k + "a", r0 = this.reach(v, v.p - v.r)); this.pocketCache.set(k + "b", r1 = this.reach(v, v.p + v.r)); }
    const x = (p - (v.p - v.r)) / (2 * v.r), y = Math.min(r0 + (r1! - r0) * x, 1); return Math.max(0, 0.0015 - y);
  }
  /** Bowl of a diesel piston, m below the crown at radius r. Its volume holds the part of the clearance volume that is not above the crown. */
  bowl(r: number) {
    if (this.p.ignition !== "ci") return 0; const { B, gap } = this.dims, g = this.p.geometry, Ap = Math.PI * B * B / 4, V = Ap * 2 * this.dims.a / (g.compression - 1) - gap * Ap, rb = 0.29 * B, depth = V / (Math.PI * rb * rb * 0.72);
    return r >= rb ? 0 : depth * Math.min(1, (1 - r / rb) * 6) * (0.62 + 0.38 * Math.min(1, r / rb * 1.6));
  }
  /** Smallest distance in m between any open valve and the crown, over the whole cycle and every cam. Checked point by point, not from the pocket formula. */
  valveClearance() {
    let best = Infinity, at = 0, ex = false;
    for (const v of this.valves) { const s = Math.sin(v.tilt * RAD), c = Math.cos(v.tilt * RAD), pts: [number, number][] = [[0, 0]]; for (let k = 0; k < 24; k++) pts.push([v.r * Math.cos(k * 15 * RAD), v.r * Math.sin(k * 15 * RAD)]);
      for (let cam = 0; cam < this.p.valves.profiles.length; cam++) for (let a = 0; a < 720; a += 1) { const L = this.lift(a, v.exhaust, cam); if (L <= 0) continue; const crown = this.crownHeight(a);
        for (const [q, w] of pts) { const p = v.p - L * s + q * c, z = v.z + w, y = this.dims.deck + this.roof(v.p) - L * c - q * s, gap = y - (crown - this.pocket(p, z) - this.bowl(Math.hypot(p, z))); if (gap < best) { best = gap; at = a; ex = v.exhaust; } } } }
    return { gap: best, angle: at, exhaust: ex };
  }
  maxPocket() { let m = 0; const R = this.dims.B / 2; for (let p = -R; p <= R; p += R / 40) for (let z = -R; z <= R; z += R / 40) m = Math.max(m, this.pocket(p, z)); return m; }
  /** Free forces and moments of the moving pistons at a crank angle, before balancing. Units as in the table of spec 6: one cylinder's first or second order force, times one bore spacing for moments. */
  shake(theta: number) {
    const f1 = [0, 0], f2 = [0, 0], m1 = [0, 0], m2 = [0, 0], pitch = this.dims.pitch, mid = this.cyl.reduce((s, c) => s + (this.flat ? c.z : this.row(c)), 0) / this.cyl.length;
    for (const c of this.cyl) { const t = (theta - c.fire) * RAD, a = Math.cos(t), b = Math.cos(2 * t), z = ((this.flat ? c.z : this.row(c)) - mid) / pitch;
      for (let k = 0; k < 2; k++) { f1[k] += a * c.u[k]; f2[k] += b * c.u[k]; m1[k] += a * c.u[k] * z; m2[k] += b * c.u[k] * z; } }
    return { f1, f2, m1, m2 };
  }
  private row(c: Cylinder) { const cs = this.p.cylinders; return -cs[c.index].axial * this.dims.pitch; }
}
