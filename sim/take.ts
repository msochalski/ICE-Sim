// A scripted run of an engine through the same mixer as the page, faster than real time. Used by the page to export a WAV file and by tools/render.ts.
import type { Core, CtrlKey, Settings } from "./core.ts"; import type { EnginePreset } from "../presets/schema.ts"; import { Mixer, type MixSettings } from "../audio/mixer.ts"; import { ALL_KNOBS, type Tuning } from "../audio/tuning.ts";
export type Take = "show" | "pull" | "past" | "idle";
export interface TakeOrder { preset: EnginePreset; take: Take; mix: MixSettings; tuning: Tuning; settings: Settings; quality: number }
export const TAKES: Record<Take, { name: string; seconds: number }> = { show: { name: "Start, idle, two blips, full throttle to the redline, switch off", seconds: 26 }, pull: { name: "Full throttle from low speed to the redline", seconds: 13 }, past: { name: "Moves off at full throttle and drives past you", seconds: 14 }, idle: { name: "Cold start and idle", seconds: 20 } };
const FS = 48000, B = 128, PEAK = 10 ** (-1 / 20); // the loudest moment ends 1 dB below full scale
export function renderTake(c: Core, o: TakeOrder, progress: (x: number) => void = () => {}): { left: Float32Array; right: Float32Array; fs: number } {
  const p = o.preset, m = new Mixer(FS), top = p.limits.redline, idle = p.limits.idle, slow = Math.min(0.5 * top, idle * 2), len = TAKES[o.take].seconds, L = new Float32Array(len * FS), R = new Float32Array(len * FS), at: [number, () => void][] = [], pull = o.take === "show" ? 11 : 1.2, rise = o.take === "pull" ? 9 : 8;
  const past = o.take === "past", pulls = o.take === "show" || o.take === "pull"; m.set(past ? { ...o.mix, listener: "roadside" } : o.mix); c.load(p, FS, o.quality); for (const k in o.settings) c.control(k as CtrlKey, o.settings[k as CtrlKey]!); for (const k of ALL_KNOBS) if (k.index >= 0 && o.tuning[k.key] !== undefined) c.tune(k.index, c.tuned(k.index) * o.tuning[k.key]!); if (o.take === "idle") c.control("temperature", 293); c.fadeTo(1);
  const dyno = () => { c.control("mode", 1); c.control("target", slow); c.control("pedal", 0.3); };
  if (o.take === "pull") { c.control("ignition", 1); c.setSpeed(slow); dyno(); for (let i = 0; i < 1.5 * FS; i += B) c.render(B); } else at.push([0.4, () => { c.control("ignition", 1); c.control("starter", 1); }]);
  if (o.take === "show") at.push([5, () => c.control("pedal", 0.5)], [5.45, () => c.control("pedal", 0)], [7.5, () => c.control("pedal", 1)], [8.1, () => c.control("pedal", 0)], [pull - 0.8, dyno]);
  if (past) at.push([0.3, () => c.control("mode", 3)], [2.6, () => c.control("pedal", 1)]); else if (pulls) at.push([pull, () => c.control("pedal", 1)], [pull + rise, () => c.control("pedal", 0)], [pull + rise + 1.5, () => c.control("mode", 0)]); if (!past) at.push([len - (o.take === "show" ? 4 : o.take === "idle" ? 2.5 : 1.2), () => c.control("ignition", 0)]);
  let peak = 0; for (let i = 0; i + B <= L.length; i += B) {
    const t = i / FS, u = t - pull; while (at.length && at[0][0] <= t) at.shift()![1](); if (pulls && u > 0 && u < rise + 1.5) c.control("target", u < rise ? slow + (top * 0.97 - slow) * u / rise : top * 0.97 - (top * 0.97 - slow) * (u - rise) / 1.5);
    c.render(B); m.process(c.out.map(x => x.subarray(0, B)), L.subarray(i, i + B), R.subarray(i, i + B), B); if (i % (B * 200) === 0) progress(i / L.length);
  }
  const end = Math.floor((past ? 1.5 : 0.05) * FS); for (let i = 0; i < end; i++) { const g = i / end; L[L.length - 1 - i] *= g; R[R.length - 1 - i] *= g; if (o.take === "pull") { L[i] *= g; R[i] *= g; } }
  for (const x of [L, R]) for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i])); const g = peak > 1e-6 ? PEAK / peak : 1; for (const x of [L, R]) for (let i = 0; i < x.length; i++) x[i] *= g; progress(1); return { left: L, right: R, fs: FS };
}
