// Shared by the tests of the engine builder.
import assert from "node:assert/strict";
import { newCore } from "./lib.ts"; import { PRESETS } from "../presets/index.ts"; import { LAYOUTS } from "../presets/layouts.ts"; import type { Core } from "../sim/core.ts"; import type { EnginePreset } from "../presets/schema.ts";
import { knobsFor, review, turn } from "../presets/knobs.ts"; import { possible, rebuild } from "../presets/structure.ts"; import { pack, read } from "../presets/saved.ts"; import { Kinematics } from "../render/kinematics.ts";
const FS = 48000; export const get = (id: string) => PRESETS.find(p => p.id === id)!; export const bad = (p: EnginePreset) => review(p).filter(m => m.level === "bad").map(m => m.text);
const random = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Starts the engine like a user does and returns the seconds until it runs, or 0. */
export function start(c: Core, p: EnginePreset, limit = 6) { for (const [k, v] of [["mode", 0], ["pedal", 0], ["variation", 1], ["managed", 1], ["quick", 0], ["warmRate", 1], ["knock", 2]] as const) c.control(k, v); c.setSpeed(0); c.load(p, FS); c.control("ignition", 1); c.control("starter", 1); c.fadeTo(1); for (let t = 0; t < limit * FS; t += 512) { c.render(512); if (c.get("state") === 3) return t / FS; if (c.get("state") === 4) c.control("starter", 1); } return 0; }
export function full(c: Core, p: EnginePreset, rpm: number, quality = 0) { c.load(p, FS, quality); c.bench(rpm, 1, FS, 3, false, 2); let peak = 0; for (const l of c.layers) for (const x of l) peak = Math.max(peak, Math.abs(x)); return { nm: c.get("torque"), peak }; }
export const sane = (q: { nm: number; peak: number }) => Number.isFinite(q.nm) && Number.isFinite(q.peak) && Math.abs(q.nm) < 20000 && q.peak < 1e5;

/** Random engines, built like a user would do it, must run at low and at high speed without breaking the calculation. */
export async function randomEngines(first: number, count: number) {
  const c = await newCore(); let ran = 0; for (let seed = first; seed < first + count; seed++) {
    const r = random(seed * 7919), pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]; let p = pick(PRESETS); const log = [p.id];
    for (let i = 0; i < 2; i++) { const can = possible(p), ch: Record<string, unknown> = {}; if (can.layout && r() < 0.6) ch.layout = pick(LAYOUTS).id; if (can.rotors) ch.rotors = 1 + Math.floor(r() * 4); if (r() < 0.6) ch.air = pick(can.air); if (can.fuel && r() < 0.3) ch.fuel = pick(["petrol", "diesel"]); if (can.pipes && r() < 0.5) ch.pipes = pick(["one", "two"]); log.push(JSON.stringify(ch)); p = rebuild(p, ch); }
    for (let i = 0, n = Math.floor(r() * 12); i < n; i++) { const k = pick(knobsFor(p)), q = turn(p, k.id, k.options ? pick(k.options)[0] : k.min + (k.max - k.min) * r()); if (bad(q).length) continue; p = q; log.push(`${k.id} ${k.get(p).toPrecision(4)}`); }
    const f = read(JSON.stringify(pack(p, "test"))); assert.ok("engine" in f, `seed ${seed}: ${"error" in f ? f.error : ""} ${log.join(" ")}`); assert.deepEqual(f.engine.preset, JSON.parse(JSON.stringify(p)));
    for (const rpm of [p.limits.idle * 1.3, p.limits.redline]) { const q = full(c, p, rpm, seed % 3 - 1); assert.ok(sane(q), `seed ${seed} at ${rpm.toFixed(0)} rpm: ${q.nm} Nm, ${log.join(" ")}`); } if (p.kind === "piston4") { const k = new Kinematics(p); assert.ok(Number.isFinite(k.length) && k.cyl.every(q => Number.isFinite(q.z))); } ran++; }
  assert.equal(ran, count);
}
