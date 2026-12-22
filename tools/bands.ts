// Octave-band levels (dB at 1 m) of the exhaust, showing what each added mechanism contributes.
// node tools/bands.ts <preset> <rpm> <pedal>
import { renderLayers, steady, db } from "./lib.ts";
export function fftPower(x: Float32Array, N = 8192): Float64Array { // averaged power spectrum, Hann window
  const P = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N); let k = 0;
  for (let s = 0; s + N <= x.length; s += N / 2, k++) {
    for (let i = 0; i < N; i++) { re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
    for (let L = 2; L <= N; L <<= 1) { const a = -2 * Math.PI / L, wr = Math.cos(a), wi = Math.sin(a);
      for (let i = 0; i < N; i += L) { let cr = 1, ci = 0; for (let j = 0; j < L / 2; j++) { const u = i + j, v = u + L / 2, tr = re[v] * cr - im[v] * ci, ti = re[v] * ci + im[v] * cr;
        re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti; const c = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = c; } } }
    for (let i = 0; i < N / 2; i++) P[i] += (re[i] ** 2 + im[i] ** 2) * 2 / (N * N * 0.375);
  }
  for (let i = 0; i < N / 2; i++) P[i] /= k; return P;
}
const C = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export function octaves(x: Float32Array, fs = 48000): number[] {
  const P = fftPower(x), df = fs / 8192; return C.map(c => { let s = 0; for (let i = Math.ceil(c / 1.4142 / df); i < Math.min(P.length, c * 1.4142 / df); i++) s += P[i]; return 10 * Math.log10(s + 1e-20) + 94; });
}
if (process.argv[1]?.endsWith("bands.ts")) {
  const [, , id, rpm, ped] = process.argv, row = (n: string, x: Float32Array) => console.log(n.padEnd(12), octaves(x).map(v => v.toFixed(0).padStart(5)).join(""));
  let head = `${id} ${rpm} rpm pedal ${ped}\n` + "Hz".padEnd(12) + C.map(c => String(c).padStart(5)).join(""); console.log(head);
  const set = async (off: number[]) => { const c = await steady(id, +rpm, +ped, { variation: true, warm: 1 }); for (const i of off) c.tune(i, 0); return renderLayers(c, 1.5); };
  const all = await set([]); row("plain pipe", (await set([1, 4, 13]))[0]); row("+through", (await set([1, 4]))[0]); row("+jet", (await set([4]))[0]); row("+shell", all[0]);
  row("intake", all[2]); row("mechanical", all[3]); row("combustion", all[4]);
}
