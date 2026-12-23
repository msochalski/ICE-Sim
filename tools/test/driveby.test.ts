// Spec 7.6: a car that drives past. The pitch, the loudness, the echo of the road and the wrap at the far end can all be worked out by hand.
import test from "node:test"; import assert from "node:assert/strict";
import { Mixer, DEFAULT_MIX, TRACK } from "../../audio/mixer.ts"; import { newCore, preset } from "../lib.ts";
const FS = 48000, B = 128, C = 343;
/** A steady tone from the exhaust of a car at v m/s. Returns the sound and where the car was at each block. */
function pass(v: number, f: number, seconds: number, pos: [number, number, number] = [0, 0, 1.6], amp = 2) {
  const m = new Mixer(FS), n = Math.floor(seconds * FS / B), L = new Float32Array(n * B), R = new Float32Array(n * B), y = new Float64Array(n), lay = Array.from({ length: 7 }, () => new Float32Array(B)); lay[6].fill(v);
  m.set({ ...DEFAULT_MIX, listener: "roadside", surroundings: "open", exhaustPos: [pos], volume: 0.25 });
  for (let b = 0; b < n; b++) { for (let i = 0; i < B; i++) lay[0][i] = amp * Math.sin(2 * Math.PI * f * (b * B + i) / FS); m.process(lay, L.subarray(b * B, b * B + B), R.subarray(b * B, b * B + B)); y[b] = m.track; } return { L, R, y };
}
/** Frequency from the zero crossings in a stretch of 0.15 s. */
const pitch = (x: Float32Array, at: number) => { let first = -1, last = 0, n = 0; for (let i = at - 3600; i < at + 3600; i++) if (x[i - 1] <= 0 && x[i] > 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (first < 0) first = t; else n++; last = t; } return n * FS / (last - first); };
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
test("the pitch follows f / (1 - v/c) on the way in and f / (1 + v/c) on the way out", () => { for (const v of [15, 40, 80]) {
  const { L, y } = pass(v, 1000, 2.2 * TRACK.far / v), at = (p: number) => y.findIndex((q, i) => i > 100 && q > p && y[i - 1] <= p) * B, near = pitch(L, at(-90)), gone = pitch(L, at(90));
  const cos = (p: number) => { let t = 0; for (let k = 0; k < 40; k++) t = Math.hypot(5, p - v * t) / C; const q = p - v * t; return -q / Math.hypot(5, q); }; // where the car was when it made the sound
  for (const [got, p] of [[near, -90], [gone, 90]]) { const want = 1000 / (1 - v / C * cos(p)); assert.ok(Math.abs(got - want) < 1.5, `${v} m/s, ${p} m: ${got.toFixed(1)} Hz instead of ${want.toFixed(1)}`); } } });
test("four times the distance is a quarter of the pressure, and the sound moves from the left to the right", () => {
  const { L, R, y } = pass(20, 45, 13, [0, 0, 0.3], 0.05), at = (p: number) => y.findIndex((q, i) => i > 100 && q > p && y[i - 1] <= p) * B, a = rms(L, at(20), at(22)) + rms(R, at(20), at(22)), b = rms(L, at(82), at(86)) + rms(R, at(82), at(86));
  assert.ok(a / b > 3.2 && a / b < 5, `${(a / b).toFixed(2)}`); const before = rms(L, at(-12), at(-9)) / rms(R, at(-12), at(-9)), after = rms(L, at(9), at(12)) / rms(R, at(9), at(12)); assert.ok(before > 1.02 && after < 0.98, `${before.toFixed(2)}, ${after.toFixed(2)}`); // little at 45 Hz
  const hi = pass(20, 2500, 11), t = (p: number) => hi.y.findIndex((q, i) => i > 100 && q > p && hi.y[i - 1] <= p) * B, l = rms(hi.L, t(-14), t(-9)) / rms(hi.R, t(-14), t(-9)), r = rms(hi.L, t(9), t(14)) / rms(hi.R, t(9), t(14)); assert.ok(l > 1.3 && r < 0.77, `${l.toFixed(2)}, ${r.toFixed(2)}`);
});
test("the road reflects: notes whose echo arrives half a wave late are quieter", () => { // beside a standing car
  const level = (f: number) => { const m = new Mixer(FS), L = new Float32Array(B), R = new Float32Array(B), lay = Array.from({ length: 7 }, () => new Float32Array(B)); m.set({ ...DEFAULT_MIX, listener: "roadside", surroundings: "open", exhaustPos: [[0, -TRACK.start, 1.6]], volume: 0.25 }); let s = 0; // level with the listener
    for (let b = 0; b < 300; b++) { for (let i = 0; i < B; i++) lay[0][i] = Math.sin(2 * Math.PI * f * (b * B + i) / FS); m.process(lay, L, R); if (b > 200) for (const x of L) s += x * x; } return Math.sqrt(s); };
  const more = Math.hypot(5, 3.2) - 5, half = C / (2 * more), whole = C / more; assert.ok(level(half) < 0.35 * level(whole), `${level(half)} against ${level(whole)}`);
});
test("the car comes round again without a click, and a gap in the speed does no harm", () => {
  const { L, y } = pass(60, 200, 9); let wraps = 0, worst = 0; for (let i = 1; i < y.length; i++) if (y[i] < y[i - 1] - 50) wraps++; assert.ok(wraps >= 1); for (let i = 1; i < L.length; i++) { const d = Math.abs(L[i] - L[i - 1]); worst = Math.max(worst, d); } assert.ok(worst < 0.04, `step ${worst}`); assert.ok(L.every(Number.isFinite));
});
test("a real engine drives past: loudest beside the listener", async () => {
  const c = await newCore(), m = new Mixer(FS), L = new Float32Array(B), R = new Float32Array(B); c.load(preset("i4_f20c"), FS, 0); c.control("mode", 3); c.control("ignition", 1); c.control("starter", 1); c.fadeTo(1); m.set({ ...DEFAULT_MIX, listener: "roadside" });
  const best = { p: 0, y: 0 }; let last = 0; for (let b = 0; b < 9 * FS / B; b++) { if (b === Math.floor(2 * FS / B)) c.control("pedal", 1); c.render(B); m.process(c.out.map(x => x.subarray(0, B)), L, R); last = m.track; let e = 0; for (const x of L) e = Math.max(e, Math.abs(x)); if (b > 3 * FS / B && e > best.p) { best.p = e; best.y = m.track; } assert.ok(e <= 0.95); }
  assert.ok(best.y > -12 && best.y < 25, `loudest at ${best.y.toFixed(0)} m`); assert.ok(last > 30, `${last}`);
});
