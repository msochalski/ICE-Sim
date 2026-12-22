import type { EnginePreset } from "./schema.ts";
import f20c from "./i4_f20c.json" with { type: "json" };
import ls3 from "./v8_cross_ls3.json" with { type: "json" };
import voodoo from "./v8_flat_voodoo.json" with { type: "json" };
import jz from "./i6_turbo_2jz.json" with { type: "json" };
import diesel from "./i4_diesel.json" with { type: "json" };
export const PRESETS = [f20c, ls3, voodoo, jz, diesel] as unknown as EnginePreset[];
