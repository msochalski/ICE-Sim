// Animation tests of spec 12: the picture must use the same geometry as the physics.
import { test } from "node:test"; import assert from "node:assert/strict";
import { newCore } from "../lib.ts"; import { PRESETS } from "../../presets/index.ts"; import { LAYOUTS, placeCylinders } from "../../presets/layouts.ts"; import { Kinematics } from "../../render/kinematics.ts";
import { RotorKin } from "../../render/rotor.ts"; import { Rotary3D } from "../../render/rotary3d.ts"; import { TwoStroke3D } from "../../render/twostroke3d.ts"; import { chambers, portArea, sweptVolume } from "../../presets/chambers.ts";
import type { EnginePreset } from "../../presets/schema.ts";
const PISTONS = PRESETS.filter(p => p.kind !== "wankel"), VALVES = PRESETS.filter(p => p.kind === "piston4"), PORTS = PRESETS.filter(p => p.kind !== "piston4");
const mod = (a: number, m: number) => ((a % m) + m) % m, near = (a: number, b: number) => Math.abs(mod(a - b + 180, 360) - 180);
const withLayout = (id: string): EnginePreset => { const p = structuredClone(PRESETS[0]); p.cylinders = placeCylinders(LAYOUTS.find(l => l.id === id)!).map(c => ({ ...c, headerLength: 0.5, collector: "col0" })); return p; };

