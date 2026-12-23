import { test } from "node:test"; import assert from "node:assert/strict"; import { pictures, report, verdict, type Leg } from "../../ui/device.ts";
const leg = (o: Partial<Leg>): Leg => ({ name: "V8", fps: 60, late: 17, gaps: 0, load: 0.3, loadMax: 0.4, quality: 0, samples: 8, pixels: 1, seen: true, ...o });
test("pictures per second and the slow ones", () => { const a = new Float32Array(200).fill(1000 / 60); a[7] = a[90] = a[91] = 100; const r = pictures(a, 200); assert.ok(Math.abs(r.fps - 200 / (197 / 60 + 0.3)) < 0.1); assert.equal(r.late, 100); assert.deepEqual(pictures(a, 0), { fps: 0, late: 0 }); });
test("the verdict says what was measured", () => {
  assert.equal(verdict([leg({})], 0), "The sound had no gaps. The picture ran smoothly.");
  assert.match(verdict([leg({ gaps: 1 }), leg({ fps: 35 })], 0), /1 gap\..*35 per second/); assert.match(verdict([leg({ quality: -1 })], 0), /less detail/); assert.doesNotMatch(verdict([leg({ quality: -1 })], -1), /less detail/);
  assert.match(verdict([leg({ fps: 9 })], 0), /too slow/); assert.match(verdict([leg({ seen: false, fps: 60 })], 0), /unknown/); assert.match(report([leg({})], "x"), /60 pictures\/s.*0 gaps.*normal detail/);
});
