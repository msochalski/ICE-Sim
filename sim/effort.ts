// How much work an engine is, before it runs. Measured over the presets, the computing time per step grows with the number of pipe cells plus a fixed part for the rest.
import type { EnginePreset } from "../presets/schema.ts";
const REST = 66; // cells that cost as much as cylinders, turbo, sound and everything else that is there in any engine
/** Steps per sound sample, as in core/api.c. */
const steps = (p: EnginePreset, level: number) => (p.kind === "piston2" ? (level < 0 ? 2 : 3) : level < 0 ? 0.5 : level > 0 ? 2 : 1);
export const effort = (p: EnginePreset, level: number, cells: number) => steps(p, level) * (REST + cells);
/** Learns from the running engine how fast this device is, and tells the load of another one. */
export class Forecast {
  /** share of a processor core per unit of effort */ unit = 0;
  learn(load: number, work: number) { if (load > 0.005 && work > 0) { const u = load / work; this.unit = this.unit ? this.unit + (u - this.unit) * (u > this.unit ? 0.4 : 0.1) : u; } }
  load(work: number) { return this.unit * work; }
}