test("16: piston height equals the volume in the physics within 0.1 mm, and valve lift is the same curve", async () => {
  const c = await newCore();
  for (const p of [...PISTONS, { ...PRESETS[0], geometry: { ...PRESETS[0].geometry, pinOffset: 0.0008 } }]) { c.load(p, 48000); const k = new Kinematics(p), Ap = Math.PI * p.geometry.bore ** 2 / 4, top = k.dims.sMax, Vc = Math.min(...Array.from({ length: 720 }, (_, a) => c.volume(a / 2))); let worst = 0, lift = 0;
    for (let a = 0; a < 720; a++) { worst = Math.max(worst, Math.abs(top - k.pinHeight(a) - (c.volume(a) - Vc) / Ap)); if (p.kind === "piston4") for (let cam = 0; cam < p.valves.profiles.length; cam++) for (const ex of [false, true]) lift = Math.max(lift, Math.abs(k.lift(a, ex, cam) - c.lift(a, ex, cam))); }
    assert.ok(worst < 1e-4, `${p.id}: ${worst * 1000} mm`); assert.ok(lift < 1e-6, `${p.id} lift ${lift * 1000} mm`); }
});
test("17: crank pins match the table of spec 6 and shared pins coincide in every layout", () => {
  for (const l of LAYOUTS) { const k = new Kinematics(withLayout(l.id)), n = l.order.length;
    assert.equal(k.throws.length, l.paired ? n / 2 : n, `${l.id}: number of crank throws`);
    for (const c of k.cyl) { assert.ok(near(c.bank - c.fire, l.pins[c.index]) < 0.01, `${l.id} cylinder ${c.index + 1}: pin ${mod(c.bank - c.fire, 360)}, table ${l.pins[c.index]}`);
      for (let a = 0; a < 720; a += 15) { const x = k.crankPin(c.index, a), y = k.throwPin(c.throw, a); assert.ok(Math.hypot(x[0] - y[0], x[1] - y[1]) < 1e-9, `${l.id}: rod of cylinder ${c.index + 1} leaves its pin`); } } }
});
test("free forces and moments match the table of spec 6", () => {
  const bad: string[] = [];
  for (const l of LAYOUTS) { const k = new Kinematics(withLayout(l.id)), m = [0, 0, 0, 0]; for (let a = 0; a < 720; a += 0.5) { const s = k.shake(a); [s.f1, s.f2, s.m1, s.m2].forEach((v, i) => { m[i] = Math.max(m[i], Math.hypot(v[0], v[1])); }); }
    m.forEach((v, i) => { if (Math.abs(v - l.shake[i]) > 0.012) bad.push(`${l.id} ${["F1", "F2", "M1", "M2"][i]} ${v.toFixed(3)} table ${l.shake[i]}`); }); }
  assert.deepEqual(bad, []);
});
test("18: pistons never touch the valves", t => {
  for (const p of VALVES) { const k = new Kinematics(p), c = k.valveClearance(), d = k.maxPocket(); t.diagnostic(`${p.id}: ${(c.gap * 1000).toFixed(2)} mm at ${c.angle} deg (${c.exhaust ? "exhaust" : "intake"}), deepest valve pocket ${(d * 1000).toFixed(1)} mm, roof ${(Math.atan(k.dims.roofTan) * 180 / Math.PI).toFixed(0)} deg`);
    assert.ok(c.gap > 0.001, `${p.id}: ${c.gap * 1000} mm`); assert.ok(d < 0.012, `${p.id}: pocket ${d * 1000} mm is not believable`); }
});
test("engines with ports: the page shows the same open areas as the physics uses", async () => {
  const c = await newCore(); for (const p of PORTS) { c.load(p, 48000); let worst = 0, most = 0; for (let a = 0; a < (p.kind === "wankel" ? 720 : 360); a += 0.5) for (const ex of [false, true]) { const v = c.lift(a, ex, 0); most = Math.max(most, v); worst = Math.max(worst, Math.abs(portArea(p, a, ex, 1e6) - v)); } assert.ok(most > 1e-4 && worst < 1e-3 * most, `${p.id}: ${worst * 1e4} of ${most * 1e4} cm2`); }
});
test("rotary: the drawn rotor and housing enclose the volume the physics uses, and touch only at the tips", async t => {
  const p = PRESETS.find(q => q.kind === "wankel")!, c = await newCore(), k = new RotorKin(p), room = chambers(p); c.load(p, 48000); let worst = 0, low = 1; const own = (th: number, i: number) => k.volume(k.eccentric(room[i].group, th), k.side(i % 3), 400);
  let v0 = 1; for (let th = 0; th < 1080; th += 10) v0 = Math.min(v0, own(th, 0)); const c0 = c.volume(0); for (let i = 0; i < room.length; i++) for (let th = 0; th < 1080; th += 45) { worst = Math.max(worst, Math.abs(own(th, i) - v0 - (c.volume(mod(th * 2 / 3 - room[i].fire, 720)) - c0)) / sweptVolume(p)); low = Math.min(low, mod(k.local(k.eccentric(room[i].group, th), k.side(i % 3)) - (th * 2 / 3 - room[i].fire) + 1, 720)); }
  t.diagnostic(`largest difference ${(worst * 100).toFixed(3)}% of a chamber`); assert.ok(worst < 0.002); assert.ok(Math.abs(low - 1) < 1e-6);
  let gap = 1; for (let e = 0; e < 360; e += 3) for (let b = 0; b < 360; b += 2) { const [x, y] = k.wall(b), X = x - k.e * Math.sin(e * Math.PI / 180), Y = y - k.e * Math.cos(e * Math.PI / 180); gap = Math.min(gap, Math.hypot(X, Y) - k.flank(Math.atan2(X, Y) * 180 / Math.PI - e / 3)); } assert.ok(gap > -1e-9, `the rotor cuts ${-gap * 1000} mm into the housing`);
});
test("rotary and two-stroke drawings: pipes have their real length, ports open where the piston uncovers them, nothing is NaN", () => {
  for (const p of PORTS) { const m = p.kind === "wankel" ? new Rotary3D(p) : new TwoStroke3D(p); for (const l of m.lengths) assert.ok(Math.abs(l.drawn / l.wanted - 1) < 0.005, `${p.id} ${l.id}: ${l.drawn} of ${l.wanted} m`);
    m.pose({ deg: 123, table: null, running: true, cam: 0, plate: 0.5, spark: 10, cranking: false, rpm: 3000, shafts: [0, 0, 0], gate: 0, boost: 0, metal: 700, flames: [0, 0], vapour: 0.2, time: 1 }); m.root.updateMatrixWorld(true); m.root.traverse(o => { assert.ok(o.matrixWorld.elements.every(Number.isFinite), o.type); });
    if (m instanceof TwoStroke3D) { const k = m.k, crown = (a: number) => k.pinHeight(a) + k.dims.compHeight; for (const [e, ex] of [[m.edges.exhaust, true], [m.edges.transfer, false]] as const) { let a = 0; while (portArea(p, a, ex, 1e6) === 0) a += 0.05; assert.ok(Math.abs(crown(a) - e) < 1e-4, `${p.id}: port edge ${e}, crown ${crown(a)}`); } } m.dispose(); }
});
