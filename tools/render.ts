// Renders one engine through the same mixer as the app into a stereo WAV.
// node tools/render.ts <preset id or engine file> <out.wav> [listener] [surroundings] [show | pull | idle]
import { readFileSync } from "node:fs";
import { newCore, preset, writeWav } from "./lib.ts"; import { DEFAULT_MIX, type Listener, type Surroundings } from "../audio/mixer.ts"; import { renderTake, type Take } from "../sim/take.ts"; import { read } from "../presets/saved.ts";
const [, , id, out, listener = "behind", surroundings = "street", take = "show"] = process.argv; if (!id || !out) { console.error("node tools/render.ts <preset id or engine file> <out.wav> [listener] [surroundings] [show | pull | idle]"); process.exit(1); }
const own = id.endsWith(".json") ? read(readFileSync(id, "utf8")) : null; if (own && "error" in own) { console.error(own.error); process.exit(1); } const p = own ? own.engine.preset : preset(id);
const mix = { ...DEFAULT_MIX, volume: 0.7, listener: listener as Listener, surroundings: surroundings as Surroundings, exhaustPos: p.exhaust.flatMap(e => (e.type === "outlet" ? [e.position] : [])), intakePos: p.intake.position };
const r = renderTake(await newCore(), { preset: p, take: take as Take, mix, tuning: {}, settings: {}, quality: 0 }); let sum = 0; for (const x of [r.left, r.right]) for (const v of x) sum += v * v; writeWav(out, [r.left, r.right], r.fs); console.log(`${p.name}: ${out}, level ${(10 * Math.log10(sum / (2 * r.left.length))).toFixed(1)} dBFS`);
