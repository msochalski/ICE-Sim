// The engine builder without physics: knobs give back what was set, saved engines come back unchanged, damaged files are refused.
import test from "node:test"; import assert from "node:assert/strict";
import { newCore } from "../lib.ts";
import { get } from "../builder-lib.ts"; import { PRESETS } from "../../presets/index.ts"; import { BUILD_KNOBS, knobsFor, review, shown, turn } from "../../presets/knobs.ts"; import { rebuild } from "../../presets/structure.ts"; import { check, derive, pack, read } from "../../presets/saved.ts"; import { displacement } from "../../presets/chambers.ts";

test("the built-in engines fit the knobs and the file format", () => {
  for (const p of PRESETS) {
    const r = check(JSON.parse(JSON.stringify(pack(p, p.id)))); assert.ok("engine" in r, `${p.id}: ${"error" in r ? r.error : ""}`); assert.deepEqual(r.engine.preset, p, p.id); assert.deepEqual(review(p), [], p.id);
    for (const k of knobsFor(p)) { const x = k.get(p); assert.ok(x >= k.min - 1e-9 && x <= k.max + 1e-9, `${p.id}, ${k.id} = ${x}`); const q = turn(p, k.id, x); if (k.id !== "vvt" && k.id !== "limiter" && k.id !== "redline") assert.ok(Math.abs(k.get(q) - x) <= 1e-4 * Math.abs(x) + 1e-9, `${p.id}, ${k.id} does not keep its value`); }
    assert.equal(JSON.stringify(rebuild(p, {})), JSON.stringify(p), `${p.id} changes without a reason`);
  }
});
test("every knob gives back what was set and never touches the original", () => {
  for (const p of PRESETS) { const before = JSON.stringify(p); for (const k of knobsFor(p)) for (const f of [0.2, 0.7]) { const x = k.options ? k.options[Math.floor(f * k.options.length)][0] : k.min + f * (k.max - k.min), q = turn(p, k.id, x); assert.ok(Math.abs(k.get(q) - x) <= 2e-3 * Math.abs(x) + 1e-6, `${p.id}, ${k.id}: ${x} became ${k.get(q)}`); assert.ok(Number.isFinite(shown(k, q))); } assert.equal(JSON.stringify(p), before); }
  assert.equal(turn(PRESETS[0], "bore", NaN), PRESETS[0]); assert.equal(new Set(BUILD_KNOBS.map(k => k.id)).size, BUILD_KNOBS.length);
  const b48 = turn(get("i4_b48_20i"), "stroke", 82); assert.ok(Math.abs(displacement(b48) * 1e6 - 1732) < 2, "4 x 82 mm x 82 mm is 1732 cc");
});
test("damaged and foreign files are refused with a reason", () => {
  const good = () => JSON.parse(JSON.stringify(pack(derive(get("i4_b48_30i"), "own_1", "My car"), "i4_b48_30i"))), no = (x: unknown, why: RegExp) => { const r = check(x); assert.ok("error" in r, `accepted, but should fail with ${why}`); assert.match(r.error, why); };
  assert.ok("engine" in check(good())); for (const x of [null, 5, "x", [], {}]) no(x, /not an engine file/); const e = read("{ not json"); assert.ok("error" in e && /cannot be read/.test(e.error)); assert.ok("error" in read("x".repeat(300_000)));
  const edit = (f: (q: any) => void) => { const q = good(); f(q); return q; };
  no(edit(q => { q.version = 9; }), /newer version/); no(edit(q => { q.preset.geometry.bore = "82"; }), /bore" is not a number/); no(edit(q => { q.preset.geometry.bore = 8.2; }), /must lie between/); no(edit(q => { delete q.preset.limits; }), /limits" is missing/); no(edit(q => { q.preset.limits.idle = null; }), /idle" is not a number/);
  no(edit(q => { q.preset.exhaust[0].type = "constructor"; }), /unknown type/); no(edit(q => { q.preset.id = "__proto__"; }), /valid name/); no(edit(q => { q.preset.id = "<b>"; }), /valid name/); no(edit(q => { q.preset.cylinders[0].collector = "nowhere"; }), /cannot run/); no(edit(q => { q.preset.cylinders = []; }), /list of 1 to 16/); no(edit(q => { q.preset.geometry.rod = 0.04; }), /rod is too short/);
  const r = check(edit(q => { q.preset.evil = 1; q.preset.name = "x".repeat(500); })); assert.ok("engine" in r && !("evil" in r.engine.preset) && r.engine.preset.name.length === 60);
});
test("a calculation that breaks down is noticed at once and does not hang", async () => {
  const c = await newCore(), p = get("i4_b48_20i"); for (const v of [NaN, 1e-9]) { c.load(p, 48000, 0); c.control("ignition", 1); c.control("starter", 1); for (let i = 0; i < 750; i++) c.render(128); assert.ok(c.snapshot[0] > 200);
    const q = structuredClone(p); q.intake.plenumVolume = v; c.load(q, 48000, 0, true); let n = 0; while (n < 100 && Number.isFinite(c.snapshot[0]) && Number.isFinite(c.layers[0][127])) { c.render(128); n++; } assert.ok(n < 100, `volume ${v}`);
    c.load(p, 48000, 0, false); c.control("starter", 1); for (let i = 0; i < 750; i++) c.render(128); assert.ok(c.snapshot[0] > 200, "the good engine runs again after it"); }
});
test("changing a size at idle does not make the engine flare or stall", async () => {
  for (const id of ["i4_b48_20i", "v8_cross_ls3"]) { const c = await newCore(), p = get(id); c.load(p, 48000, 0); c.control("ignition", 1); c.control("starter", 1); for (let i = 0; i < 2600; i++) c.render(128); const before = c.snapshot[0]; c.load(turn(p, "stroke", 100), 48000, 0, true);
    for (let i = 0; i < 750; i++) { c.render(128); assert.ok(c.snapshot[0] > 0.7 * before && c.snapshot[0] < before + 350, `${id}: ${before.toFixed(0)} to ${c.snapshot[0].toFixed(0)} rpm`); } }
});
