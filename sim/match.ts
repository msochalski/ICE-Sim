// Finds the numbers makers do not publish, so that the simulated engine gives its published torque and power (spec 11.1 explains why this is needed).
// Turbo: the boost at each speed. Naturally aspirated: valve timing, runner size and friction, held near their starting values.
import type { Core } from "./core.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { idleCam } from "../presets/build.ts";
const RATE = 48000;
export interface MatchResult { preset: EnginePreset; points: { rpm: number; want: number; got: number }[]; notes: string[] }
/** Torque in Nm at full load, averaged over 8 cycles. */
export function torqueAt(c: Core, p: EnginePreset, rpm: number, quality = 0): number { c.load(p, RATE, quality); c.bench(rpm, 1, RATE); return c.get("torque"); }
/** All targets as torque. A power plateau is given as several points. */
export const targets = (p: EnginePreset) => { const m = new Map<number, number>(); for (const [r, t] of p.reference.torque) m.set(r, t); for (const [r, kw] of p.reference.power) if (!m.has(r)) m.set(r, kw * 9549.3 / r); return [...m].sort((a, b) => a[0] - b[0]); };

export function matchBoost(c: Core, p0: EnginePreset, progress: (x: number) => void = () => {}): MatchResult {
  const p = structuredClone(p0), t = targets(p), first = p.induction.boostCurve?.[0] ?? [1000, 0.05], curve: [number, number][] = [], notes: string[] = [], points: MatchResult["points"] = [];
  t.forEach(([rpm, want], i) => { // secant on the boost at this speed
    const at = (b: number) => { p.induction = { ...p.induction, boostCurve: [[rpm * 0.9, b], [rpm * 1.1, b]] }; return torqueAt(c, p, rpm); };
    let b0 = curve.length ? curve[curve.length - 1][1] : 0.7, t0 = at(b0), b1 = Math.max(0, (1 + b0) * want / t0 - 1), t1 = at(b1);
    for (let k = 0; k < 4 && Math.abs(t1 / want - 1) > 0.004; k++) { const b2 = Math.min(3, Math.max(0, b1 + (want - t1) * (b1 - b0) / (t1 - t0 || 1e-9))); b0 = b1; t0 = t1; b1 = b2; t1 = at(b1); }
    curve.push([rpm, +b1.toFixed(3)]); points.push({ rpm, want, got: t1 }); progress((i + 1) / t.length);
    if (Math.abs(t1 / want - 1) > 0.02) notes.push(b1 <= 0 ? `At ${rpm} rpm the engine is stronger than the target even without boost.` : `At ${rpm} rpm the target is out of reach.`);
  });
  if (first[0] < curve[0][0] - 50) curve.unshift([first[0], 0.05]); while (curve.length > 8) curve.splice(Math.floor(curve.length / 2), 1); p.induction = { ...p.induction, boostCurve: curve }; delete p.induction.boost; delete p.induction.rampRpm; return { preset: p, points, notes };
}
/** Downhill simplex, enough for a handful of parameters. */
function simplex(f: (x: number[]) => number, n: number, step: number, evals: number) {
  const pts = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n }, (_, j) => (i === j + 1 ? step : 0))), v = pts.map(f); let used = n + 1; const mix = (a: number[], b: number[], k: number) => a.map((x, i) => x + (b[i] - x) * k);
  while (used < evals) { const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]), hi = o[n], lo = o[0], mid = pts[0].map((_, j) => o.slice(0, n).reduce((s, i) => s + pts[i][j], 0) / n); if (v[lo] < 2e-5) break; const r = mix(pts[hi], mid, 2), fr = f(r); used++;
    if (fr < v[lo]) { const e = mix(pts[hi], mid, 3), fe = f(e); used++; if (fe < fr) { pts[hi] = e; v[hi] = fe; } else { pts[hi] = r; v[hi] = fr; } }
    else if (fr < v[o[n - 1]]) { pts[hi] = r; v[hi] = fr; } else { const q = fr < v[hi] ? 1.5 : 0.5, k = mix(pts[hi], mid, q), fk = f(k); used++; if (fk < Math.min(fr, v[hi])) { pts[hi] = k; v[hi] = fk; } else for (const i of o.slice(1)) { pts[i] = mix(pts[lo], pts[i], 0.5); v[i] = f(pts[i]); used++; } } }
  const b = v.indexOf(Math.min(...v)); return pts[b];
}
export function matchNA(c: Core, p0: EnginePreset, progress: (x: number) => void = () => {}, evals = 60): MatchResult {
  const t = targets(p0), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)); let n = 0;
  const apply = (x: number[]) => { const p = structuredClone(p0), cam = p.valves.profiles[0]; // one unit of x is a usual uncertainty
    cam.intakeCloseABDC = +clamp(cam.intakeCloseABDC + 12 * x[0], 20, 120).toFixed(1); cam.exhaustOpenBBDC = +clamp(cam.exhaustOpenBBDC + 8 * x[0], 25, 90).toFixed(1); if (p.valves.profiles[1]?.name === "idle") p.valves.profiles[1] = idleCam(cam); p.intake.runnerLength = +clamp(p.intake.runnerLength * Math.exp(0.25 * x[1]), 0.08, 0.8).toFixed(4); p.intake.runnerDiameter = +clamp(p.intake.runnerDiameter * Math.exp(0.08 * x[2]), 0.015, 0.09).toFixed(4);
    p.frictionScale = +clamp(p.frictionScale * Math.exp(0.15 * x[3]), 0.55, 1.6).toFixed(3); p.headerDiameter = +clamp(p.headerDiameter * Math.exp(0.08 * x[4]), 0.02, 0.08).toFixed(4); return p; };
  const x = simplex(q => { const p = apply(q); let e = 0; for (const [rpm, want] of t) e += (torqueAt(c, p, rpm) / want - 1) ** 2; progress(Math.min(1, ++n / evals)); return e + 1e-4 * q.reduce((s, v) => s + v * v, 0); }, 5, 0.7, evals);
  const preset = apply(x), points = t.map(([rpm, want]) => ({ rpm, want, got: torqueAt(c, preset, rpm) })), notes = points.filter(q => Math.abs(q.got / q.want - 1) > 0.03).map(q => `At ${q.rpm} rpm the model reaches ${q.got.toFixed(0)} of ${q.want.toFixed(0)} Nm. A real engine may use variable valve timing or intake pipes of changing length there.`); return { preset, points, notes };
}
export const match = (c: Core, p: EnginePreset, progress?: (x: number) => void) => (p.induction.type === "na" ? matchNA(c, p, progress) : matchBoost(c, p, progress));
