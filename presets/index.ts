import type { EnginePreset } from "./schema.ts";
import f20c from "./i4_f20c.json" with { type: "json" };
import b48a from "./i4_b48_20i.json" with { type: "json" };
import b48b from "./i4_b48_30i.json" with { type: "json" };
import b48c from "./i4_b48_35i.json" with { type: "json" };
import prius from "./i4_prius.json" with { type: "json" };
import lfa from "./v10_lfa.json" with { type: "json" };
import diesel from "./i4_diesel.json" with { type: "json" };
import eco from "./i3_ecoboost.json" with { type: "json" };
import tfsi from "./i5_audi_tfsi.json" with { type: "json" };
import jz from "./i6_turbo_2jz.json" with { type: "json" };
import vq from "./v6_vq35.json" with { type: "json" };
import ls3 from "./v8_cross_ls3.json" with { type: "json" };
import voodoo from "./v8_flat_voodoo.json" with { type: "json" };
import s85 from "./v10_s85.json" with { type: "json" };
import s70 from "./v12_s70.json" with { type: "json" };
import ej from "./flat4_ej257.json" with { type: "json" };
import gt3 from "./flat6_gt3.json" with { type: "json" };
import cp2 from "./i2_cp2.json" with { type: "json" };
import harley from "./v2_twincam96.json" with { type: "json" };
import hellcat from "./v8_hellcat.json" with { type: "json" };
import lt4 from "./v8_lt4.json" with { type: "json" };
import h2 from "./i4_ninja_h2.json" with { type: "json" };
import twin from "./i4_tsi_twin.json" with { type: "json" };
import d13k from "./i6_d13k.json" with { type: "json" };
import renesis from "./r2_renesis.json" with { type: "json" };
import rotax from "./t1_rotax_max.json" with { type: "json" };
import { CARS } from "./cars.ts";
const list = (...p: unknown[]) => (p as EnginePreset[]).map(q => ({ ...q, vehicle: CARS[q.id] }));
/** Groups for the engine menu. The first engine of the first group is shown at the start. */
export const GROUPS: { name: string; presets: EnginePreset[] }[] = [
  { name: "Inline", presets: list(f20c, b48a, b48b, b48c, prius, diesel, eco, tfsi, jz, d13k) },
  { name: "V engines", presets: list(vq, ls3, voodoo, s85, lfa, s70) },
  { name: "Flat engines", presets: list(ej, gt3) },
  { name: "Supercharged", presets: list(hellcat, lt4, twin) },
  { name: "Rotary and two-stroke", presets: list(renesis, rotax) },
  { name: "Motorcycles", presets: list(cp2, harley, h2) },
];
export const PRESETS: EnginePreset[] = GROUPS.flatMap(g => g.presets);
