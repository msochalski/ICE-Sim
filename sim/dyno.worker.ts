import { Core, type CtrlKey, type Settings } from "./core.ts"; import { wasmBytes } from "./wasm.ts"; import { DYNO_RATE, type DynoPoint } from "./dyno.point.ts"; import type { EnginePreset } from "../presets/schema.ts";
let core: Promise<Core> | null = null;
self.onmessage = async (e: MessageEvent<{ preset: EnginePreset; rpm: number; quality: number; settings: Settings }>) => {
  core ??= Core.create(wasmBytes()); const c = await core, { preset, rpm, quality, settings } = e.data; c.load(preset, DYNO_RATE, quality); for (const k in settings) c.control(k as CtrlKey, settings[k as CtrlKey]!); c.bench(rpm, 1, DYNO_RATE, 8, false, preset.ignition === "ci" ? 0 : 2); // always with knock control
  postMessage({ rpm, torque: c.get("torque"), power: c.get("power"), ve: c.get("ve"), pmax: c.get("pmax"), bsfc: c.get("bsfc"), boost: c.get("boost"), texh: c.get("texh"), retard: c.get("knockRetard") } satisfies DynoPoint);
};
