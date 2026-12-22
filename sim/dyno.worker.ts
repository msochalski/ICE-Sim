import { Core } from "./core.ts"; import { wasmBytes } from "./wasm.ts"; import { DYNO_RATE, type DynoPoint } from "./dyno.point.ts"; import type { EnginePreset } from "../presets/schema.ts";
let core: Promise<Core> | null = null;
self.onmessage = async (e: MessageEvent<{ preset: EnginePreset; rpm: number; quality: number }>) => {
  core ??= Core.create(wasmBytes()); const c = await core, { preset, rpm, quality } = e.data; c.load(preset, DYNO_RATE, quality); c.bench(rpm, 1, DYNO_RATE);
  postMessage({ rpm, torque: c.get("torque"), power: c.get("power"), ve: c.get("ve"), pmax: c.get("pmax"), bsfc: c.get("bsfc"), boost: c.get("boost"), texh: c.get("texh") } satisfies DynoPoint);
};
