// Writes build/presets/<id>.txt (one number per line) so the native tests use the same presets as the app.
import { mkdirSync, writeFileSync } from "node:fs";
import { PRESETS } from "../presets/index.ts";
import { flattenPreset } from "../presets/flatten.ts";
const dir = new URL("../build/presets/", import.meta.url);
mkdirSync(dir, { recursive: true });
for (const p of PRESETS) writeFileSync(new URL(`${p.id}.txt`, dir), Array.from(flattenPreset(p), String).join("\n") + "\n");
