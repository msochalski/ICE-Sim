// Spec test 12: with noise and variation off, a steady engine is strictly periodic. Everything between the half orders is then aliasing.
import test from "node:test"; import assert from "node:assert/strict";
import { renderLayers, rms, steady } from "../lib.ts"; import { fftPower } from "../bands.ts"; import { Mixer, DEFAULT_MIX } from "../../audio/mixer.ts";
const N = 32768;
export function betweenOrders(x: Float32Array, rpm: number): { all: number; high: number } { // dB relative to the total, and the loudest 1/3 octave in absolute terms
  const P = fftPower(x, N), df = 48000 / N, h = rpm / 120 / df; let on = 0, off = 0, offHigh = 0;
  for (let i = 8; i < P.length; i++) { const d = Math.abs(i / h - Math.round(i / h)) * h; if (d <= 4) on += P[i]; else { off += P[i]; if (i * df > 1000) offHigh += P[i]; } }
  const s = on + off; return { all: 10 * Math.log10(off / s), high: 10 * Math.log10(offHigh / s) };
}
for (const [id, rpm] of [["i4_f20c", 8713], ["v8_cross_ls3", 6431], ["v8_flat_voodoo", 7919], ["i4_f20c", 4327], ["r2_renesis", 7879], ["t1_rotax_max", 13007] /* at many lower speeds its cycles alternate, as in a real two-stroke, so it is not periodic there */] as const)
  test(`${id} at ${rpm} rpm: nothing between the orders`, async t => {
    const c = await steady(id, rpm, 1, { warm: 2 }); for (const i of [1, 5, 11, 25]) c.tune(i, 0); // jet noise, throttle hiss, chain noise, reed chatter
    const x = renderLayers(c, 2.8), L = new Float32Array(x[0].length), R = new Float32Array(x[0].length), m = new Mixer(); m.set({ ...DEFAULT_MIX, surroundings: "open" }); m.process(x, L, R);
    for (const [name, y, lim] of [["exhaust", x[0], -45], ["intake", x[2], -45], ["mechanical", x[3], -30], ["finished mix", L.subarray(48000), -40]] as const) { if (rms(y) < 1e-4) { t.diagnostic(`${name}: silent`); continue; } const v = betweenOrders(y, rpm); t.diagnostic(`${name}: ${v.all.toFixed(1)} dB, above 1 kHz ${v.high.toFixed(1)} dB`); assert.ok(v.all < lim, `${name}: ${v.all.toFixed(1)} dB between the orders`); }
  });
