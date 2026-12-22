// Milestone 8: the lag and the flutter must be there to hear, and every tone must follow its rotor.
import test from "node:test"; import assert from "node:assert/strict";
import { steady, renderLayers, aWeight, rms, db, preset } from "../lib.ts";
const FS = 48000, SILENT = [17, 18, 19, 20, 21, 22]; // positions of whistle, rush, flutter, chuff, vent and whine in core/sound.c
/** Strength of one tone (Goertzel with a Hann window). */
function tone(x: Float32Array, hz: number) { let a = 0, b = 0; const n = x.length; for (let i = 0; i < n; i++) { const w = x[i] * (1 - Math.cos(2 * Math.PI * i / n)); a += w * Math.cos(2 * Math.PI * hz * i / FS); b += w * Math.sin(2 * Math.PI * hz * i / FS); } return 2 * Math.hypot(a, b) / n; }
const peakNear = (x: Float32Array, f: number, spread: number) => { let best = 0, at = 0; for (let q = f * (1 - spread); q <= f * (1 + spread); q += FS / x.length / 2) { const v = tone(x, q); if (v > best) { best = v; at = q; } } return at; };
test("whistle sits at the speed of the turbo shaft", async t => {
  const c = await steady("i4_b48_30i", 3000, 1, { warm: 3 }); for (const i of SILENT) if (i !== 17) c.tune(i, 0); const x = renderLayers(c, 0.25)[5], hz = c.get("shaft") / 60, f = peakNear(x, hz, 0.15);
  t.diagnostic(`shaft ${(hz * 60).toFixed(0)} rpm = ${hz.toFixed(0)} Hz, tone at ${f.toFixed(0)} Hz`); assert.ok(Math.abs(f / hz - 1) < 0.02); });
test("rotor lobes of the Roots blower whine at lobes times rotor speed", async t => {
  const p = preset("v8_lt4"), s = p.induction.stages![0], c = await steady("v8_lt4", 3000, 1, { warm: 1.5 }); for (const i of SILENT) if (i !== 22) c.tune(i, 0); const x = renderLayers(c, 0.25)[5], hz = 3000 / 60 * s.ratio! * s.lobes!, f = peakNear(x, hz, 0.15);
  t.diagnostic(`${s.lobes} lobes at ${s.ratio} times the crank: ${hz.toFixed(0)} Hz, tone at ${f.toFixed(0)} Hz`); assert.ok(Math.abs(f / hz - 1) < 0.02); });
test("boost lag can be heard: the turbo gets louder and higher over a second or more", async t => {
  const c = await steady("i4_b48_30i", 2000, 0, { warm: 2.5 }); c.control("pedal", 1); const lv: number[] = [], sp: number[] = []; for (let i = 0; i < 6; i++) { lv.push(db(rms(aWeight(renderLayers(c, 0.4)[5]))) + 94); sp.push(c.get("shaft")); }
  t.diagnostic(`every 0.4 s: ${lv.map(v => v.toFixed(0)).join(", ")} dB(A), ${sp.map(v => (v / 1000).toFixed(0)).join(", ")} thousand rpm`); assert.ok(lv[5] > lv[0] + 10); assert.ok(sp[5] > 1.5 * sp[0]); assert.ok(sp[2] < 0.95 * sp[5], "still climbing after 1.2 s"); });
test("without a relief valve the compressor flutters 8 to 30 times a second, with one it does not", async t => {
  const run = async (relief: number) => { const c = await steady("i4_b48_30i", 3500, 1, { warm: 3 }); c.control("relief", relief); for (const i of SILENT) if (i !== 19) c.tune(i, 0); c.control("pedal", 0); return renderLayers(c, 0.6)[5]; };
  const [none, back] = await Promise.all([run(0), run(1)]), y = none.subarray(4800); let hz = 0, best = 0; for (let f = 5; f < 40; f += 0.5) { const v = tone(y, f); if (v > best) { best = v; hz = f; } } const l0 = Math.max(...none.subarray(4800)), l1 = Math.max(...back.subarray(4800));
  t.diagnostic(`strongest at ${hz} Hz, peak ${l0.toFixed(2)} Pa without and ${l1.toFixed(2)} Pa with the valve`); assert.ok(hz >= 8 && hz <= 30); assert.ok(l0 > 3 * l1); });
test("venting into the open is louder than feeding the air back", async t => {
  const run = async (relief: number) => { const c = await steady("i4_b48_30i", 3500, 1, { warm: 3 }); c.control("relief", relief); c.control("pedal", 0); return db(rms(aWeight(renderLayers(c, 0.4)[5]))) + 94; }; const [a, b] = await Promise.all([run(1), run(2)]); t.diagnostic(`${a.toFixed(0)} and ${b.toFixed(0)} dB(A)`); assert.ok(b > a + 10); });
