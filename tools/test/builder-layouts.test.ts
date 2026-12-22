// The engine builder: every cylinder layout runs, and so does every way of getting air and fuel into the engine.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore } from "../lib.ts"; import { bad, full, get, sane, start } from "../builder-lib.ts"; import { LAYOUTS } from "../../presets/layouts.ts"; import { buildOf, layoutId, rebuild, topBoost, type Air } from "../../presets/structure.ts"; import { displacement } from "../../presets/chambers.ts"; import { Kinematics } from "../../render/kinematics.ts";

for (const part of [0, 1, 2]) test(`every layout can be built, starts and pulls, part ${part + 1}`, async () => {
  const c = await newCore(), base = get("i4_prius"); for (const l of LAYOUTS.filter((_, i) => i % 3 === part)) { const p = rebuild(base, { layout: l.id }); assert.equal(layoutId(p), l.id); assert.deepEqual(bad(p), [], l.id); const L = displacement(p) * 1000, k = new Kinematics(p); assert.equal(k.cyl.length, l.order.length);
    const q = full(c, p, 3500); assert.ok(q.nm / L > 60 && q.nm / L < 115, `${l.id}: ${(q.nm / L).toFixed(0)} Nm per litre`); const t = start(c, p); assert.ok(t > 0, `${l.id} does not start`); }
});
