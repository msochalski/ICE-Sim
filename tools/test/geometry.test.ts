// Animation tests of spec 12: the picture must use the same geometry as the physics.
import { test } from "node:test"; import assert from "node:assert/strict";
import { newCore } from "../lib.ts"; import { PRESETS } from "../../presets/index.ts"; import { LAYOUTS, placeCylinders } from "../../presets/layouts.ts"; import { Kinematics } from "../../render/kinematics.ts";
import type { EnginePreset } from "../../presets/schema.ts";
const mod = (a: number, m: number) => ((a % m) + m) % m, near = (a: number, b: number) => Math.abs(mod(a - b + 180, 360) - 180);
const withLayout = (id: string): EnginePreset => { const p = structuredClone(PRESETS[0]); p.cylinders = placeCylinders(LAYOUTS.find(l => l.id === id)!).map(c => ({ ...c, headerLength: 0.5, collector: "col0" })); return p; };

test("16: piston height equals the volume in the physics within 0.1 mm, and valve lift is the same curve", async () => {
  const c = await newCore();
  for (const p of [...PRESETS, { ...PRESETS[0], geometry: { ...PRESETS[0].geometry, pinOffset: 0.0008 } }]) { c.load(p, 48000); const k = new Kinematics(p), Ap = Math.PI * p.geometry.bore ** 2 / 4, top = k.dims.sMax, Vc = Math.min(...Array.from({ length: 720 }, (_, a) => c.volume(a / 2))); let worst = 0, lift = 0;
    for (let a = 0; a < 720; a++) { worst = Math.max(worst, Math.abs(top - k.pinHeight(a) - (c.volume(a) - Vc) / Ap)); for (let cam = 0; cam < p.valves.profiles.length; cam++) for (const ex of [false, true]) lift = Math.max(lift, Math.abs(k.lift(a, ex, cam) - c.lift(a, ex, cam))); }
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
  for (const p of PRESETS) { const k = new Kinematics(p), c = k.valveClearance(), d = k.maxPocket(); t.diagnostic(`${p.id}: ${(c.gap * 1000).toFixed(2)} mm at ${c.angle} deg (${c.exhaust ? "exhaust" : "intake"}), deepest valve pocket ${(d * 1000).toFixed(1)} mm, roof ${(Math.atan(k.dims.roofTan) * 180 / Math.PI).toFixed(0)} deg`);
    assert.ok(c.gap > 0.001, `${p.id}: ${c.gap * 1000} mm`); assert.ok(d < 0.012, `${p.id}: pocket ${d * 1000} mm is not believable`); }
});
