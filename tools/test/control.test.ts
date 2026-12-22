// Milestone 9: knock must ping, a cold engine must slap, the spark limiter must bang, and every fuel must do what its numbers say.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore, steady, renderLayers, aWeight, rms, db, preset } from "../lib.ts";
import { fftPower } from "../bands.ts";
import { FUELS, fuelOf, fuelSettings } from "../../presets/fuels.ts";
import { PRESETS } from "../../presets/index.ts";
import { estimate } from "../../sim/emissions.ts";
import type { Core, CtrlKey, Settings } from "../../sim/core.ts";
const FS = 48000, set = (c: Core, s: Settings) => { for (const k in s) c.control(k as CtrlKey, s[k as CtrlKey]!); };
const between = (x: Float32Array, a: number, b: number) => { const p = fftPower(x), h = FS / 2 / p.length; let s = 0; for (let i = Math.floor(a / h); i < b / h; i++) s += p[i]; return 10 * Math.log10(s + 1e-30); };
for (const [id, rpm] of [["i4_f20c", 3500], ["i4_b48_30i", 2500], ["v8_cross_ls3", 3000]] as const) test(`${id}: knock pings at the ringing tone of the bore`, async t => {
  const run = async (s: Settings) => { const c = await steady(id, rpm, 1, { warm: 1 }); set(c, s); renderLayers(c, 0.5); return { x: renderLayers(c, 0.6)[4], n: c.get("knocks") }; }, f = 1.841 * Math.sqrt(1.3 * 287 * 2300) / (Math.PI * preset(id).geometry.bore);
  const [bad, good] = await Promise.all([run({ knock: 1, octane: 80, advance: 8 }), run({ knock: 2 })]), a = between(bad.x, 0.75 * f, 1.25 * f), b = between(good.x, 0.75 * f, 1.25 * f), quiet = between(bad.x, 1.6 * f, 2 * f);
  t.diagnostic(`${bad.n} and ${good.n} knocks, ${(a - b).toFixed(0)} dB more around ${f.toFixed(0)} Hz, ${(a - quiet).toFixed(0)} dB above the band over it`); assert.ok(bad.n > 20); assert.ok(a > b + 8 && a > quiet + 8); });
test("a cold engine slaps louder and idles faster", async t => {
  const run = async (temperature: number) => { const c = await newCore(); c.load(preset("i4_f20c"), FS, 0); set(c, { temperature, knock: 2, pedal: 0, ignition: 1, starter: 1 }); c.fadeTo(1, true); for (const i of [0, 7, 8, 11, 12]) if (i) c.tune(i, 0); renderLayers(c, 5); const x = renderLayers(c, 1.5); return { l: db(rms(aWeight(x[3]))) + 94, rpm: c.get("cycleRpm") }; };
  const [cold, warm] = await Promise.all([run(263), run(363)]); t.diagnostic(`${cold.l.toFixed(0)} dB(A) at ${cold.rpm.toFixed(0)} rpm cold, ${warm.l.toFixed(0)} at ${warm.rpm.toFixed(0)} warm`); assert.ok(cold.l > warm.l + 4); assert.ok(cold.rpm > 1.1 * warm.rpm); });
test("the spark limiter bangs louder than the fuel limiter", async t => {
  const run = async (limiter: number) => { const c = await newCore(); c.load(preset("v8_flat_voodoo"), FS, 0); set(c, { limiter, knock: 2, pedal: 0, ignition: 1, starter: 1 }); c.fadeTo(1, true); renderLayers(c, 1.8); c.control("pedal", 1); renderLayers(c, 1.6); const x = renderLayers(c, 1); return { l: db(rms(aWeight(x[0]))) + 94, peak: x[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0), rpm: c.get("rpm") }; };
  const [fuel, spark] = await Promise.all([run(1), run(2)]); t.diagnostic(`${fuel.l.toFixed(0)} and ${spark.l.toFixed(0)} dB(A), peaks ${fuel.peak.toFixed(0)} and ${spark.peak.toFixed(0)} Pa at ${spark.rpm.toFixed(0)} rpm`); assert.ok(spark.l > fuel.l + 1.5); });
test("every petrol engine knows its fuel, and E85 needs more of it for the same mixture", async t => {
  for (const p of PRESETS) { const o = p.fuel.octane; if (p.ignition === "ci") { assert.equal(o ?? 0, 0); continue; } assert.ok(o === 95 || o === 98, p.id); assert.equal(fuelOf(p).octane, o); assert.ok((p.combustion.holdOut ?? 0) >= 1 && p.combustion.holdOut! < 8, `${p.id} ${p.combustion.holdOut}`); }
  const p = preset("i4_f20c"), run = async (id: string) => { const c = await newCore(); c.load(p, FS, 0); set(c, fuelSettings(p, FUELS.find(f => f.id === id)!)); c.bench(4000, 1, FS, 8, false, 2); return { fuel: c.get("fuelRate"), lambda: c.get("lambda"), torque: c.get("torque"), ret: c.get("knockRetard") }; };
  const [a, e, bad] = await Promise.all([run("ron98"), run("e85"), run("ron80")]); t.diagnostic(`98 octane ${a.torque.toFixed(0)} Nm, E85 ${e.torque.toFixed(0)} Nm with ${(e.fuel / a.fuel * 100 - 100).toFixed(0)}% more fuel, 80 octane ${bad.torque.toFixed(0)} Nm and ${bad.ret.toFixed(1)} deg later`);
  assert.ok(Math.abs(e.lambda / a.lambda - 1) < 0.02); assert.ok(e.fuel > 1.35 * a.fuel && e.fuel < 1.6 * a.fuel); assert.ok(e.torque > 0.97 * a.torque); assert.ok(bad.torque < 0.99 * a.torque && bad.ret > 1); assert.ok(e.ret < 0.2); });
test("emission estimates follow the rules of spec 4.7", () => {
  const e = (l: number, T = 2600, u = 0, cold = 0) => estimate(l, T, u, cold, 900, false); assert.ok(e(0.85).co > 4 * e(1).co); assert.ok(e(1, 2600, 0.05).hc > 5 * e(1).hc && e(1, 2600, 0, 1).hc > e(1).hc); let best = 0, at = 0; for (let l = 0.8; l < 1.4; l += 0.01) if (e(l).nox > best) { best = e(l).nox; at = l; } assert.ok(at >= 1.04 && at <= 1.11);
  assert.ok(e(1, 2600).nox > 3 * e(1, 2300).nox); assert.ok(e(1).catalyst > 0.9 && e(0.95).catalyst < 0.2 && e(1.05).catalyst < 0.2 && estimate(1, 2600, 0, 1, 350, false).catalyst === 0); const d = (l: number) => estimate(l, 2000, 0, 0, 700, true).soot; assert.ok(d(1.1) > 4 * d(1.5)); });
test("without the pilot injection a diesel knocks harder", async t => {
  const run = async (pilot: number) => { const c = await steady("i4_diesel", 1500, 0.3, { warm: 1 }); c.control("pilot", pilot); renderLayers(c, 0.5); return db(rms(aWeight(renderLayers(c, 0.6)[4]))) + 94; }, [on, off] = await Promise.all([run(1), run(0)]); t.diagnostic(`${on.toFixed(0)} dB(A) with, ${off.toFixed(0)} without`); assert.ok(off > on + 3); });
