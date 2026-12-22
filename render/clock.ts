// Keeps the picture in step with the sound (spec 8.5). The physics runs ahead of the loudspeaker by the sound that is still in the buffers,
// so the crank angle to draw is the one the listener hears now, not the newest one.
export interface Sample { deg: number /* crank travel in the newest physics sample */; at: number /* ms, when it was written */; ahead: number /* s of sound buffered at that moment */; rpm: number }
export class EngineClock {
  /** extra delay of the sound output in s: AudioContext.outputLatency */ latency = 0;
  private deg = 0; private last = 0; private has = false; private rate = 0;
  reset() { this.has = false; }
  /** Crank angle that is audible at time now (ms). Call once per frame. */
  audible(s: Sample, now: number): number {
    const w = s.rpm * 6, want = s.deg + w * ((now - s.at) / 1000 - s.ahead - this.latency), dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000)); this.last = now;
    if (!this.has) { this.has = true; this.rate = w; return this.deg = want; }
    this.rate += (w - this.rate) * Math.min(1, dt * 20); const next = this.deg + this.rate * dt, err = want - next; // run on at the engine's speed and correct gently, so that jitter between threads is not visible
    const lim = Math.max(60, Math.abs(w) * 0.05); this.deg = Math.abs(err) > lim ? want : next + err * Math.min(1, dt * 10); if (w === 0 && Math.abs(err) < 0.01) this.deg = want; return this.deg;
  }
}
