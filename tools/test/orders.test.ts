// Spec test 11: engine orders at 3,000 rpm and full throttle, variation off, against the table in section 7.2.
// That table was measured on exhaust plus 0.3 times the intake pressure, so the same mix is used here.
import test from "node:test"; import assert from "node:assert/strict";
import { renderLayers, steady, preset, db } from "../lib.ts"; import { orders, type Order } from "../spectrum.ts";
const RPM = 3000, cache = new Map<string, Promise<Float32Array[]>>();
const layers = (id: string) => { let p = cache.get(id); if (!p) cache.set(id, p = steady(id, RPM, 1).then(c => { for (const i of [1, 5]) c.tune(i, 0); return renderLayers(c, 2); })); return p; };
async function get(id: string, bank: 0 | 1 | "both") { const x = await layers(id), k = 0.3 / preset(id).intake.noiseShare; return orders(x[0].map((_, i) => (bank === 1 ? 0 : x[0][i]) + (bank === 0 ? 0 : x[1][i]) + k * x[2][i]), RPM, 48000); }
const level = (o: Order[], n: number) => db(o.find(q => q.order === n)!.amp / o[0].amp), show = (o: Order[]) => o.slice(0, 8).map(q => `${q.order} (${db(q.amp / o[0].amp).toFixed(0)})`).join(", ");
const top = (o: Order[], want: number[]) => assert.deepEqual(o.slice(0, want.length).map(q => q.order).sort((a, b) => a - b), [...want].sort((a, b) => a - b), show(o));
const noHalf = (o: Order[]) => { for (const q of o) if (q.order % 1) assert.ok(db(q.amp / o[0].amp) < -45, `half order ${q.order} at ${db(q.amp / o[0].amp).toFixed(0)} dB`); };
test("inline-4: 2 first, then 4 and 6, no half orders", async t => { const o = await get("i4_f20c", 0); t.diagnostic(show(o)); assert.equal(o[0].order, 2); top(o, [2, 4, 6]); noHalf(o); });
test("cross-plane V8, one bank: 1.5, 4, 1, 2, 0.5, 2.5", async t => { const o = await get("v8_cross_ls3", 0); t.diagnostic(show(o)); top(o, [1.5, 4, 1, 2, 0.5]); assert.ok(level(o, 2.5) > -12); });
test("cross-plane V8, both banks at one point: 1, 2, 4, 3 and the half orders cancel", async t => { const o = await get("v8_cross_ls3", "both"); t.diagnostic(show(o)); top(o, [1, 2, 4, 3]); noHalf(o); });
test("flat-plane V8, one bank: 4 and 2 lead, no half orders", async t => { const o = await get("v8_flat_voodoo", 0); t.diagnostic(show(o)); top(o, [4, 2]); for (const n of [8, 12]) assert.ok(level(o, n) > -20); noHalf(o); });
test("flat-plane V8, both banks: only multiples of 4", async t => { const o = await get("v8_flat_voodoo", "both"); t.diagnostic(show(o)); assert.equal(o[0].order, 4); top(o, [4, 8, 12]); for (const q of o) if (q.order % 4) assert.ok(db(q.amp / o[0].amp) < -35, `order ${q.order}`); });
test("inline-6 turbo: 6, 3, 12, no half orders", async t => { const o = await get("i6_turbo_2jz", 0); t.diagnostic(show(o)); top(o, [6, 3]); noHalf(o); });
test("rotary with two rotors: only multiples of 2, the firings per turn of the shaft", async t => { const o = await get("r2_renesis", 0), pipe = orders((await layers("r2_renesis"))[0], RPM, 48000); t.diagnostic(`${show(o)}; exhaust alone ${show(pipe)}`); assert.equal(pipe[0].order, 2); assert.ok(level(pipe, 4) < -10 && level(o, 2) > -3 /* the intake pipe resonates near order 4 */); for (const q of o) if (q.order % 2) assert.ok(db(q.amp / o[0].amp) < -35, `order ${q.order}`); });
test("two-stroke single: every multiple of 1, no half orders", async t => { const o = await get("t1_rotax_max", 0); t.diagnostic(show(o)); assert.ok(o[0].order <= 3); top(o, [1, 2, 3]); noHalf(o); });
test("with variation on, half orders appear at idle", async t => {
  const half = async (variation: boolean) => { const c = await steady("i4_f20c", 850, 0, { variation }); c.control("managed", 0); renderLayers(c, 1.5); /* the lambda control also changes the mixture from cycle to cycle */ c.tune(1, 0); return level(orders(renderLayers(c, 2)[0], 850, 48000), 1.5); };
  const [off, on] = await Promise.all([half(false), half(true)]); t.diagnostic(`order 1.5 at ${off.toFixed(0)} dB without and ${on.toFixed(0)} dB with variation`); assert.ok(on > off + 25 && on > -45);
});
