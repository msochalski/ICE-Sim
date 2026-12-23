// The part of the audio thread that is plain code: takes frames from the ring, survives gaps without clicks, mixes.
import { Mixer } from "./mixer.ts";
import { NLAY } from "../sim/core.ts";
import { RING, RLAY, ringRead } from "./ring.ts";
const READY = 1536; // frames, 32 ms. The first sound waits until there is a reserve
export class Player {
  readonly mixer: Mixer; underruns = 0; started = false;
  private lay = Array.from({ length: RLAY }, () => new Float32Array(1024)); private last = new Float32Array(NLAY); private gain = 0; private speed = 0;
  constructor(fs: number) { this.mixer = new Mixer(fs); }
  /** Plays n frames, returns how many were taken from the ring. During a gap the last value fades out, and the sound fades back in afterwards. */
  play(data: Float32Array, read: number, available: number, L: Float32Array, R: Float32Array): number {
    if (!this.started && available < READY) available = 0; const n = L.length, take = Math.min(n, Math.max(0, available));
    if (take > 0) { ringRead(data, read, this.lay, take); this.started = true; }
    if (this.started && take < n) this.underruns++;
    for (let l = 0; l < NLAY; l++) {
      const y = this.lay[l]; let g = this.gain, v = this.last[l];
      for (let i = 0; i < take; i++) { g = Math.min(1, g + 1 / 480); v = y[i] = y[i] * g + v * (1 - g) * (g < 1 ? 0.99 : 0); }
      for (let i = take; i < n; i++) { g = 0; v *= 0.985; y[i] = v; }
      this.last[l] = v; if (l === NLAY - 1) this.gain = g;
    }
    const v = this.lay[NLAY]; for (let i = take; i < n; i++) v[i] = this.speed; this.speed = v[n - 1]; // the car keeps rolling during a gap
    this.mixer.process(this.lay, L, R, n); return take;
  }
}
export { RING };
