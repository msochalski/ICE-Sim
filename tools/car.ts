// Test drives with the car as the load, spec 4.6. Used by tools/test/car-*.test.ts, which share the engines between them so that they run side by side.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore } from "./lib.ts"; import { PRESETS } from "../presets/index.ts"; import { ROWS } from "../presets/cars.ts";
const DT = 480; // samples, 10 ms
/** Full throttle to 100 km/h against the published time, then braking to a stop without stalling. */
export function drives(part: number, of: number) {
  for (const [i, p] of PRESETS.entries()) if (i % of === part) test(`${p.id}: drives off, changes gear and stops`, async t => {
    const c = await newCore(), car = p.vehicle!, G = (g: number) => car.gears[g - 1] * car.final; c.load(p, 48000, 0); c.control("mode", 3); c.control("ignition", 1); c.control("starter", 1); c.fadeTo(1);
    for (let k = 0; k < 250; k++) c.render(DT); assert.equal(c.get("state"), 3, "runs"); assert.ok(c.get("speed") < 0.05, "stands still without throttle");
    const published = ROWS[p.id][7]; c.control("pedal", 1); const off: number[] = []; let top = 0, gears = 1, last = 1, steady = 0, wheels = 0; // the dial smooths the engine speed over 50 ms, so the wheels are smoothed the same way before the two are compared
    for (let k = 0; k < (published ? 1400 : 1000) && !(c.get("to100") && gears > 1); k++) { c.render(DT); const v = c.get("speed"), g = c.get("gear"); assert.ok(Number.isFinite(v) && v >= 0); top = Math.max(top, c.get("rpm")); gears = Math.max(gears, g); steady = g === last && c.get("clutch") === 1 && c.get("pull") < 0.8 * car.grip * 9.81 /* the tyres do not spin */ ? steady + 1 : 0; last = g;
      const w = G(g) * v / car.wheelRadius * 30 / Math.PI; wheels = steady ? wheels + (w - wheels) * (1 - Math.exp(-0.2)) : w; if (steady > 40) off.push(Math.abs(c.get("rpm") / wheels - 1)); }
    const t100 = c.get("to100"); if (published) { t.diagnostic(`0 to 100 km/h in ${t100.toFixed(1)} s, published ${published.toFixed(1)} s`); assert.ok(Math.abs(t100 / published - 1) < 0.16, `${t100.toFixed(2)} s against ${published} s`); }
    assert.ok(gears > 1 || car.gears.length === 1, "changed up"); assert.ok(top < p.limits.limiterRpm * 1.03, `highest speed ${top.toFixed(0)} rpm`); off.sort((a, b) => a - b); const usual = off[off.length >> 1] ?? 0, worst = off[off.length - 1] ?? 0; // while the torque still grows, the drive shafts wind up and the engine runs a little ahead
    t.diagnostic(`engine against wheels: usually ${(usual * 100).toFixed(1)}% apart, at most ${(worst * 100).toFixed(1)}%`); assert.ok(usual < 0.01 && worst < 0.08, `closed clutch turns with the wheels: ${(usual * 100).toFixed(1)}%, at most ${(worst * 100).toFixed(1)}%`);
    c.control("pedal", 0); c.control("brake", 0.5); let lo = 1e9, n = 0; for (; n < 1500 && c.get("speed") > 0; n++) { c.render(DT); lo = Math.min(lo, c.get("rpm")); } for (let k = 0; k < 150; k++) { c.render(DT); lo = Math.min(lo, c.get("rpm")); }
    t.diagnostic(`stopped after ${(n / 100).toFixed(1)} s, lowest ${lo.toFixed(0)} rpm, now ${c.get("rpm").toFixed(0)} rpm in gear ${c.get("gear")}`); assert.equal(c.get("speed"), 0); assert.equal(c.get("state"), 3, "still runs"); assert.ok(lo > p.limits.idle * 0.6, `lowest ${lo.toFixed(0)} rpm`); assert.equal(c.get("gear"), 1);
  });
}
