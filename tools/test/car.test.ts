// The car as a load: physics that can be worked out by hand, and gear changes.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore, preset } from "../lib.ts"; import { validatePreset } from "../../presets/schema.ts"; import { PRESETS } from "../../presets/index.ts"; import { plainCar } from "../../presets/cars.ts";
const on = async (id: string, set: Record<string, number> = {}) => { const c = await newCore(); c.load(preset(id), 48000, 0); for (const k in set) c.control(k as never, set[k]); c.control("mode", 3); c.control("ignition", 1); c.control("starter", 1); c.fadeTo(1); const run = (s: number) => { for (let k = 0; k < s * 100; k++) c.render(480); }; run(2.5); return { c, run }; };
test("rolling in neutral slows down as air drag and rolling resistance say", async () => {
  const { c, run } = await on("i4_f20c"), car = preset("i4_f20c").vehicle!; c.control("pedal", 1); run(8); c.control("pedal", 0); c.control("autoShift", 0); c.control("gear", 0); run(0.5);
  let v = c.get("speed"); const v0 = v; run(10); for (let k = 0; k < 10000; k++) v -= (car.rolling * 9.81 + 0.5 * 1.184 * car.dragArea * v * v / car.mass) * 1e-3;
  assert.ok(v0 > 25 && Math.abs(c.get("speed") - v) < 0.05, `${c.get("speed")} against ${v}`); assert.equal(c.get("gear"), 0); assert.equal(c.get("state"), 3);
});
test("engine power goes into speed, air, tyres and gearbox, nothing is left over", async () => {
  const { c, run } = await on("v8_cross_ls3", { autoShift: 0, gear: 3 }), car = preset("v8_cross_ls3").vehicle!; c.control("pedal", 0.7); run(9); // in third all the way
  const E = () => 0.5 * car.mass * c.get("speed") ** 2, J = preset("v8_cross_ls3").inertia, spin = () => 0.5 * J * (c.get("rpm") * Math.PI / 30) ** 2; const e0 = E(), s0 = spin(); let work = 0, loss = 0;
  for (let k = 0; k < 300; k++) { c.render(480); const v = c.get("speed"); work += c.get("bmep") * preset("v8_cross_ls3").geometry.stroke * Math.PI / 4 * preset("v8_cross_ls3").geometry.bore ** 2 * 8 * 1e5 / (4 * Math.PI) * c.get("rpm") * Math.PI / 30 * 0.01; loss += (car.rolling * car.mass * 9.81 + 0.5 * 1.184 * car.dragArea * v * v) * v * 0.01; }
  const got = (E() - e0 + loss) / car.efficiency + spin() - s0; assert.ok(Math.abs(got / work - 1) < 0.06, `${(got / 1000).toFixed(0)} kJ of ${(work / 1000).toFixed(0)} kJ`);
});
test("a hill slows the car down, the brake holds it, and it never rolls back", async () => {
  const top = async (slope: number) => { const { c, run } = await on("i4_diesel", { slope }); c.control("pedal", 1); run(12); return c; }; const [flat, hill] = [await top(0), await top(0.1)]; assert.ok(hill.get("speed") < 0.85 * flat.get("speed") && hill.get("speed") > 5);
  hill.control("pedal", 0); for (let k = 0; k < 3500; k++) { hill.render(480); assert.ok(hill.get("speed") >= 0); } assert.equal(hill.get("speed"), 0); assert.equal(hill.get("state"), 3);
});
test("changing gear by hand: revs drop, a change down gives a blip, a gear that is too low waits", async () => {
  const { c, run } = await on("i4_f20c", { autoShift: 0 }); c.control("pedal", 1); run(3); const a = c.get("rpm"); c.control("gear", 2); run(0.7); assert.equal(c.get("gear"), 2); assert.ok(c.get("rpm") < 0.85 * a);
  run(3); c.control("gear", 3); run(3); c.control("gear", 4); run(1); c.control("pedal", 0.2); run(0.5); const b = c.get("rpm"), v = c.get("speed"); c.control("gear", 3); run(0.8); assert.equal(c.get("gear"), 3); assert.ok(c.get("rpm") > 1.15 * b && Math.abs(c.get("speed") / v - 1) < 0.1);
  c.control("gear", 1); run(0.5); assert.equal(c.get("gear"), 3, "first gear would turn the engine far above its redline"); c.control("pedal", 0); c.control("brake", 0.4); let top = 0; for (let k = 0; k < 800; k++) { c.render(480); top = Math.max(top, c.get("rpm")); } assert.equal(c.get("gear"), 1); assert.ok(top < 1.06 * preset("i4_f20c").limits.redline);
});
test("launch control holds the revs while the brake is pressed, then the car goes", async () => { const { c, run } = await on("i4_b48_35i", { launch: 3500, brake: 1 }); c.control("pedal", 1); run(1.5); let hi = 0, lo = 1e9; for (let k = 0; k < 100; k++) { c.render(480); hi = Math.max(hi, c.get("rpm")); lo = Math.min(lo, c.get("rpm")); } assert.ok(lo > 2800 && hi < 4100, `${lo} to ${hi}`); assert.equal(c.get("speed"), 0); c.control("brake", 0); run(3); assert.ok(c.get("speed") > 15); });
test("a change of detail while driving keeps speed and gear", async () => { const { c, run } = await on("i4_b48_30i"); c.control("pedal", 0.6); run(8); const v = c.get("speed"), g = c.get("gear"); c.load(preset("i4_b48_30i"), 48000, -1, true); run(0.3); assert.ok(g > 1 && Math.abs(c.get("gear") - g) <= 1 && Math.abs(c.get("speed") / v - 1) < 0.05); assert.equal(c.get("state"), 3); });
test("engine off while driving: the car rolls out", async () => { const { c, run } = await on("v2_twincam96"); c.control("pedal", 1); run(4); c.control("ignition", 0); c.control("pedal", 0); const v = c.get("speed"); run(5); assert.ok(c.get("speed") < v && c.get("speed") > 0.5 * v); assert.ok(c.get("rpm") < 50); });
test("every engine has a car, and a car that makes no sense is refused", () => { for (const p of PRESETS) assert.deepEqual([p.id, p.vehicle ? validatePreset(p).errors : "none"], [p.id, []]); const p = preset("i4_f20c"); assert.ok(validatePreset({ ...p, vehicle: { ...plainCar(7000), gears: [1, 2] } }).errors.length > 0); });
