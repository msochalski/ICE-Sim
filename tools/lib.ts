// Shared by the offline tools and tests: load the WASM core in Node, render layers, write WAV files.
import { readFileSync, writeFileSync } from "node:fs";
import { Core, NLAY, MAX_BLOCK } from "../sim/core.ts";
import { PRESETS } from "../presets/index.ts";
export const newCore = () => Core.create(readFileSync(new URL("../sim/core.wasm", import.meta.url)));
export const preset = (id: string) => { const p = PRESETS.find(q => q.id === id); if (!p) throw new Error(`no preset ${id}`); return p; };
/** Renders seconds of all layers. onBlock runs before each block of 128 samples. */
export function renderLayers(c: Core, seconds: number, fs = 48000, onBlock?: (t: number) => void): Float32Array[] {
  const n = Math.round(seconds * fs), out = Array.from({ length: NLAY }, () => new Float32Array(n)), B = 128;
  for (let i = 0; i < n; i += B) { onBlock?.(i / fs); const m = Math.min(B, n - i, MAX_BLOCK); c.render(m); for (let l = 0; l < NLAY; l++) out[l].set(c.layers[l].subarray(0, m), i); }
  return out;
}
/** A core at a steady speed on the dyno without random variation unless asked for. */
export async function steady(id: string, rpm: number, pedal = 1, opt: { variation?: boolean; quality?: number; warm?: number; fixed?: boolean } = {}) {
  const c = await newCore(); c.load(preset(id), 48000, opt.quality ?? 0);
  c.control("warmRate", 0); c.control("metal", 850); // the metal stays at full load temperature, a steady sound must not drift
  c.control("variation", +(opt.variation ?? false)); c.control("mode", opt.fixed === false ? 1 : 2); c.control("target", rpm);
  c.control("ignition", 1); c.control("pedal", pedal); c.setSpeed(rpm); c.fadeTo(1, true);
  for (let t = 0; t < (opt.warm ?? 1.5) * 48000; t += 480) c.render(480);
  return c;
}
export function writeWav(path: string, ch: Float32Array[], fs = 48000) {
  const n = ch[0].length, nc = ch.length, b = Buffer.alloc(44 + 2 * n * nc);
  b.write("RIFF", 0); b.writeUInt32LE(36 + 2 * n * nc, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(nc, 22);
  b.writeUInt32LE(fs, 24); b.writeUInt32LE(fs * 2 * nc, 28); b.writeUInt16LE(2 * nc, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(2 * n * nc, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(ch[c][i] * 32767))), 44 + 2 * (i * nc + c));
  writeFileSync(path, b);
}
export const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));
export const rms = (x: ArrayLike<number>) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / x.length); };
/** A-weighting as three cascaded biquad-like sections (IEC 61672 poles, bilinear transform at 48 kHz). */
export function aWeight(x: ArrayLike<number>, fs = 48000): Float32Array {
  const y = Float32Array.from(x), one = (f: number, hp: boolean) => { const k = Math.tan(Math.PI * f / fs), a = (k - 1) / (k + 1), b = hp ? 1 / (1 + k) : k / (1 + k); let x1 = 0, y1 = 0;
    for (let i = 0; i < y.length; i++) { const v = y[i], o = b * (hp ? v - x1 : v + x1) - a * y1; x1 = v; y1 = o; y[i] = o; } };
  one(20.6, true); one(20.6, true); one(107.7, true); one(737.9, true); one(12194, false); one(12194, false);
  for (let i = 0; i < y.length; i++) y[i] *= 1.2589; return y;
}
