// Spec test 13: no clicks on start, stop, preset change, listener change, sound gap. A click is a sample step far above what the running engine makes itself.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore, preset } from "../lib.ts"; import { Mixer, DEFAULT_MIX, type MixSettings } from "../../audio/mixer.ts"; import { Player } from "../../audio/player.ts"; import { RING, RLAY, ringWrite } from "../../audio/ring.ts"; import { ALL_KNOBS, STEPS, factorOf } from "../../audio/tuning.ts"; import { NLAY, type Core } from "../../sim/core.ts"; import { turn } from "../../presets/knobs.ts";
const B = 128, FS = 48000;
class Rig { // the same chain as the app: core, ring, player with mixer
  c!: Core; player = new Player(FS); data = new Float32Array(RING * RLAY); w = 0; r = 0; out: number[] = []; pend: (() => void) | null = null; L = new Float32Array(B); R = new Float32Array(B);
  static async make(id: string) { const r = new Rig(); r.c = await newCore(); r.c.load(preset(id), FS); r.c.fadeTo(1); for (; r.w < 1920; r.w += B) { r.c.render(B); ringWrite(r.data, r.w, r.c.out, B); } return r; } // the reserve that the page keeps too
  run(s: number, gap = false) { for (let i = 0; i < s * FS; i += B) { if (!gap) { this.c.render(B); ringWrite(this.data, this.w, this.c.out, B); this.w += B; if (this.pend && this.c.fade === 0) { this.pend(); this.pend = null; } }
    this.r += this.player.play(this.data, this.r, gap ? 0 : this.w - this.r, this.L, this.R); this.out.push(...this.L); } }
  swap(id: string) { this.pend = () => { this.c.control("ignition", 0); this.c.load(preset(id), FS); this.c.fadeTo(1); }; this.c.fadeTo(0); }
  start() { this.c.control("ignition", 1); this.c.control("starter", 1); }
  mix(m: Partial<MixSettings>) { this.player.mixer.set({ ...DEFAULT_MIX, ...m }); }
}
const step = (x: number[], a: number, b: number) => { let m = 0; for (let i = Math.max(1, Math.floor(a * FS)); i < Math.min(x.length, b * FS); i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
/** Loudest sample above 4 kHz. The engine has little up there, so a click that hides in the loud low notes shows. */
function high(x: number[], a: number, b: number) { const w = 2 * Math.PI * 4000 / FS, k = 1 - Math.exp(-w), z = [0, 0, 0, 0]; let m = 0; const i0 = Math.max(0, Math.floor((a - 0.02) * FS)), i1 = Math.floor(a * FS);
  for (let i = i0; i < Math.min(x.length, b * FS); i++) { let v = x[i]; for (let s = 0; s < 4; s++) { z[s] += (v - z[s]) * k; v -= z[s]; } if (i > i1) m = Math.max(m, Math.abs(v)); } return m; }
for (const id of ["i4_f20c", "v8_cross_ls3", "i4_diesel", "i4_b48_30i", "r2_renesis", "t1_rotax_max"]) test(`${id}: events do not click`, async t => {
  const r = await Rig.make(id), marks: [string, number][] = [], now = () => r.out.length / FS, mark = (n: string) => marks.push([n, now()]);
  r.run(0.3); const quiet = r.out.reduce((q, v) => Math.max(q, Math.abs(v)), 0); t.diagnostic(`peak before the start ${quiet.toExponential(1)}`); assert.ok(quiet < 1e-3, `not silent before the start: ${quiet}`);
  mark("starter"); r.start(); r.run(3); r.c.control("pedal", 0.6); r.run(1.2); const a = now(); r.run(0.5); const normal = step(r.out, a, now()); assert.ok(normal > 1e-4, "nothing can be heard");
  mark("listener"); r.mix({ listener: "bay" }); r.run(0.4); mark("room"); r.mix({ listener: "bay", surroundings: "garage" }); r.run(0.4); r.mix({}); r.run(0.4);
  mark("gap in the sound"); r.run(0.02, true); mark("after the gap"); r.run(0.4);
  mark("engine change at speed"); r.swap("v8_flat_voodoo"); r.run(0.5); r.start(); r.run(2); mark("key off"); r.c.control("ignition", 0); r.run(4.5);
  t.diagnostic(`largest step while running ${normal.toFixed(3)}; ` + marks.map(([n, s]) => `${n} ${step(r.out, s - 0.005, s + 0.08).toFixed(3)}`).join(", "));
  for (const [n, s] of marks) { // what the engine itself does just before and just after the event sets the scale
    const got = step(r.out, s - 0.005, s + 0.08), own = Math.max(step(r.out, s - 0.4, s - 0.005), step(r.out, s + 0.08, s + 0.4)); assert.ok(got <= Math.max(own * 1.25, 0.05), `${n}: step ${got.toFixed(3)}, running ${own.toFixed(3)}`); }
  assert.ok(Math.max(...r.out.slice(-FS / 4).map(Math.abs)) < 0.01, "silent after the stop"); assert.ok(r.out.every(v => Number.isFinite(v) && Math.abs(v) <= 0.95), "stays below the limiter ceiling");
});
for (const id of ["i4_f20c", "v8_cross_ls3", "v8_flat_voodoo", "i6_turbo_2jz", "i4_b48_30i", "v8_hellcat", "r2_renesis", "t1_rotax_max"]) test(`${id}: stamping on the pedal does not click`, async t => {
  const r = await Rig.make(id); r.start(); r.run(4); let text = "", bad = "";
  const first = id === "v8_hellcat" ? 0.3 : 0.45; // this one reaches its rev limiter in 0.45 s, and the limiter is a loud event of its own
  for (const [name, pedal, hold] of [["press", 1, first], ["release", 0, 1.5], ["press", 0.5, 0.45], ["release", 0, 1]] as const) { const s = r.out.length / FS; r.c.control("pedal", pedal); r.run(hold);
    const got = high(r.out, s, s + 0.1), own = Math.max(high(r.out, s - 0.4, s), high(r.out, s + 0.15, s + 0.45)); text += `${name} ${got.toFixed(3)} (engine ${own.toFixed(3)}) `; if (got > Math.max(own * 1.5, 0.02)) bad += `${name}: ${got.toFixed(3)} against ${own.toFixed(3)}; `; }
  t.diagnostic(text); assert.equal(bad, "");
});
for (const id of ["i4_f20c", "i4_b48_30i", "v8_cross_ls3", "i4_diesel", "i4_ninja_h2", "r2_renesis"]) test(`${id}: gear changes on the road do not click`, async t => {
  const r = await Rig.make(id); r.c.control("mode", 3); r.start(); r.run(3); r.c.control("pedal", 1); let g = 1, text = "", bad = ""; const at: [string, number][] = [["moving off", r.out.length / FS]];
  const drive = (s: number) => { for (let k = 0; k < s * 100; k++) { r.run(0.01); const q = r.c.get("gear"); if (q !== g) { at.push([`${g} to ${q}`, r.out.length / FS]); g = q; } } };
  drive(6.5); r.c.control("autoShift", 0); r.c.control("pedal", 0.3); drive(0.6); const down = Math.max(1, g - 1); r.c.control("gear", down); drive(1.5); r.c.control("pedal", 0); r.c.control("brake", 0.6); drive(1);
  assert.ok(at.length >= 3, "changes gear at least twice"); for (const [n, s] of at) { const got = high(r.out, s - 0.02, s + 0.3), own = Math.max(high(r.out, s - 0.5, s - 0.02), high(r.out, s + 0.3, s + 0.8)); text += `${n} ${got.toFixed(3)} (engine ${own.toFixed(3)}) `; if (got > Math.max(own * 1.5, 0.03)) bad += `${n}: ${got.toFixed(3)} against ${own.toFixed(3)}; `; }
  t.diagnostic(text); assert.equal(bad, ""); assert.ok(r.out.every(v => Number.isFinite(v) && Math.abs(v) <= 0.95));
});
for (const id of ["i4_b48_30i", "v8_cross_ls3"]) test(`${id}: the exhaust valve does not click`, async t => {
  const r = await Rig.make(id); r.c.load(turn(preset(id), "flap", 1), FS); r.c.fadeTo(1); r.start(); r.run(3); r.c.control("mode", 2); r.c.control("target", 2500); r.c.control("pedal", 0.4); r.c.control("flap", 2); r.run(2); let text = "", bad = "";
  for (const [n, v] of [["opens", 1], ["shuts", 2], ["opens again", 1]] as const) { const s = r.out.length / FS; r.c.control("flap", v); r.run(1); const got = high(r.out, s, s + 0.4), own = Math.max(high(r.out, s - 0.4, s), high(r.out, s + 0.45, s + 0.9)); text += `${n} ${got.toFixed(3)} (engine ${own.toFixed(3)}) `; if (got > Math.max(own * 1.5, 0.02)) bad += `${n}; `; assert.equal(r.c.get("flap"), v === 1 ? 1 : 0); }
  t.diagnostic(text); assert.equal(bad, "");
});
test("every tuning slider at its limit stays stable, and back at 100% nothing has changed", async () => {
  const play = async (f: number) => { const r = await Rig.make("v8_cross_ls3"), k = ALL_KNOBS.filter(q => q.index >= 0); k.forEach(q => r.c.tune(q.index, r.c.tuned(q.index) * f)); r.mix({ bass: f }); r.start(); r.run(2.5); r.c.control("pedal", 1); r.run(1.5); return r.out; };
  const up = await play(factorOf(STEPS)), down = await play(factorOf(-STEPS - 1)), plain = await play(1), r = await Rig.make("v8_cross_ls3"); r.start(); r.run(2.5); r.c.control("pedal", 1); r.run(1.5);
  for (const x of [up, down]) assert.ok(x.every(v => Number.isFinite(v) && Math.abs(v) <= 0.95)); assert.deepEqual(plain, r.out);
  for (const q of ALL_KNOBS) assert.equal(q.index >= 0 && r.c.tuned(q.index) <= 0, false, q.key);
});
test("limiter holds the ceiling at full volume", async () => { const r = await Rig.make("v8_cross_ls3"); r.mix({ volume: 1, listener: "side" }); r.start(); r.run(1.5); r.c.control("pedal", 1); r.run(2); const m = r.out.reduce((q, v) => Math.max(q, Math.abs(v)), 0); assert.ok(m <= 0.95 && m > 0.3, `peak ${m.toFixed(3)}`); });
