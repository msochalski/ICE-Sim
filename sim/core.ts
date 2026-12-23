// Thin typed wrapper around core.wasm. Runs in a Worker, in Node and in tests.
import type { EnginePreset } from "../presets/schema.ts";
import { flattenPreset } from "../presets/flatten.ts";
import { chambers } from "../presets/chambers.ts";

export const LAYERS = ["exhaustA", "exhaustB", "intake", "mechanical", "combustion", "turbo"] as const;
export const NLAY = LAYERS.length;
export const MAX_BLOCK = 512;
/** Order of the numbers in the snapshot, identical to the enum in core/api.c. SI units. */
export const SNAP = ["rpm", "cycleRpm", "torque", "power", "imep", "pmep", "fmep", "bmep", "ve", "pmax", "texh", "bsfc", "bte", "map", "fuelRate",
  "resid", "lambda", "angle", "state", "load", "ca50", "boost", "time", "cut",
  "deg", "heat", "spark", "burn", "cam", "plate", // rpm of both compressors, efficiency, kg/s, pressure ratio of the first; drive in W; the rest 0..1, boost in bar
  "boostTarget", "gate", "shaft", "shaft2", "compEff", "compFlow", "compPr", "relief", "drive", "bypass", "on2",
  // knock integral (1 = knock), knocks since the start, timing taken back in degrees, strength of the last one 0..1; temperatures in K; 0 warm..1 cold; mixture correction, lambda control on; heat burning in the exhaust in W,
  // share of the fuel that leaves unburned, flames at the tailpipes 0..1, cycles that did not fire, 1 = pops 2 = anti-lag
  "knockIndex", "knocks", "knockRetard", "knockForce", "coolant", "oil", "metal", "cold", "trim", "lambdaControl", "afterburn", "unburned", "flame", "flame2", "misfires", "stunt",
  // the car: m/s, gear (0 = neutral), clutch 0 open..1 closed, m since it moved off, m/s2, s since then, s to 100 km/h (0 = not reached)
  "speed", "gear", "clutch", "travel", "pull", "runTime", "to100",
  "flap" /* exhaust valve, 0 shut..1 open */, "cylP0"] as const;
export type SnapKey = typeof SNAP[number];
export const SNAP_SIZE = SNAP.length - 1 + 16;
/** Layout of the cycle table in core/api.c. Cylinder rows are 1 degree apart, pipe rows 8 degrees. */
export const TAB = { fields: 6, p: 0, T: 1, burn: 2, burned: 3, flowIn: 4, flowEx: 5, pipeRows: 90, pipeDeg: 8, maxCells: 2048 } as const;
/** cyl[(deg * nc + cylinder) * TAB.fields + field], pipe[row * cells + cell], vol[row * nv + volume] with volume 0 = plenum. Row = global crank angle. */
export interface CycleTable { nc: number; cells: number; nv: number; cyl: Float32Array; pipe: Float32Array; vol: Float32Array; start: number[]; count: number[]; /** two-stroke: rows of the crankcase, with p, T, reed opening as burn, exhaust valve as burned, flow through the reed as flowIn */ under?: Float32Array }
export const CTRL = { ignition: 0, starter: 1, mode: 2, variation: 3, pedal: 4, target: 5, managed: 6, relief: 7, fixedBoost: 8, quick: 9,
  knock: 10, limiter: 11, pops: 12, antilag: 13, advance: 14, launch: 15, warmRate: 16, temperature: 17, octane: 18, lhv: 19, stoich: 20, latent: 21, metal: 22, pilot: 23, gear: 24, autoShift: 25, brake: 26, slope: 27, flap: 28 } as const;
export type CtrlKey = keyof typeof CTRL;
export type Settings = Partial<Record<CtrlKey, number>>;
export const STATE = ["Off", "Running down", "Cranking", "Running", "Stalled"];

