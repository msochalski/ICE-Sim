// The engine builder: every way of getting air and fuel into the engine works.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore } from "../lib.ts"; import { bad, full, get, sane, start } from "../builder-lib.ts"; import { buildOf, rebuild, topBoost, type Air } from "../../presets/structure.ts";

test("every kind of boost can be fitted and reaches its pressure", async () => {
  const c = await newCore(); for (const [id, airs] of [["v6_vq35", ["turbo", "twin", "roots", "screw", "centrifugal", "twincharged"]], ["i6_d13k", ["twin", "na"]], ["r2_renesis", ["turbo"]]] as [string, Air[]][]) for (const air of airs) {
    const p = rebuild(get(id), { air }); assert.equal(buildOf(p).air, air); assert.deepEqual(bad(p), []); const rpm = p.limits.redline * (air === "centrifugal" ? 0.95 : 0.6), q = full(c, p, rpm), b = c.get("boost"), want = topBoost(p); assert.ok(sane(q));
    if (air !== "na") assert.ok(b > 0.6 * want && b < 1.35 * want, `${id} ${air}: ${b.toFixed(2)} bar instead of ${want.toFixed(2)}`); }
});
test("petrol to diesel and back", async () => {
  const c = await newCore(), a = rebuild(get("i4_b48_20i"), { fuel: "diesel" }); assert.equal(a.ignition, "ci"); assert.deepEqual(bad(a), []); const q = full(c, a, 2200); assert.ok(q.nm > 200 && q.nm < 480, `diesel ${q.nm.toFixed(0)} Nm`); assert.ok(start(c, a) > 0, "the diesel does not start");
  const b = rebuild(a, { fuel: "petrol" }); assert.equal(b.ignition, "si"); assert.equal(b.diesel, undefined); assert.ok(start(c, b) > 0, "the petrol engine does not start"); assert.ok(sane(full(c, b, 4000)));
});
