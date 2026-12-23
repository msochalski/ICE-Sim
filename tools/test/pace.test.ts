import { test } from "node:test"; import assert from "node:assert/strict"; import { Pacer, STEPS } from "../../render/pace.ts";
/** Runs a device whose picture takes ms(step) to draw, on a 60 Hz screen, and returns the average speed of the last quarter. */
function run(p: Pacer, seconds: number, ms: (s: number) => number, hz = 60) { let t = 0, n = 0, m = 0; while (t < seconds * 1000) { const dt = Math.max(1, Math.ceil(ms(p.at) * hz / 1000 - 1e-9)) * 1000 / hz; p.frame(dt); t += dt; if (t > seconds * 750) { n++; m += dt; } } return n / m * 1000; }
const cost = (base: number, per: number, pixel: number) => (i: number) => base + STEPS[i].samples * (per + pixel * STEPS[i].pixels ** 2);
test("a fast device keeps full quality", () => { const p = new Pacer(); assert.ok(run(p, 60, cost(2, 0.3, 0.5)) > 59); assert.equal(p.at, 0); });
test("a slow device reaches 60 pictures a second with fewer blur samples first", () => { const p = new Pacer(); assert.ok(run(p, 60, cost(3, 1, 3.5)) > 55); assert.equal(STEPS[p.at].pixels, 1); assert.ok(STEPS[p.at].samples < 8); });
test("a very slow device also gives up pixels", () => { const p = new Pacer(); assert.ok(run(p, 60, cost(4, 2, 16)) > 55); assert.ok(STEPS[p.at].pixels < 1); });
test("a screen that stands at 30 pictures a second keeps its quality", () => { const p = new Pacer(); run(p, 30, () => 2, 30); assert.equal(p.at, 0); });
test("a device that is slow whatever is drawn stays at the lightest picture", () => { const p = new Pacer(); run(p, 60, () => 230); assert.equal(p.at, STEPS.length - 1); });
test("quality comes back when there is time again, and does not swing", () => {
  const p = new Pacer(); run(p, 10, cost(4, 2, 16)); const low = p.at; assert.ok(low > 3); run(p, 60, cost(2, 0.3, 0.5)); assert.equal(p.at, 0);
  const q = new Pacer(), slow = cost(3, 1, 3.5); run(q, 60, slow); let changes = 0, last = q.at; for (let i = 0; i < 120; i++) { run(q, 1, slow); if (q.at !== last) changes++; last = q.at; } assert.ok(changes <= 6, `${changes} changes in two minutes`);
});
test("a gap in the sound leaves one sample per picture at once", () => { const p = new Pacer(); p.relieve(); assert.equal(STEPS[p.at].samples, 1); });
