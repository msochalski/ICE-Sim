// A-weighted sound level of all layers together at 1 m, averaged over about 0.4 s (spec 9). A-weighting follows how loud people hear low and high tones.
const REF = 2e-5; // Pa, 0 dB
export class SoundLevel {
  private z = new Float64Array(12); private mean = 0; private readonly k: { a: number; b: number; hp: boolean }[]; private readonly slow: number;
  constructor(fs: number) { // poles of IEC 61672 as first order sections, bilinear transform
    this.k = ([[20.6, true], [20.6, true], [107.7, true], [737.9, true], [12194, false], [12194, false]] as const).map(([f, hp]) => { const t = Math.tan(Math.PI * f / fs); return { a: (t - 1) / (t + 1), b: hp ? 1 / (1 + t) : t / (1 + t), hp }; }); this.slow = 1 / (0.4 * fs);
  }
  add(layers: Float32Array[], n: number) {
    const z = this.z; for (let i = 0; i < n; i++) { let v = 0; for (const l of layers) v += l[i]; for (let j = 0; j < 6; j++) { const q = this.k[j], o = q.b * (q.hp ? v - z[2 * j] : v + z[2 * j]) - q.a * z[2 * j + 1]; z[2 * j] = v; z[2 * j + 1] = o; v = o; } v *= 1.2589; this.mean += (v * v - this.mean) * this.slow; }
    if (!(this.mean < 1e12)) { this.mean = 0; z.fill(0); }
  }
  get dB() { return this.mean > 1e-12 ? 10 * Math.log10(this.mean / (REF * REF)) : 0; }
}