type Exports = {
  memory: WebAssembly.Memory; cfg_buffer(): number; layers(): number; snapshot(): number;
  layer_count(): number; layer_stride(): number; snapshot_size(): number;
  load(n: number, fs: number, quality: number, keep: number): number; control(id: number, x: number): void; set_speed(rpm: number): void; tune(i: number, v: number): void; tuned(i: number): number;
  cycle_table(): number; pipe_table(): number; volume_table(): number; cells(): number; pipe_start(i: number): number; pipe_cells(i: number): number;
  cyl_volume(deg: number): number; lift(deg: number, exhaust: number, cam: number): number; mark(): void; average(): void; fill_plenum(): void;
  set_fade(to: number, now: number): void; get_fade(): number; render(n: number): void;
};
const BENCH_METAL = 850; // K, exhaust of an engine at full load for a while, T_METAL in core/heat.h
const SPEED = SNAP.indexOf("speed");
export class Core {
  /** One view per sound layer, valid for the first n samples after render(n). Pascal at 1 m. */
  readonly layers: Float32Array[]; /** the layers and the speed of the car, for the mixer */ readonly out: Float32Array[]; private v = 0; readonly snapshot: Float64Array;
  private x: Exports; private cylinders = 0; private groups = 0; private two = false; private volumes = 0; private pipes: number[] = [];
  /** pipe cells of the loaded engine */ get cells() { return this.x.cells(); }
  private constructor(x: Exports) {
    this.x = x; const b = x.memory.buffer, p = x.layers(), st = x.layer_stride();
    if (x.layer_count() !== NLAY || st !== MAX_BLOCK || x.snapshot_size() !== SNAP_SIZE) throw new Error("core.wasm does not match sim/core.ts, rebuild it");
    this.layers = Array.from({ length: NLAY }, (_, i) => new Float32Array(b, p + 4 * st * i, st)); this.out = [...this.layers, new Float32Array(MAX_BLOCK)];
    this.snapshot = new Float64Array(b, x.snapshot(), SNAP_SIZE);
  }
  static async create(wasm: BufferSource): Promise<Core> {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    return new Core(instance.exports as unknown as Exports);
  }
  /** quality -1 = 24 kHz with 85 mm cells for slow devices, a third of the work, 0 = 48 kHz with 50 mm cells, 1 = 96 kHz with 25 mm cells */
  load(p: EnginePreset, sampleRate: number, quality = 0, keepRunning = false) {
    const f = flattenPreset(p); new Float64Array(this.x.memory.buffer, this.x.cfg_buffer(), f.length).set(f);
    const e = this.x.load(f.length, sampleRate, quality, +keepRunning); if (e) throw new Error(`core rejected preset ${p.id}, code ${e}`);
    this.cylinders = chambers(p).length; this.groups = p.cylinders.length; this.two = p.kind === "piston2"; this.volumes = 1 + p.exhaust.filter(q => q.type === "volume" || q.type === "catalyst").length; this.pipes = new Array(2 * this.groups + p.exhaust.filter(q => q.type === "pipe").length).fill(0);
  }
  control(k: CtrlKey, v: number) { this.x.control(CTRL[k], v); }
  setSpeed(rpm: number) { this.x.set_speed(rpm); }
  /** Changes one constant of the table at the top of core/sound.c, by position. Only for tuning. */
  tune(i: number, v: number) { this.x.tune(i, v); }
  tuned(i: number) { return this.x.tuned(i); }
  /** Copy of the last full cycle. */
  table(): CycleTable {
    const b = this.x.memory.buffer, nc = this.cylinders, nv = this.volumes, cells = this.x.cells(), cyl = new Float32Array(720 * nc * TAB.fields), pipe = new Float32Array(TAB.pipeRows * cells), vol = new Float32Array(TAB.pipeRows * nv);
    for (let r = 0; r < 720; r++) cyl.set(new Float32Array(b, this.x.cycle_table() + 4 * r * 16 * TAB.fields, nc * TAB.fields), r * nc * TAB.fields);
    for (let r = 0; r < TAB.pipeRows; r++) { pipe.set(new Float32Array(b, this.x.pipe_table() + 4 * r * TAB.maxCells, cells), r * cells); vol.set(new Float32Array(b, this.x.volume_table() + 4 * r * 16, nv), r * nv); }
    const under = this.two ? new Float32Array(720 * TAB.fields) : undefined; if (under) for (let r = 0; r < 720; r++) under.set(new Float32Array(b, this.x.cycle_table() + 4 * (r * 16 + nc) * TAB.fields, TAB.fields), r * TAB.fields);
    return { ...(under ? { under } : {}), nc, cells, nv, cyl, pipe, vol, start: this.pipes.map((_, i) => this.x.pipe_start(i)), count: this.pipes.map((_, i) => this.x.pipe_cells(i)) };
  }
  volume(deg: number) { return this.x.cyl_volume(deg); }
  lift(deg: number, exhaust: boolean, cam = 0) { return this.x.lift(deg, +exhaust, cam); }
  /** Steady full load average like the reference bench: load(), then bench(). Ends with the result in the snapshot. */
  bench(rpm: number, pedal: number, rate: number, cycles = 8, fixedBoost = false, knock = 0) { // fixedBoost: like engine_ref.c, the boost is set from outside. knock 0 = the reference bench knows no knock, 2 = with knock control
    this.control("knock", knock);     this.control("fixedBoost", +fixedBoost); this.control("quick", 1); this.control("managed", +this.two); if (this.two) { // the reference takes the fuel as a set value, but in a two-stroke part of it escapes unburned
      this.control("warmRate", 0); this.control("metal", BENCH_METAL); } this.control("variation", 0); this.control("mode", 2); this.control("target", rpm); this.control("pedal", pedal); this.control("ignition", 1); this.setSpeed(rpm); this.x.fill_plenum(); this.fadeTo(1, true);
    const run = (s: number) => { for (let n = Math.round(s * rate); n > 0; n -= MAX_BLOCK) this.render(Math.min(n, MAX_BLOCK)); };
    run(Math.max(30, rpm / 60 * 1.2) * 120 / rpm);
    for (let i = 0, w = this.get("shaft"); i < 12 && !fixedBoost && w > 0; i++) { run(960 / rpm); const v = this.get("shaft"); if (Math.abs(v / w - 1) < 0.003) break; w = v; } // a turbo at low engine speed needs longer to settle
    if (knock) run(20 * 120 / rpm + 1); this.control("quick", 0); this.x.mark(); run(cycles * 120 / rpm); this.x.average(); this.render(0);
  }
  fadeTo(v: 0 | 1, now = false) { this.x.set_fade(v, +now); }
  get fade() { return this.x.get_fade(); }
  render(n: number) { this.x.render(n); const v = this.snapshot[SPEED], s = this.out[NLAY], d = (v - this.v) / n; for (let i = 0; i < n; i++) s[i] = this.v + d * (i + 1); this.v = v; }
  get(k: SnapKey) { return this.snapshot[SNAP.indexOf(k)]; }
}
