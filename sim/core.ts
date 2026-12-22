// Thin typed wrapper around core.wasm. Runs in a Worker, in Node and in tests.
import type { EnginePreset } from "../presets/schema.ts";
import { flattenPreset } from "../presets/flatten.ts";

export const LAYERS = ["exhaustA", "exhaustB", "intake", "mechanical", "combustion", "turbo"] as const;
export const NLAY = LAYERS.length;
export const MAX_BLOCK = 512;
/** Order of the numbers in the snapshot, identical to the enum in core/api.c. SI units. */
export const SNAP = ["rpm", "cycleRpm", "torque", "power", "imep", "pmep", "fmep", "bmep", "ve", "pmax", "texh", "bsfc", "bte", "map", "fuelRate",
  "resid", "lambda", "angle", "state", "load", "ca50", "boost", "time", "cut", "cylP0"] as const;
export type SnapKey = typeof SNAP[number];
export const SNAP_SIZE = SNAP.length - 1 + 16;
export const CTRL = { ignition: 0, starter: 1, mode: 2, variation: 3, pedal: 4, target: 5, managed: 6 } as const;
export type CtrlKey = keyof typeof CTRL;
export const STATE = ["Off", "Running down", "Cranking", "Running", "Stalled"];

type Exports = {
  memory: WebAssembly.Memory; cfg_buffer(): number; layers(): number; snapshot(): number;
  layer_count(): number; layer_stride(): number; snapshot_size(): number;
  load(n: number, fs: number, quality: number, keep: number): number; control(id: number, x: number): void; set_speed(rpm: number): void; tune(i: number, v: number): void; tuned(i: number): number;
  set_fade(to: number, now: number): void; get_fade(): number; render(n: number): void;
};
export class Core {
  /** One view per sound layer, valid for the first n samples after render(n). Pascal at 1 m. */
  readonly layers: Float32Array[]; readonly snapshot: Float64Array;
  private x: Exports;
  private constructor(x: Exports) {
    this.x = x; const b = x.memory.buffer, p = x.layers(), st = x.layer_stride();
    if (x.layer_count() !== NLAY || st !== MAX_BLOCK || x.snapshot_size() !== SNAP_SIZE) throw new Error("core.wasm does not match sim/core.ts, rebuild it");
    this.layers = Array.from({ length: NLAY }, (_, i) => new Float32Array(b, p + 4 * st * i, st));
    this.snapshot = new Float64Array(b, x.snapshot(), SNAP_SIZE);
  }
  static async create(wasm: BufferSource): Promise<Core> {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    return new Core(instance.exports as unknown as Exports);
  }
  /** quality -1 = 48 kHz with 85 mm cells for slow devices, 0 = 48 kHz with 50 mm cells, 1 = 96 kHz with 25 mm cells */
  load(p: EnginePreset, sampleRate: number, quality = 0, keepRunning = false) {
    const f = flattenPreset(p); new Float64Array(this.x.memory.buffer, this.x.cfg_buffer(), f.length).set(f);
    const e = this.x.load(f.length, sampleRate, quality, +keepRunning); if (e) throw new Error(`core rejected preset ${p.id}, code ${e}`);
  }
  control(k: CtrlKey, v: number) { this.x.control(CTRL[k], v); }
  setSpeed(rpm: number) { this.x.set_speed(rpm); }
  /** Changes one constant of the table at the top of core/sound.c, by position. Only for tuning. */
  tune(i: number, v: number) { this.x.tune(i, v); }
  tuned(i: number) { return this.x.tuned(i); }
  fadeTo(v: 0 | 1, now = false) { this.x.set_fade(v, +now); }
  get fade() { return this.x.get_fade(); }
  render(n: number) { this.x.render(n); }
  get(k: SnapKey) { return this.snapshot[SNAP.indexOf(k)]; }
}
