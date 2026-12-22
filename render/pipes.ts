// Routes the intake and exhaust in 3D with the real pipe lengths, and colours them by the pressure in every cell.
import * as T from "three";
import type { Kinematics } from "./kinematics.ts";
import type { CycleTable } from "../sim/core.ts";
import { TAB } from "../sim/core.ts";
const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z), AMB = 101325;
const curve = (p: T.Vector3[]) => new T.CatmullRomCurve3(p, false, "centripetal");
/** Finds the value of q where the path has the wanted length. Longer q must give a longer path. */
function fit(make: (q: number) => T.Vector3[], want: number, max: number) { let lo = 0, hi = max; if (curve(make(0)).getLength() >= want) return curve(make(0)); for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (curve(make(m)).getLength() < want) lo = m; else hi = m; } return curve(make(lo)); }

export interface Slot { first: number; count: number }
export class Pipes {
  readonly group = new T.Group(); readonly intake = new T.Group(); readonly exhaust = new T.Group(); readonly far = new T.Group();
  readonly throttle = new T.Group(); readonly plateDisc: T.Mesh; readonly turbine = new T.Group(); readonly hasTurbo: boolean;
  /** drawn length against wanted length of every pipe, for the tests */ readonly lengths: { id: string; drawn: number; wanted: number }[] = [];
  private tex: T.DataTexture; private data: Uint8Array; private slots = new Map<string, Slot>(); private width = 0; private mat: T.MeshStandardMaterial; /** the part inside the head half that is cut away: see-through */ private portMat: T.MeshStandardMaterial; private k: Kinematics; private cells: number[] = []; private vols: string[] = [];
  constructor(k: Kinematics, side: (bank: number) => number, cut: (bank: number) => number) {
    this.k = k; const p = k.p, { B, deck, wall, webR, roofH, headH } = k.dims, n = p.cylinders.length;
    // one strip of texture for everything: a pixel per 3 cm of pipe, one for each volume
    const pipes = p.exhaust.filter(e => e.type === "pipe"), vols = p.exhaust.flatMap(e => (e.type === "volume" || e.type === "catalyst" ? [e] : [])); const px = (len: number) => Math.max(4, Math.ceil(len / 0.03)); for (const c of p.cylinders) this.cells.push(px(p.intake.runnerLength), px(c.headerLength)); for (const e of pipes) this.cells.push(px(e.length));
    const slot = (id: string, count: number) => { this.slots.set(id, { first: this.width + 1, count }); this.width += count + 2; };
    for (let i = 0; i < n; i++) { slot(`in${i}`, this.cells[2 * i]); slot(`ex${i}`, this.cells[2 * i + 1]); } pipes.forEach((e, i) => slot(e.id, this.cells[2 * n + i])); this.vols = ["plenum", ...vols.map(v => v.id)]; for (const v of this.vols) slot(v, 1);
    this.data = new Uint8Array(4 * this.width).fill(200); this.tex = new T.DataTexture(this.data, this.width, 1, T.RGBAFormat); this.tex.colorSpace = T.SRGBColorSpace; this.tex.magFilter = this.tex.minFilter = T.LinearFilter; this.tex.needsUpdate = true;
    this.mat = new T.MeshStandardMaterial({ map: this.tex, metalness: 0.35, roughness: 0.42, side: T.DoubleSide }); this.portMat = this.mat.clone(); this.portMat.transparent = true; this.portMat.opacity = 0.3; this.portMat.depthWrite = false; this.group.add(this.intake, this.exhaust, this.far);
    const add = (to: T.Group, g: T.BufferGeometry, id: string, along = false) => { if (g.index) g = g.toNonIndexed(); const s = this.slots.get(id)!, uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, (s.first + (along ? 0.5 + uv.getX(i) * (s.count - 1) : 0.5)) / this.width, 0.5); const m = new T.Mesh(g, this.mat); to.add(m); return m; };
    const open = (i: number, ex: boolean) => side(k.cyl[i].bank) * (ex ? -1 : 1) === cut(k.cyl[i].bank), portLen = wall * 0.95; // is this port in the half that is removed?
    const tube = (to: T.Group, id: string, c: T.Curve<T.Vector3>, d: number, wanted: number, port = 0) => { const L = c.getLength(); this.lengths.push({ id, drawn: L, wanted });
      if (port) { const f = portLen / L, part = (a: number, b: number) => { const q = new T.CatmullRomCurve3(Array.from({ length: 41 }, (_, j) => c.getPointAt(a + (b - a) * j / 40))), g = new T.TubeGeometry(q, Math.max(8, Math.round(L * (b - a) / 0.01)), d / 2 + 0.0015, 14).toNonIndexed(), uv = g.getAttribute("uv"); for (let j = 0; j < uv.count; j++) uv.setX(j, a + uv.getX(j) * (b - a)); return g; };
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
    const pitch = Math.min(...k.cyl.flatMap(c => k.cyl.filter(d => d.bankIndex === c.bankIndex && d !== c).map(d => Math.abs(d.z - c.z))), 1), cross = (i: number) => k.cyl[i].z * 0.5 + 0.5 * k.cyl.reduce((b, d) => (d.bankIndex !== k.cyl[i].bankIndex && Math.abs(d.z - k.cyl[i].z) < Math.abs(b - k.cyl[i].z) ? d.z : b), 1e3) + (k.cyl[i].u[0] > 0 ? 1 : -1) * pitch / 4 * crossSide;
    for (let i = 0; i < n; i++) { const a = port(i, false), z = a[2].z; let c: T.Curve<T.Vector3>;
      if (!two) c = curve([...a, V(a[2].x + (centre.x - a[2].x) * 0.62, a[2].y + (centre.y - a[2].y) * 0.3, z), V(centre.x, centre.y - rPl * 0.9, k.cyl[i].z)]);
      else { const sx = Math.sign(a[2].x) || Math.sign(k.cyl[i].u[0]) || 1, end = V(sx * rPl * 0.8, centre.y + rPl * 0.3, k.cyl[i].z); // over the valley, with an arch as high as the length needs
        const y0 = Math.max(a[2].y, end.y) * 0.55 + a[2].y * 0.45, near = (q: number) => [...a, V(a[2].x + (end.x - a[2].x) * 0.2 + sx * q * 0.3, y0 + q * 0.92, z), V(a[2].x + (end.x - a[2].x) * 0.75 + sx * q * 0.12, y0 + q, z * 0.5 + end.z * 0.5), end];
        // long runners cross over the plenum and enter on its far side, the two banks interleaved
        const zc = cross(i), over = (q: number) => { const r = rPl + Dr * 0.62 + 0.004 + q; return [...a, V(sx * r * 0.98, Math.max(centre.y, a[2].y + 0.2 * r), z * 0.4 + zc * 0.6), V(sx * r * 0.62, centre.y + r * 0.8, zc), V(-sx * r * 0.3, centre.y + r * 0.96, zc), V(-sx * r * 0.88, centre.y + r * 0.48, zc), V(-sx * rPl * 0.85, centre.y - rPl * 0.1, zc)]; };
        c = !k.flat && pitch / 2 > Dr * 1.02 && curve(over(0)).getLength() < L ? fit(over, L, 0.5) : fit(near, L, 0.5); }
      const pts = c.getSpacedPoints(40).reverse(); tube(this.intake, `in${i}`, new T.CatmullRomCurve3(pts), Dr, L, open(i, false) ? -1 : 0); }
    const plen = Math.max(span, p.intake.plenumVolume / (Math.PI * rPl * rPl)); add(this.intake, new T.CapsuleGeometry(rPl, plen, 8, 28).rotateX(Math.PI / 2).translate(centre.x, centre.y, zMid), "plenum");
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
    const links = p.exhaust.filter(e => e.type === "pipe" || e.type === "turbine"), floor = -webR - 0.35 * B; let turbo = false;
    for (let round = 0; round < 20; round++) for (const e of links) { const from = at.get(e.from); if (!from || at.has(e.id) || links.some(q => q.to === e.from && !at.has(q.id))) continue; const to = at.get(e.to);
      if (e.type === "turbine") { this.turbo(from); turbo = true; at.set(e.id, from); if (!to) { const cat = from.clone().add(V(0, -0.02, -0.4)); at.set(e.to, cat); if (this.slots.has(e.to)) add(this.exhaust, new T.TubeGeometry(curve([from.clone().add(V(-0.3 * B, 0, -0.36 * B)), from.clone().add(V(-0.55 * B, -0.005, -0.6 * B)), cat]), 24, 0.03, 14), e.to); } continue; }
      const y = Math.min(from.y, floor), run = Math.max(0.05, e.length - Math.abs(from.y - y) * 0.75), peers = links.filter(q => q.to === e.to && q.type === "pipe"), out = p.exhaust.find(q => q.id === e.to), x0 = peers.length > 1 ? 0 : from.x; const end = to ?? V(out?.type === "outlet" ? from.x : x0, y, from.z - run);
      const start = from.clone(), make = () => Math.abs(from.y - y) < 0.01 && Math.abs(from.x - end.x) < 0.01 ? new T.LineCurve3(start, end) : curve([start, start.clone().add(V(0, 0, -0.09)), V(end.x, y, start.z - 0.12 - Math.abs(from.y - y) * 0.9), V(end.x, y, start.z - 0.22 - Math.abs(from.y - y) * 0.9), end].filter((q, i, a) => i === 0 || i === a.length - 1 || q.z > end.z + 0.02)); let c: T.Curve<T.Vector3> = make(); if (!to) for (let i = 0; i < 4; i++) { end.z -= e.length - c.getLength(); c = make(); } at.set(e.id, end); if (!to) at.set(e.to, end); tube(this.far, e.id, c, e.diameter, e.length); }
    for (const v of vols) { const q = at.get(v.id); if (!q || p.cylinders.some(c => c.collector === v.id)) continue; const r = Math.cbrt(v.volume / (Math.PI * 4)), len = v.volume / (Math.PI * r * r); const g = new T.CapsuleGeometry(r, Math.max(0.02, len - r), 6, 28).rotateX(Math.PI / 2); add(this.far, g.translate(q.x, q.y, q.z), v.id); }
    this.hasTurbo = turbo; if (turbo) this.exhaust.add(this.turbine);
  }
  private turbo(from: T.Vector3) {
    const B = this.k.dims.B, r = 0.3 * B, metal = new T.MeshStandardMaterial({ color: 0x8b5a3c, metalness: 0.7, roughness: 0.55 }), alu = new T.MeshStandardMaterial({ color: 0xc9cdd0, metalness: 0.8, roughness: 0.35 }), g = new T.Group();
    const scroll = (m: T.Material, x: number) => { const s = new T.Mesh(new T.TorusGeometry(r * 1.15, r * 0.42, 14, 40, 5.4).rotateY(Math.PI / 2), m); s.position.x = x; g.add(s); }; scroll(metal, -r * 0.95); scroll(alu, r * 0.95);
    const wheel = (m: T.Material, x: number, dir: number) => { const w = new T.Group(); w.add(new T.Mesh(new T.CylinderGeometry(r * 0.2, r * 0.42, r * 0.7, 20).rotateZ(-dir * Math.PI / 2), m)); for (let i = 0; i < 10; i++) { const b = new T.Mesh(new T.BoxGeometry(r * 0.6, r * 0.72, r * 0.05), m); b.position.y = r * 0.42; const h = new T.Group(); b.rotation.y = dir * 0.5; h.add(b); h.rotation.x = i * Math.PI / 5; w.add(h); } w.position.x = x; this.turbine.add(w); };
    wheel(new T.MeshStandardMaterial({ color: 0x6d6f72, metalness: 0.9, roughness: 0.4 }), -r * 0.95, -1); wheel(alu, r * 0.95, 1); this.turbine.add(new T.Mesh(new T.CylinderGeometry(r * 0.16, r * 0.16, r * 1.9, 12).rotateZ(Math.PI / 2), alu)); g.add(new T.Mesh(new T.CylinderGeometry(r * 0.55, r * 0.55, r * 0.9, 24).rotateZ(Math.PI / 2), alu));
    const at = from.clone().add(V(0, 0, -r * 1.25)); g.position.copy(at); this.turbine.position.copy(at); this.exhaust.add(g);
  }
  /** Blue below the pressure outside, grey at it, red above it. Full colour at 0.7 bar difference. */
  private put(i: number, pa: number) { const x = Math.max(-1, Math.min(1, (pa - AMB) / 7e4)), t = Math.sqrt(Math.abs(x)) * 0.35 + Math.abs(x) * 0.65, d = this.data, A = x < 0 ? [38, 104, 214] : [214, 38, 26]; d[4 * i] = 188 + (A[0] - 188) * t; d[4 * i + 1] = 188 + (A[1] - 188) * t; d[4 * i + 2] = 186 + (A[2] - 186) * t; d[4 * i + 3] = 255; }
  update(tab: CycleTable, deg: number) {
    const f = (((deg % 720) + 720) % 720) / TAB.pipeDeg, r = Math.floor(f) % TAB.pipeRows, s = (r + 1) % TAB.pipeRows, q = f - Math.floor(f); if (tab.start.length !== this.cells.length) return;
    let w = 0; const strip = (count: number, get: (c: number) => number) => { for (let c = -1; c <= count; c++) this.put(w++, get(Math.max(0, Math.min(count - 1, c)))); }, mix = (a: number) => tab.pipe[r * tab.cells + a] * (1 - q) + tab.pipe[s * tab.cells + a] * q;
    for (let i = 0; i < this.cells.length; i++) { const m = tab.count[i], a = tab.start[i], e = this.cells[i]; strip(e, c => { const x = Math.max(0, Math.min(m - 1, (c + 0.5) / e * m - 0.5)), j = Math.min(m - 2, Math.floor(x)); return m < 2 ? mix(a) : mix(a + j) * (1 - x + j) + mix(a + j + 1) * (x - j); }); } for (let v = 0; v < this.vols.length; v++) strip(1, () => tab.vol[r * tab.nv + v] * (1 - q) + tab.vol[s * tab.nv + v] * q);
    this.tex.needsUpdate = true;
  }
  neutral() { for (let i = 0; i < this.width; i++) this.put(i, AMB); this.tex.needsUpdate = true; }
  dispose() { this.tex.dispose(); }
}
