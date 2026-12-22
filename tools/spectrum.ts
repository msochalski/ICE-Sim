// Engine-order analysis. Library functions plus a small command line:
// node tools/spectrum.ts file.wav rpm      prints the strongest engine orders
import { readFileSync } from "node:fs";
/** Amplitude at one frequency with a Hann window (exact frequency, no bins). */
export function goertzel(x: ArrayLike<number>, f: number, fs: number, from = 0, n = x.length): number {
  let re = 0, im = 0; const w = 2 * Math.PI * f / fs, cw = Math.cos(w), sw = Math.sin(w); let c = 1, s = 0;
  const hw = 2 * Math.PI / n, chw = Math.cos(hw), shw = Math.sin(hw); let hc = 1, hs = 0;
  for (let i = 0; i < n; i++) {
    const v = x[from + i] * (0.5 - 0.5 * hc); re += v * c; im -= v * s;
    const c2 = c * cw - s * sw; s = s * cw + c * sw; c = c2; const h2 = hc * chw - hs * shw; hs = hs * chw + hc * shw; hc = h2;
  }
  return 4 * Math.hypot(re, im) / n; // peak amplitude of the sine
}
export type Order = { order: number; amp: number };
export function orders(x: ArrayLike<number>, rpm: number, fs: number, maxOrder = 16): Order[] {
  const out: Order[] = [];
  for (let o = 0.5; o <= maxOrder; o += 0.5) out.push({ order: o, amp: goertzel(x, o * rpm / 60, fs) });
  return out.sort((a, b) => b.amp - a.amp);
}
export function readWav(path: string): { fs: number; ch: Float32Array[] } {
  const b = readFileSync(path), fs = b.readUInt32LE(24), nc = b.readUInt16LE(22), n = b.readUInt32LE(40) / 2 / nc;
  const ch = Array.from({ length: nc }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) ch[c][i] = b.readInt16LE(44 + 2 * (i * nc + c)) / 32768;
  return { fs, ch };
}
if (process.argv[1]?.endsWith("spectrum.ts")) {
  const { fs, ch } = readWav(process.argv[2]), rpm = +process.argv[3], o = orders(ch[0], rpm, fs);
  console.log(o.slice(0, 8).map(q => `${q.order} (${(20 * Math.log10(q.amp / o[0].amp)).toFixed(0)} dB)`).join(", "));
}
