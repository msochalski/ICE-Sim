// Routes the intake and exhaust in 3D with the real pipe lengths, and colours them by the pressure in every cell.
import * as T from "three";
import type { Kinematics } from "./kinematics.ts";
import type { CycleTable } from "../sim/core.ts";
import { TAB } from "../sim/core.ts";
import { Tail, glow } from "./heat.ts";
import { blower, cooler, impeller, turbo, type Turning } from "./boost.ts";
const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z), AMB = 101325;
const curve = (p: T.Vector3[]) => new T.CatmullRomCurve3(p, false, "centripetal");
/** Finds the value of q where the path has the wanted length. Longer q must give a longer path. */
function fit(make: (q: number) => T.Vector3[], want: number, max: number) { let lo = 0, hi = max; if (curve(make(0)).getLength() >= want) return curve(make(0)); for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (curve(make(m)).getLength() < want) lo = m; else hi = m; } return curve(make(lo)); }

export interface Slot { first: number; count: number }
export class Pipes {
  readonly group = new T.Group(); readonly intake = new T.Group(); readonly exhaust = new T.Group(); readonly far = new T.Group();
  readonly throttle = new T.Group(); readonly plateDisc: T.Mesh; /** wheels and rotors of turbos and superchargers */ readonly turning: Turning[] = []; readonly flaps: { group: T.Group; stage: number }[] = [];
  /** drawn length against wanted length of every pipe, for the tests */ readonly lengths: { id: string; drawn: number; wanted: number }[] = [];
  private tex: T.DataTexture; private data: Uint8Array; private slots = new Map<string, Slot>(); private width = 0; private mat: T.MeshStandardMaterial; /** the part inside the head half that is cut away: see-through */ private portMat: T.MeshStandardMaterial; private k: Kinematics; private cells: number[] = []; private vols: string[] = [];
  constructor(k: Kinematics, side: (bank: number) => number, cut: (bank: number) => number) {
    this.k = k; const p = k.p, { B, deck, wall, webR, roofH, headH } = k.dims, n = p.cylinders.length;
    // one strip of texture for everything: a pixel per 3 cm of pipe, one for each volume
    const pipes = p.exhaust.filter(e => e.type === "pipe"), vols = p.exhaust.flatMap(e => (e.type === "volume" || e.type === "catalyst" ? [e] : [])); const px = (len: number) => Math.max(4, Math.ceil(len / 0.03)); for (const c of p.cylinders) this.cells.push(px(p.intake.runnerLength), px(c.headerLength)); for (const e of pipes) this.cells.push(px(e.length));
    const slot = (id: string, count: number) => { this.slots.set(id, { first: this.width + 1, count }); this.width += count + 2; };
    for (let i = 0; i < n; i++) { slot(`in${i}`, this.cells[2 * i]); slot(`ex${i}`, this.cells[2 * i + 1]); } pipes.forEach((e, i) => slot(e.id, this.cells[2 * n + i])); this.vols = ["plenum", ...vols.map(v => v.id)]; for (const v of this.vols) slot(v, 1); slot("charge", 1);
    this.data = new Uint8Array(4 * this.width).fill(200); this.tex = new T.DataTexture(this.data, this.width, 1, T.RGBAFormat); this.tex.colorSpace = T.SRGBColorSpace; this.tex.magFilter = this.tex.minFilter = T.LinearFilter; this.tex.needsUpdate = true;
    this.mat = new T.MeshStandardMaterial({ map: this.tex, metalness: 0.35, roughness: 0.42, side: T.DoubleSide }); this.portMat = this.mat.clone(); this.portMat.transparent = true; this.portMat.opacity = 0.3; this.portMat.depthWrite = false; this.group.add(this.intake, this.exhaust, this.far);
    const add = (to: T.Group, g: T.BufferGeometry, id: string, along = false) => { if (g.index) g = g.toNonIndexed(); const s = this.slots.get(id)!, uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, (s.first + (along ? 0.5 + uv.getX(i) * (s.count - 1) : 0.5)) / this.width, 0.5); const m = new T.Mesh(g, this.mat); to.add(m); return m; };
    const open = (i: number, ex: boolean) => side(k.cyl[i].bank) * (ex ? -1 : 1) === cut(k.cyl[i].bank), portLen = wall * 0.95; // is this port in the half that is removed?
    const tube = (to: T.Group, id: string, c: T.Curve<T.Vector3>, d: number, wanted: number, port = 0) => { const L = c.getLength(); this.lengths.push({ id, drawn: L, wanted });
      if (port) { const f = portLen / L, part = (a: number, b: number) => { const q = new T.CatmullRomCurve3(Array.from({ length: 41 }, (_, j) => c.getPointAt(Math.min(1, a + (b - a) * j / 40)))), g = new T.TubeGeometry(q, Math.max(8, Math.round(L * (b - a) / 0.01)), d / 2 + 0.0015, 14).toNonIndexed(), uv = g.getAttribute("uv"); for (let j = 0; j < uv.count; j++) uv.setX(j, a + uv.getX(j) * (b - a)); return g; };
        if (port > 0) { add(to, part(0, f), id, true).material = this.portMat; add(to, part(f, 1), id, true); } else { add(to, part(1 - f, 1), id, true).material = this.portMat; add(to, part(0, 1 - f), id, true); } return; }
      add(to, new T.TubeGeometry(c, Math.max(8, Math.min(160, Math.round(L / 0.012))), d / 2 + 0.0015, 14), id, true); };
    const world = (i: number, x: number, y: number, z: number) => { const c = k.cyl[i]; return V(c.p[0] * x + c.u[0] * y, c.p[1] * x + c.u[1] * y, c.z + z); };
    const zs = k.cyl.map(c => c.z), zMid = (Math.min(...zs) + Math.max(...zs)) / 2, zMin = Math.min(...zs), two = k.banks.length > 1;
    // ---- intake
    const L = p.intake.runnerLength, Dr = p.intake.runnerDiameter, span = Math.max(...zs) - zMin + Dr * 1.6, rPl = Math.min(0.59 * B, Math.max(Dr * 0.62, Math.min(Math.sqrt(p.intake.plenumVolume / (Math.PI * span)), Math.cbrt(p.intake.plenumVolume / (Math.PI * 3))))), top = deck + headH;
    const port = (i: number, ex: boolean): [T.Vector3, T.Vector3, T.Vector3] => { const s = side(k.cyl[i].bank) * (ex ? -1 : 1), v = k.valves.filter(q => q.exhaust === ex), q = Math.abs(v[0].p), z = v.reduce((a, w) => a + w.z, 0) / v.length, t = Math.abs(v[0].tilt) * Math.PI / 180;
      return [world(i, s * (q + 0.004 * Math.sin(t)), deck + roofH * 0.5 + 0.012, z), world(i, s * (q + (ex ? 0.13 : 0.09) * B), deck + roofH * 0.5 + (ex ? 0.18 : 0.24) * B, z), world(i, s * (wall + 0.03 * B), deck + (ex ? 0.24 : 0.52) * B, z)]; };
    const lead = (s: number) => Math.max(...k.cyl.filter(c => Math.sign(c.u[0]) === s).map(c => c.z)), crossSide = two && lead(-1) > lead(1) ? -1 : 1;
    let centre: T.Vector3; const tall = k.throws.length && two && !k.flat ? Math.max(...k.cyl.map(c => c.u[1])) : 1;
    if (two) centre = k.flat ? V(0, 1.4 * B, zMid) : V(0, (deck + 0.55 * B) * tall + rPl, zMid);
    else { // one bank: the plenum moves out along a rising line until the runners have their length
      const s = side(0), a = port(0, false); let lo = 0, hi = 3 * L; const make = (q: number) => { const c = V(s * (wall + 0.03 * B) + s * q * 0.7, deck + 0.52 * B + q * 0.85, k.cyl[0].z); return [...a, V(a[2].x + (c.x - a[2].x) * 0.62, a[2].y + (c.y - a[2].y) * 0.3, c.z + a[2].z - k.cyl[0].z), V(c.x, c.y - rPl * 0.9, c.z)]; };
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (curve(make(m)).getLength() < L) lo = m; else hi = m; } centre = V(s * (wall + 0.03 * B) + s * lo * 0.7, deck + 0.52 * B + lo * 0.85, zMid); }
    let wide = 1; if (two && !k.flat) { const a = port(0, false), sx = Math.sign(a[2].x), len = (y: number) => curve([...a, V(a[2].x * 0.8 + sx * rPl * wide * 0.16, Math.max(a[2].y, y + rPl * 0.3) * 0.55 + a[2].y * 0.45, a[2].z), V(sx * rPl * wide * 0.8, y + rPl * 0.3, a[2].z)]).getLength(); for (let i = 0; i < 24 && len(centre.y) > L * 0.97; i++) centre.y -= 0.02 * B; while (wide < 2.4 && len(centre.y) > L * 0.97) wide += 0.05; } // short runners: the plenum sits deeper between the banks and is wider
    const pitch = Math.min(...k.cyl.flatMap(c => k.cyl.filter(d => d.bankIndex === c.bankIndex && d !== c).map(d => Math.abs(d.z - c.z))), 1), cross = (i: number) => k.cyl[i].z * 0.5 + 0.5 * k.cyl.reduce((b, d) => (d.bankIndex !== k.cyl[i].bankIndex && Math.abs(d.z - k.cyl[i].z) < Math.abs(b - k.cyl[i].z) ? d.z : b), 1e3) + (k.cyl[i].u[0] > 0 ? 1 : -1) * pitch / 4 * crossSide;
    for (let i = 0; i < n; i++) { const a = port(i, false), z = a[2].z; let c: T.Curve<T.Vector3>;
      if (!two) c = curve([...a, V(a[2].x + (centre.x - a[2].x) * 0.62, a[2].y + (centre.y - a[2].y) * 0.3, z), V(centre.x, centre.y - rPl * 0.9, k.cyl[i].z)]);
      else { const sx = Math.sign(a[2].x) || Math.sign(k.cyl[i].u[0]) || 1, end = V(sx * rPl * wide * 0.8, centre.y + rPl * 0.3, k.cyl[i].z); // over the valley, with an arch as high as the length needs
        const y0 = Math.max(a[2].y, end.y) * 0.55 + a[2].y * 0.45, near = (q: number) => [...a, V(a[2].x + (end.x - a[2].x) * 0.2 + sx * q * 0.3, y0 + q * 0.92, z), V(a[2].x + (end.x - a[2].x) * 0.75 + sx * q * 0.12, y0 + q, z * 0.5 + end.z * 0.5), end];
        // long runners cross over the plenum and enter on its far side, the two banks interleaved
        const zc = cross(i), over = (q: number) => { const r = rPl + Dr * 0.62 + 0.004 + q; return [...a, V(sx * r * 0.98, Math.max(centre.y, a[2].y + 0.2 * r), z * 0.4 + zc * 0.6), V(sx * r * 0.62, centre.y + r * 0.8, zc), V(-sx * r * 0.3, centre.y + r * 0.96, zc), V(-sx * r * 0.88, centre.y + r * 0.48, zc), V(-sx * rPl * 0.85, centre.y - rPl * 0.1, zc)]; };
        c = !k.flat && pitch / 2 > Dr * 1.02 && curve(over(0)).getLength() < L ? fit(over, L, 0.5) : fit(near, L, 0.5); }
      const pts = c.getSpacedPoints(40).reverse(); tube(this.intake, `in${i}`, new T.CatmullRomCurve3(pts), Dr, L, open(i, false) ? -1 : 0); }
    const plen = Math.max(span, p.intake.plenumVolume / (Math.PI * rPl * rPl)); add(this.intake, new T.CapsuleGeometry(rPl, plen, 8, 28).rotateX(Math.PI / 2).scale(wide, 1, 1).translate(centre.x, centre.y, zMid), "plenum");
    const Dt = p.intake.throttleDiameter, zt = zMid + plen / 2 + rPl * 0.8; const bore = new T.Mesh(new T.CylinderGeometry(Dt / 2 + 0.003, Dt / 2 + 0.003, Dt * 0.9, 32, 1, true).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: 0xaeb2b4, metalness: 0.8, roughness: 0.4, side: T.DoubleSide }));
    this.plateDisc = new T.Mesh(new T.CylinderGeometry(Dt / 2, Dt / 2, 0.002, 32).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: 0xd8a03c, metalness: 0.8, roughness: 0.35 })); const spindle = new T.Mesh(new T.CylinderGeometry(0.004, 0.004, Dt * 1.35, 10).rotateZ(Math.PI / 2), this.plateDisc.material); this.plateDisc.add(spindle);
    this.throttle.add(bore, this.plateDisc); this.throttle.position.set(centre.x, centre.y, zt + Dt * 0.35); this.intake.add(this.throttle);
    // ---- exhaust: headers to a collector per bank, either behind the engine or, when they are short, a log along the head
    const at = new Map<string, T.Vector3>(), Dh = p.headerDiameter;
    for (const id of new Set(p.cylinders.map(c => c.collector))) { const mine = k.cyl.filter(c => p.cylinders[c.index].collector === id), s = -side(mine[0].bank), LH = Math.min(...mine.map(c => p.cylinders[c.index].headerLength)), ports = mine.map(c => port(c.index, true)), vol = vols.find(v => v.id === id)!.volume;
      const avg = ports.reduce((a, q) => a.add(q[2]), V(0, 0, 0)).divideScalar(ports.length), dir = two && !k.flat ? V(Math.sign(mine[0].p[0] * s), 0.3, 0).normalize() : V(mine[0].p[0] * s, mine[0].p[1] * s, 0), down = k.flat ? V(0, -1, 0) : V(0, two ? 0.3 : -0.45, 0), hang = k.flat ? -webR - 0.35 * B : avg.y - (two ? 0.1 : 0.5) * B;
      const home = V(k.flat ? avg.x * 0.75 : avg.x + dir.x * 0.75 * B, hang, zMin - 0.95 * B), route = (i: number) => (q: number) => { const a = ports[i], out = a[2].clone().addScaledVector(dir, 0.55 * B + q * 0.55).add(V(0, -q * 0.35, 0)); return [...a, out, V(out.x * 0.6 + home.x * 0.4, out.y * 0.55 + home.y * 0.45 - q * 0.3, a[2].z * 0.4 + home.z * 0.6), V(home.x + (i - (ports.length - 1) / 2) * Dh * 0.25, home.y, home.z + 0.06)]; };
      if (mine.some(c => c.bankIndex !== mine[0].bankIndex)) { // both banks into one collector under the engine
        const h = V(0, -webR - 0.45 * B, zMin - 0.9 * B), go = (i: number) => (q: number) => { const a = ports[i], sx = Math.sign(a[2].x), o = a[2].clone().add(V(0.12 * B * sx, -0.5 * B, 0)); return [...a, o, V(o.x * (0.7 + q), Math.min(h.y, o.y - 0.4 * B) - q * 0.4, a[2].z * 0.75 + h.z * 0.25 + q * 0.3), V(h.x + sx * Dh * 0.6, h.y, h.z + 0.08)]; };
        mine.forEach((c, i) => tube(this.exhaust, `ex${c.index}`, fit(go(i), p.cylinders[c.index].headerLength, 1), Dh, p.cylinders[c.index].headerLength, open(c.index, true) ? 1 : 0)); at.set(id, h); add(this.exhaust, new T.CylinderGeometry(Dh, Dh * 0.7, 0.13, 28).rotateX(Math.PI / 2).translate(h.x, h.y, h.z), id); continue; }
      const reach = Math.max(...mine.map((_, i) => curve(route(i)(0)).getLength()));
      if (reach <= LH) { mine.forEach((c, i) => tube(this.exhaust, `ex${c.index}`, fit(route(i), p.cylinders[c.index].headerLength, 1.2), Dh, p.cylinders[c.index].headerLength, open(c.index, true) ? 1 : 0)); at.set(id, home); const r = Dh * 0.95; add(this.exhaust, new T.CylinderGeometry(r, p.headerDiameter * 0.7, vol / (Math.PI * r * r) * 0.7, 28).rotateX(Math.PI / 2).translate(home.x, home.y, home.z), id); }
      else { const zz = mine.map(c => c.z), len = Math.max(...zz) - Math.min(...zz) + Dh, r = Math.max(Dh * 0.55, Math.sqrt(vol / (Math.PI * len))), axis = avg.clone().addScaledVector(dir, two && !k.flat ? Math.max(0.5 * B, LH - wall * 1.1) : 0.62 * B).add(down.clone().multiplyScalar(0.25 * B)); // log manifold
        mine.forEach((c, i) => { const a = ports[i], L0 = p.cylinders[c.index].headerLength, end = V(axis.x - dir.x * r * 0.7, axis.y + r * 0.5, a[2].z); tube(this.exhaust, `ex${c.index}`, fit(q => [...a, a[2].clone().addScaledVector(dir, 0.25 * B + q * 0.25).add(V(0, q, 0)), end], L0, 0.4), Dh, L0, open(c.index, true) ? 1 : 0); });
        const zEnd = Math.min(...zz) - 0.5 * B, zc = (Math.max(...zz) + zEnd) / 2; add(this.exhaust, new T.CapsuleGeometry(r, Math.max(...zz) - zEnd, 8, 24).rotateX(Math.PI / 2).translate(axis.x, axis.y, zc), id); at.set(id, V(axis.x, axis.y, zEnd - r)); } }
    // from the collectors backwards, node by node
    const links = p.exhaust.filter(e => e.type === "pipe" || e.type === "turbine"), floor = -webR - 0.35 * B;
    for (let round = 0; round < 20; round++) for (const e of links) { const from = at.get(e.from); if (!from || at.has(e.id) || links.some(q => q.to === e.from && !at.has(q.id))) continue; const to = at.get(e.to);
      if (e.type === "turbine") { const stages = p.induction.stages ?? [], si = Math.max(0, stages.findIndex(q => q.id === e.stage)), st = stages[si] ?? { id: "", type: "turbo", from: "air", to: "charge", inertia: 1e-5, efficiency: 0.7, wheelRadius: 0.3 * B }; // two turbos on one manifold stand side by side
        const shared = to ? 1 : 0, r = st.wheelRadius!, at0 = from.clone().add(V(0, 0, -r * 1.5 - shared * r * 4.2)), sd = Math.abs(from.x) < 0.02 ? 1 : Math.sign(from.x), t = turbo(at0, st, si, sd); this.exhaust.add(t.fixed, t.turning.group); this.turning.push(t.turning); this.flaps.push({ group: t.flap, stage: si }); this.outlets.push(t.outlet); this.hot.push(t.hot); at.set(e.id, at0);
        if (shared) add(this.exhaust, new T.TubeGeometry(curve([from.clone().add(V(-sd * r * 0.6, 0, 0)), from.clone().add(V(-sd * r * 2.6, -r * 0.8, -r * 2.2)), at0.clone().add(V(-sd * r * 1.4, -r * 0.3, r * 1.2))]), 24, r * 0.55, 14), e.from);
        const cat = to ?? from.clone().add(V(0, -0.02, -0.4 - r * 3)); at.set(e.to, cat); if (this.slots.has(e.to)) add(this.exhaust, new T.TubeGeometry(curve([at0.clone().add(V(-sd * r * 1.7, 0, -r * 0.2)), at0.clone().add(V(-sd * r * 2.8, -0.005, -r * 1.8)), cat]), 24, 0.03, 14), e.to); continue; }
      const y = Math.min(from.y, floor), run = Math.max(0.05, e.length - Math.abs(from.y - y) * 0.75), peers = links.filter(q => q.to === e.to && q.type === "pipe"), out = p.exhaust.find(q => q.id === e.to), x0 = peers.length > 1 ? 0 : from.x; const end = to ?? V(out?.type === "outlet" ? from.x : x0, y, from.z - run);
      const start = from.clone(), make = () => Math.abs(from.y - y) < 0.01 && Math.abs(from.x - end.x) < 0.01 ? new T.LineCurve3(start, end) : curve([start, start.clone().add(V(0, 0, -0.09)), V(end.x, y, start.z - 0.12 - Math.abs(from.y - y) * 0.9), V(end.x, y, start.z - 0.22 - Math.abs(from.y - y) * 0.9), end].filter((q, i, a) => i === 0 || i === a.length - 1 || q.z > end.z + 0.02)); let c: T.Curve<T.Vector3> = make(); if (!to) for (let i = 0; i < 4; i++) { end.z -= e.length - c.getLength(); c = make(); } at.set(e.id, end); if (!to) at.set(e.to, end); tube(this.far, e.id, c, e.diameter, e.length); }
    for (const v of vols) { const q = at.get(v.id); if (!q || p.cylinders.some(c => c.collector === v.id)) continue; const r = Math.cbrt(v.volume / (Math.PI * 4)), len = v.volume / (Math.PI * r * r); const g = new T.CapsuleGeometry(r, Math.max(0.02, len - r), 6, 28).rotateX(Math.PI / 2); add(this.far, g.translate(q.x, q.y, q.z), v.id); }
    // headers, collectors and turbines get their own material, because they glow
    const hot = this.mat.clone(); this.hot.push(hot); this.exhaust.traverse(o => { if (o instanceof T.Mesh && o.material === this.mat) o.material = hot; });
    for (const o of p.exhaust) if (o.type === "outlet") { const q = at.get(o.id), last = pipes.find(e => e.to === o.id); if (q) { const t = new Tail(q, (last?.diameter ?? 0.05) / 2); this.tails.push(t); this.far.add(t.group); } }
    this.charge(add, V(centre.x, centre.y, zMid), rPl, Dr, plen);
  }
  private outlets: T.Vector3[] = []; private hot: T.MeshStandardMaterial[] = []; readonly tails: Tail[] = []; private glowColor = new T.Color();
  /** metal in K, flames 0..1 in the order of the outlets, vapour 0..1, t in s */
  heat(metal: number, flames: number[], vapour: number, t: number) { const g = glow(metal, this.glowColor); for (const m of this.hot) { m.userData.cold ??= m.color.clone(); m.color.copy(m.userData.cold as T.Color).multiplyScalar(1 - 0.85 * Math.min(1, 1.8 * g)); m.emissive.copy(this.glowColor); m.emissiveIntensity = 0.1 * Math.min(1, 9 * g) + 1.5 * g; } this.tails.forEach((q, i) => q.set(flames[i] ?? 0, vapour, t)); }
  /** Compressors outside the exhaust, the cooler and the pipes that carry the compressed air to the throttle. */
  private charge(add: (to: T.Group, g: T.BufferGeometry, id: string) => T.Mesh, plenum: T.Vector3, rPl: number, Dr: number, plen: number) {
    const p = this.k.p, stages = p.induction.stages ?? [], B = this.k.dims.B, thr = this.throttle.position, Dt = p.intake.throttleDiameter, tube = (pts: T.Vector3[], d: number) => add(this.intake, new T.TubeGeometry(curve(pts), 48, d / 2, 16), "charge"); let mouth = thr.clone().add(V(0, 0, Dt * 0.45)); const outlets = this.outlets;
    stages.forEach((s, i) => { if (s.type === "turbo") return;
      if (s.type === "centrifugal") { const w = impeller(V(thr.x - s.wheelRadius! * 0.4, thr.y - s.wheelRadius! * 3, thr.z + Dt * 0.75 + s.wheelRadius!), s, i); this.intake.add(w.fixed, w.turning.group); this.turning.push(w.turning); const q = w.fixed.position, r = s.wheelRadius!; tube([V(q.x + r * 1.42, q.y - r * 0.2, q.z), V(q.x + r * 1.42, q.y + r * 1.2, q.z), V(thr.x + r * 0.7, thr.y, q.z - r * 0.1), V(thr.x, thr.y, thr.z + Dt * 0.62), mouth], r * 0.86); return; }
      const R = Math.cbrt(s.displacement! / (Math.PI * 3.4)), over = p.induction.throttle?.to !== "plenum"; // the throttle sits in front of a big charger, which then stands on the plenum
      const at = over ? V(plenum.x, plenum.y + rPl + Math.max(Dr * 1.25, 0.02) + R * 1.15, plenum.z) : V(thr.x + Math.sign(thr.x || 1) * R * 2.2, thr.y - rPl - R * 2.2, plenum.z + plen * 0.2), b = blower(at, s, i); this.intake.add(b.fixed); for (const t of b.turning) { this.intake.add(t.group); this.turning.push(t); }
      if (over) { add(this.intake, new T.BoxGeometry(R * 1.6, at.y - plenum.y - R * 0.9, b.L * 0.8).translate(at.x, (at.y - R * 0.9 + plenum.y) / 2, at.z), "plenum"); thr.set(at.x, at.y, at.z + b.L * 0.52 + R * 0.4 + Dt * 0.45); mouth = thr.clone(); }
      else outlets.push(at.clone().add(V(0, -R, -b.L * 0.3))); });
    if (!outlets.length || !stages.some(s => s.type === "turbo")) return;
    const low = Math.min(...outlets.map(o => o.y)), side = Math.sign(outlets[0].x) || 1, front = Math.max(mouth.z + 0.1, this.k.length / 2 + 1.5 * B), c = cooler(V(0, Math.min(low, mouth.y) * 0.5 + mouth.y * 0.1, front + 0.06), Math.max(0.36, 4.2 * B), 0.16), d = Math.max(0.036, Dt * 0.72); this.intake.add(c.fixed);
    const into = side > 0 ? c.right : c.left, out = side > 0 ? c.left : c.right; outlets.forEach((o, i) => { const s = Math.sign(o.x) || side, x = s * Math.max(Math.abs(o.x), Math.abs(into.x)); if (stages[i]?.type !== "turbo") return; tube([o, V(x * 0.5 + o.x * 0.5, o.y - 0.02, o.z + 0.09), V(x, (o.y + into.y) / 2 - 0.01 * i, (o.z + into.z) / 2), V((s === side ? into : out).x, into.y, into.z - 0.05), (s === side ? into : out).clone()], d * (outlets.length > 1 ? 0.75 : 1)); });
    tube([out, V(out.x, out.y + 0.02, out.z - 0.06), V(out.x * 0.55 + mouth.x * 0.45, (out.y + mouth.y) / 2, (out.z + mouth.z) / 2 - 0.01), V(mouth.x, mouth.y, mouth.z + 0.05), mouth], d);
  }
  /** Blue below the pressure outside, grey at it, red above it. Full colour at 0.7 bar difference. */
  private put(i: number, pa: number) { const x = Math.max(-1, Math.min(1, (pa - AMB) / 7e4)), t = Math.sqrt(Math.abs(x)) * 0.35 + Math.abs(x) * 0.65, d = this.data, A = x < 0 ? [38, 104, 214] : [214, 38, 26]; d[4 * i] = 188 + (A[0] - 188) * t; d[4 * i + 1] = 188 + (A[1] - 188) * t; d[4 * i + 2] = 186 + (A[2] - 186) * t; d[4 * i + 3] = 255; }
  update(tab: CycleTable, deg: number, boost = 0) {
    const f = (((deg % 720) + 720) % 720) / TAB.pipeDeg, r = Math.floor(f) % TAB.pipeRows, s = (r + 1) % TAB.pipeRows, q = f - Math.floor(f); if (tab.start.length !== this.cells.length) return;
    let w = 0; const strip = (count: number, get: (c: number) => number) => { for (let c = -1; c <= count; c++) this.put(w++, get(Math.max(0, Math.min(count - 1, c)))); }, mix = (a: number) => tab.pipe[r * tab.cells + a] * (1 - q) + tab.pipe[s * tab.cells + a] * q;
    for (let i = 0; i < this.cells.length; i++) { const m = tab.count[i], a = tab.start[i], e = this.cells[i]; strip(e, c => { const x = Math.max(0, Math.min(m - 1, (c + 0.5) / e * m - 0.5)), j = Math.min(m - 2, Math.floor(x)); return m < 2 ? mix(a) : mix(a + j) * (1 - x + j) + mix(a + j + 1) * (x - j); }); } for (let v = 0; v < this.vols.length; v++) strip(1, () => tab.vol[r * tab.nv + v] * (1 - q) + tab.vol[s * tab.nv + v] * q); strip(1, () => AMB + boost * 1e5);
    this.tex.needsUpdate = true;
  }
  neutral() { for (let i = 0; i < this.width; i++) this.put(i, AMB); this.tex.needsUpdate = true; }
  dispose() { this.tex.dispose(); }
}
