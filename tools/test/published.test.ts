// Every engine preset against its own published torque and power, at the live detail level. The spec's five engines are checked against the reference kernel in core/test instead.
import test from "node:test"; import assert from "node:assert/strict";
import { SPECS } from "../../presets/specs.ts"; import { SPECIAL } from "../../presets/special.ts"; import { PRESETS } from "../../presets/index.ts"; import { validatePreset } from "../../presets/schema.ts"; import { newCore } from "../lib.ts"; import { targets, torqueAt } from "../../sim/match.ts";
const c = newCore();
test("every preset is valid and names its source", () => { for (const p of PRESETS) { assert.deepEqual(validatePreset(p).errors, [], p.id); assert.ok((p.reference.source ?? "").length > 20, p.id); } });
for (const s of [...SPECS, ...SPECIAL.map(f => f())]) test(`${s.id} gives its published torque and power within 4%`, async t => { const core = await c, p = PRESETS.find(q => q.id === s.id)!, out: string[] = []; let worst = 0;
  for (const [rpm, want] of targets(p)) { const e = torqueAt(core, p, rpm) / want - 1; worst = Math.max(worst, Math.abs(e)); out.push(`${rpm} rpm ${(e * 100).toFixed(1)}%`); } t.diagnostic(out.join(", ")); assert.ok(worst < 0.04, out.join(", ")); });
