// The engine builder finds an engine for the torque and power a user asks for, and says so when it cannot.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore } from "../lib.ts"; import { get, bad } from "../builder-lib.ts"; import { reach, torqueAt } from "../../sim/match.ts";
test("a B48 20i with a stronger tune gives its 320 Nm and 145 kW", async () => {
  const c = await newCore(), p = structuredClone(get("i4_b48_20i")); p.reference = { torque: [[1450, 320], [4200, 320]], power: [[5000, 145], [6500, 145]], source: "" }; let last = 0; const m = reach(c, p, x => { assert.ok(x >= last - 1e-9 && x <= 1.0001, `progress ${x} after ${last}`); last = x; });
  for (const q of m.points) assert.ok(Math.abs(q.got / q.want - 1) < 0.03, `${q.rpm} rpm: ${q.got.toFixed(0)} of ${q.want.toFixed(0)} Nm`); assert.deepEqual(m.notes, []); assert.deepEqual(bad(m.preset), []); assert.ok(m.preset.combustion.holdOut! > 1); assert.ok(Math.abs(torqueAt(c, m.preset, 3000) / 320 - 1) < 0.08);
});
