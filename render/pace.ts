// How much the picture may cost: fewer blur samples first, then fewer pixels (spec 8.4). Plain code without a screen, so it can be tested.
export interface Step { samples: number; /** share of the full pixel density */ pixels: number }
/** From full quality down. */
export const STEPS: readonly Step[] = [{ samples: 8, pixels: 1 }, { samples: 4, pixels: 1 }, { samples: 2, pixels: 1 }, { samples: 1, pixels: 1 }, { samples: 1, pixels: 0.8 }, { samples: 1, pixels: 0.64 }, { samples: 1, pixels: 0.5 }];
const WINDOW = 500, GOAL = 52 /* pictures per second that count as smooth on a 60 Hz screen */, GAIN = 1.12 /* less than this gained by all steps together: something else sets the speed */, CAPPED = 24 /* slower than this no screen runs by choice */;
export class Pacer {
  at: number; fps = 60; private time = 0; private frames = 0; private good = 0; private wait = 4000; private raised = false; private from = -1; private before = 0; private goal = GOAL; private recheck = 0;
  constructor(start = 0) { this.at = start; }
  get step(): Step { return STEPS[this.at]; }
  /** Call for every picture drawn, with the ms since the last one. */
  frame(dt: number) {
    if (dt <= 0 || dt > 1000) { this.time = this.frames = 0; return; } this.time += dt; this.frames++; if (this.time < WINDOW) return;
    const f = this.fps = this.frames / this.time * 1000; const span = this.time; this.time = this.frames = 0;
    if (this.goal < GOAL && (this.recheck += span) > 60000) { this.recheck = 0; this.goal = GOAL; this.from = -1; }
    if (f < this.goal) {
      this.good = 0; if (this.raised) this.wait = Math.min(120000, this.wait * 2); this.raised = false; if (this.from < 0) { this.from = this.at; this.before = f; }
      if (this.at < STEPS.length - 1) this.at++;
      else if (f > CAPPED && f < this.before * GAIN) { this.goal = f * 0.85; this.recheck = 0; this.at = this.from; this.from = -1; } // drawing less did not help, so the screen or the browser sets the speed: back to the better picture
    } else { this.raised = this.raised && this.good < 2000; this.good += span; if (this.good >= 2000) this.from = -1; if (this.good >= this.wait && this.at > 0) { this.good = 0; this.at--; this.raised = true; } }
  }
  /** The sound had a gap: draw much less at once. */
  relieve() { this.at = Math.min(STEPS.length - 1, Math.max(3, this.at + 1)); this.good = 0; this.wait = Math.max(this.wait, 10000); this.time = this.frames = 0; }
}
