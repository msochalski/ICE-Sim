// The Wankel engine in 3D: housings in the shape the rotor tips draw, rotors on the eccentric shaft, the 3:2 gears, ports in the side walls.
// The engine is drawn pulled apart along its shaft, so that every rotor can be seen. All other sizes are real.
import * as T from "three";
import type { EnginePreset } from "../presets/schema.ts";
import { TAB } from "../sim/core.ts";
import { turnOf } from "../presets/chambers.ts";
import { heat } from "./gas.ts";
import type { Pose } from "./model.ts";
import { RotorKin, type P2 } from "./rotor.ts";
import { gear, paint, plate, rodZ } from "./shapes.ts";
import { RAD, Special, V, heading, metal, walk, wrap } from "./special.ts";
const APART = 3.3 /* distance of the rotors over their width */, WALL = 0.03 /* m, side walls */, RING = 51, SUN = 34 /* teeth */, SEG = 40;
const poly = (n: number, f: (i: number) => P2) => Array.from({ length: n }, (_, i) => new T.Vector2(...f(i)));
export class Rotary3D extends Special {
  readonly home = V(0.85, 0.2, 1); readonly kin: RotorKin; private shaft = new T.Group(); private rotors: T.Group[] = []; private gas: { mesh: T.Mesh; pos: T.BufferAttribute; col: T.BufferAttribute; rotor: number; k: number; chamber: number }[] = []; private sparks: T.Mesh[] = []; private turn: number; private w: P2 = [0, 0]; private c1 = new T.Color(); private c2 = new T.Color();
  private z: number[];
  constructor(p: EnginePreset) {
    super(p); const k = this.kin = new RotorKin(p), n = k.fire.length, w = k.w; this.turn = turnOf(p); this.z = k.fire.map((_, r) => ((n - 1) / 2 - r) * w * APART);
    const cast = metal(0xffffff, 0.6, 0.15, true); cast.side = T.DoubleSide; this.glass.push(cast); const parts: T.BufferGeometry[] = [], inner = poly(180, i => k.wall(i * 2)), outer = poly(180, i => { const [x, y] = k.wall(i * 2), q = Math.hypot(x, y); return [x * (q + 0.026) / q, y * (q + 0.026) / q]; });
    const ring = new T.Shape(outer); ring.holes.push(new T.Path([...inner].reverse())); for (let i = 0; i < 34; i++) { const b = i / 34 * 360, [x, y] = k.wall(b), q = Math.hypot(x, y), at = (q + 0.013) / q, h = new T.Path(); if (Math.abs(b - 90) < 21) continue; h.absarc(x * at, y * at, 0.0052, 0, 2 * Math.PI, true); ring.holes.push(h); } // water passages
    const side = new T.Shape(outer), bore = new T.Path(); bore.absarc(0, 0, 0.024, 0, 2 * Math.PI, true); side.holes.push(bore);
    const deg = p.rotary!.ports.map(q => (q.side === "exhaust" ? { q, o: 180 - q.opens * 2 / 3, c: 360 - q.closes * 2 / 3 } : { q, o: 360 + q.opens * 2 / 3, c: 540 + q.closes * 2 / 3 })), quads = this.portQuads(deg.map(d => ({ o: d.o, c: d.c, ex: d.q.side === "exhaust" })));
    const centre = (ex: boolean) => { const c = V(0, 0, 0); let m = 0; quads.forEach((g, i) => { if ((deg[i].q.side === "exhaust") === ex) for (const q of g) { c.x += q[0][0]; c.y += q[0][1]; m++; } }); return c.divideScalar(Math.max(1, m)); }, inAt = centre(false), exAt = centre(true);
    this.z.forEach((z, r) => {
      parts.push(paint(plate(ring, z - w / 2, z + w / 2), 0xb4b9bc)); parts.push(paint(plate(side, z - w / 2 - WALL, z - w / 2), 0x787d80));
      // ports: openings in the side wall, uncovered by the rotor that slides over it
      quads.forEach((g, i) => { const ex = deg[i].q.side === "exhaust", pos: number[] = []; for (const [a, b, c, d] of g) for (const q of [a, b, c, a, c, d]) pos.push(q[0], q[1], z - w / 2 + 0.0004); const m = new T.BufferGeometry(); m.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); m.computeVertexNormals(); this.shaken.add(new T.Mesh(m, new T.MeshStandardMaterial({ color: ex ? 0x7a3a1c : [0x1d3f66, 0x2c5f94, 0x4b86c4][i % 3], roughness: 0.8, side: T.DoubleSide }))); });
      const rot = this.rotor(k); this.rotors.push(rot); this.shaken.add(rot); const sun = new T.Mesh(gear(SUN, 2 * k.e, 0.0225, 0.011, 0.0024).rotateZ(0.36 / SUN * 2 * Math.PI), metal(0xd0a24a, 0.35, 0.8)); sun.position.z = z + w / 2 - 0.0065; this.shaken.add(sun);
      for (const [b, late] of [[98, 0], [80, 1]] as const) { const [x, y] = k.wall(b), plug = new T.Group(); plug.position.set(x, y, z); plug.rotation.z = -Math.atan2(x, y) + (late ? 0.12 : -0.12); plug.add(this.mesh([[new T.CylinderGeometry(0.006, 0.006, 0.028, 16).translate(0, 0.014, 0), 0xb7babd], [new T.CylinderGeometry(0.009, 0.009, 0.012, 6).translate(0, 0.034, 0), 0x9a9da0], [new T.CylinderGeometry(0.0045, 0.0055, 0.04, 16).translate(0, 0.06, 0), 0xf4f2ee]], 0.35, 0.3)); const f = new T.Mesh(new T.SphereGeometry(0.0055, 12, 8), new T.MeshBasicMaterial({ color: 0xcfe4ff })); f.position.set(0, -0.001, w * 0.42); f.visible = false; plug.add(f); this.sparks.push(f); this.shaken.add(plug); }
      for (let c = 0; c < 3; c++) { const g = new T.BufferGeometry(), m = 2 * (SEG + 1), pos = new T.BufferAttribute(new Float32Array(m * 3), 3), col = new T.BufferAttribute(new Float32Array(m * 4), 4), idx: number[] = []; for (let i = 0; i < SEG; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); pos.setUsage(T.DynamicDrawUsage); col.setUsage(T.DynamicDrawUsage); g.setAttribute("position", pos); g.setAttribute("color", col); g.setIndex(idx);
        const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, side: T.DoubleSide, depthWrite: false, toneMapped: false })); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.position.z = z + w / 2 - 0.002; this.shaken.add(mesh); this.gas.push({ mesh, pos, col, rotor: r, k: k.side(c), chamber: c }); }
      // pipes: out of the side wall, runners up and over, headers down
      const zp = z - w / 2 - WALL / 2, L = p.intake.runnerLength, din = inAt.clone().normalize(), run = walk(V(inAt.x, inAt.y, zp), L, heading([[0, din], [0.3, din], [0.62, V(0.1, 1, 0)], [1, V(1, 0.25, 0)]])); this.pipe(this.pipes, `in${r}`, run, () => p.intake.runnerDiameter / 2, L); this.top.push(run[run.length - 1]);
      const LH = p.cylinders[r].headerLength, dex = exAt.clone().normalize(), out = walk(V(exAt.x, exAt.y, zp), LH, heading([[0, dex], [0.5, dex], [1, V(-0.5, -1, 0)]])); this.pipe(this.pipes, `ex${r}`, out, () => p.headerDiameter / 2, LH, true); this.low.push(out[out.length - 1]); });
    this.block.add(new T.Mesh(this.join(parts), cast));
    // eccentric shaft: the round eccentrics are its cranks
    const front = this.z[0] + w / 2 + 0.05, rear = this.z[n - 1] - w / 2 - WALL - 0.03, sh: [T.BufferGeometry, number][] = [[rodZ(0.0215, rear - 0.03, front), 0xd7dadc]]; k.fire.forEach((_, r) => { const a = k.eccentric(r, 0) * RAD; sh.push([rodZ(0.037, this.z[r] - w / 2 + 0.002, this.z[r] + w / 2 - 0.016, k.e * Math.sin(a), k.e * Math.cos(a), 48), 0xc3c8cb]); });
    const weight = (z: number, a: number, r: number) => { const s = new T.Shape(); s.absarc(0, 0, r, 0.35, Math.PI - 0.35, false); s.absarc(0, 0, 0.026, Math.PI, 0, true); s.closePath(); sh.push([plate(s, z - 0.009, z + 0.009, 0.001).rotateZ(-a * RAD), 0x6b7074]); }; weight(front - 0.004, k.eccentric(0, 0) + 180, 0.062); sh.push(...this.flywheel(rear - 0.024, p.starter.ringGearTeeth)); this.shaft.add(this.mesh(sh, 0.32, 0.8)); this.shaken.add(this.shaft);
    // plenum, throttle, collector
    const ax = this.top.reduce((a, q) => a.add(q), V(0, 0, 0)).divideScalar(n), span = Math.abs(this.top[0].z - this.top[n - 1].z) + p.intake.runnerDiameter * 1.5, rp = Math.max(p.intake.runnerDiameter * 0.7, Math.sqrt(p.intake.plenumVolume / (Math.PI * span))); this.strip.add(this.pipes, new T.CapsuleGeometry(rp, span, 8, 28).rotateX(Math.PI / 2).translate(ax.x + rp * 0.8, ax.y, ax.z), "plenum"); this.throttleAt(V(ax.x + rp * 0.8, ax.y, ax.z + span / 2 + rp + p.intake.throttleDiameter * 0.3), V(0, 0, 1));
    const lo = this.low.reduce((a, q) => a.add(q), V(0, 0, 0)).divideScalar(n), col = p.exhaust.find(e => e.id === p.cylinders[0].collector), span2 = Math.abs(this.low[0].z - this.low[n - 1].z) + p.headerDiameter, rc = Math.max(p.headerDiameter * 0.55, Math.sqrt((col?.type === "volume" ? col.volume : 1e-3) / (Math.PI * span2))); this.strip.add(this.pipes, new T.CapsuleGeometry(rc, span2, 8, 24).rotateX(Math.PI / 2).translate(lo.x, lo.y, lo.z), p.cylinders[0].collector).material = this.hot;
    this.exhaustFrom(V(lo.x, lo.y, lo.z - span2 / 2 - rc * 0.9), V(0, 0, -1), p.cylinders[0].collector); this.chargePipes(this.z[0] + w / 2 + 0.16);
    this.pose({ deg: 0, table: null, running: false, cam: 0, plate: 0, spark: 10, cranking: false, rpm: 0, shafts: [0, 0, 0], gate: 0, boost: 0, metal: 300, flames: [0, 0], vapour: 0, time: 0 }); this.far.removeFromParent(); this.finish([this.shaken]); const near = this.bounds.near.clone(); this.pipes.add(this.far); this.finish([this.root]); this.bounds = { near, far: this.bounds.far };
  }
  private top: T.Vector3[] = []; private low: T.Vector3[] = [];
  private join(parts: T.BufferGeometry[]) { return this.mesh(parts.map(g => [g, 0xffffff] as [T.BufferGeometry, number])).geometry; }
  /** Every spot of the wall belongs to the first port that may be there, so the ports lie beside each other. */
  private portQuads(list: { o: number; c: number; ex: boolean }[]) { const used = new Set<string>(), key = (q: P2[]) => `${q[0][0].toFixed(5)},${q[0][1].toFixed(5)}`, order = list.map((_, i) => i).sort((a, b) => (list[b].o - list[b].c) - (list[a].o - list[a].c)), out: P2[][][] = list.map(() => []); for (const i of order) for (const q of this.kin.port(list[i].o, list[i].c)) if (!used.has(key(q))) { used.add(key(q)); out[i].push(q); } return out; }
  /** Rotor with its tip k = 0 pointing up, its middle at the origin. */
  private rotor(k: RotorKin) {
    const w = k.w, clear = 0.0009, shape = (r: number, teeth: boolean) => { const s = new T.Shape(poly(180, i => { const a = i * 2 * RAD, q = k.flank(i * 2) - clear; return [q * Math.sin(a), q * Math.cos(a)]; })), h = new T.Path(); if (!teeth) h.absarc(0, 0, r, 0, 2 * Math.PI, true); else { const pts: T.Vector2[] = []; for (let i = 0; i < RING; i++) for (const [f, d] of [[0.14, 1], [0.36, -1], [0.64, -1], [0.86, 1]]) { const a = -(i + f) / RING * 2 * Math.PI, q = 3 * k.e + d * 0.0013; pts.push(new T.Vector2(q * Math.sin(a), q * Math.cos(a))); } h.setFromPoints(pts); h.closePath(); } s.holes.push(h); return s; };
    const parts: [T.BufferGeometry, number][] = [[plate(shape(0.0375, false), -w / 2 + 0.0006, w / 2 - 0.013), 0x8c9196], [plate(shape(0, true), w / 2 - 0.013, w / 2 - 0.0006), 0xa4a9ad]];
    for (let i = 0; i < 3; i++) { const a = i * 120 * RAD, tip = k.R - 0.003; parts.push([new T.BoxGeometry(0.0026, 0.0085, w - 0.0004).translate(0, tip - 0.0012, 0).rotateZ(-a), 0xf0c24e], [rodZ(0.0055, w / 2 - 0.0007, w / 2 - 0.0001, tip * Math.sin(a) * 0.925, tip * Math.cos(a) * 0.925, 16), 0xf0c24e]); // apex seals, corner seals
      const am = a + 60 * RAD, rr = k.flank(60) - clear; parts.push([new T.BoxGeometry(0.062, 0.0012, w * 0.5).translate(0, rr - 0.0004, 0).rotateZ(-am), 0x3b3f42]); // the bowl in each flank
      const seal: T.Vector2[] = [], back: T.Vector2[] = []; for (let j = 8; j <= 112; j += 4) { const q = (a / RAD + j) * RAD, r = k.flank(j) - 0.0065; seal.push(new T.Vector2(r * Math.sin(q), r * Math.cos(q))); back.unshift(new T.Vector2((r - 0.0014) * Math.sin(q), (r - 0.0014) * Math.cos(q))); } parts.push([plate(new T.Shape([...seal, ...back]), w / 2 - 0.0008, w / 2 - 0.0001), 0x33373a]); }
    const g = new T.Group(); parts.push([rodZ(0.006, w / 2 - 0.0008, w / 2 + 0.0002, 0, k.R * 0.66, 24), 0xc22a1d]); g.add(this.mesh(parts, 0.4, 0.6)); return g; // the red dot helps the eye to follow the rotor: once around while the shaft turns three times
  }
  pose(o: Pose) {
    const k = this.kin, period = 720 / this.turn, th = wrap(o.deg, period), row = th * this.turn; this.shaft.rotation.z = -wrap(o.deg, 360) * RAD;
    this.rotors.forEach((g, r) => { const e = k.eccentric(r, th), a = e * RAD; g.position.set(k.e * Math.sin(a), k.e * Math.cos(a), this.z[r]); g.rotation.z = -a / 3; });
    const nc = this.gas.length, t = o.table && o.table.nc === nc ? o.table.cyl : null, i0 = Math.floor(row) % 720, f = row - Math.floor(row);
    this.gas.forEach((g, i) => { const at = (n: number, d: number) => (t ? t[(i0 * nc + i) * TAB.fields + n] * (1 - f) + t[((i0 + 1) % 720 * nc + i) * TAB.fields + n] * f : d), p = at(TAB.p, 101325), temp = at(TAB.T, 320), xb = at(TAB.burn, 0), old = at(TAB.burned, 0), e = k.eccentric(g.rotor, th), l = k.local(e, g.k), burning = o.running && l < 270 && xb > 0 && xb < 0.99 || o.running && l > 640 && xb > 0;
      heat(burning ? Math.min(900, temp * 0.6) : temp, this.c1); heat(Math.max(1700, temp), this.c2); const dens = 0.16 + 0.75 * Math.min(1, Math.log10(1 + p / 1e5) / 1.9), cool = 1 - Math.exp(-(dens + (burning ? 0 : 0.28 * old)) * 1.5), burnt = xb <= 0 ? 0 : 4 * xb / (1 + 3 * xb), from = e / 3 + 120 * g.k, ex = k.e * Math.sin(e * RAD), ey = k.e * Math.cos(e * RAD), plug = 90, reach = 62 * burnt;
      for (let j = 0; j <= SEG; j++) { const b = from + 120 * j / SEG, w = k.wall(b, this.w), r = k.flank(120 * j / SEG), a = b * RAD; g.pos.setXYZ(2 * j, w[0], w[1], 0); g.pos.setXYZ(2 * j + 1, ex + r * Math.sin(a), ey + r * Math.cos(a), 0);
        const far = Math.abs(wrap(b - plug + 180, 360) - 180), hot = burning ? Math.min(1, Math.max(0, (reach - far) / 8 + 0.5)) * Math.min(1, burnt * 20) : 0, R = this.c1.r + (this.c2.r - this.c1.r) * hot, G = this.c1.g + (this.c2.g - this.c1.g) * hot, B = this.c1.b + (this.c2.b - this.c1.b) * hot, A = cool + (0.95 - cool) * hot; g.col.setXYZW(2 * j, R, G, B, A); g.col.setXYZW(2 * j + 1, R, G, B, A); }
      g.pos.needsUpdate = g.col.needsUpdate = true; if (g.chamber === 0) for (const s of [0, 1]) this.sparks[2 * g.rotor + s].visible = false; });
    this.gas.forEach(g => { const e = k.eccentric(g.rotor, th), l = k.local(e, g.k) / this.turn, before = l > 540 ? l - 1080 : l; for (const s of [0, 1]) { const q = before + o.spark - 10 * s; if (o.running && q >= 0 && q < 9) this.sparks[2 * g.rotor + s].visible = true; } }); // the trailing plug fires a little later
    this.common(o, row);
  }
}
