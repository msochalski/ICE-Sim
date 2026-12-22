// Finds the numbers makers do not publish, so that the simulated engine gives its published torque and power (spec 11.1 explains why this is needed).
// Turbo: turbine size and the boost at each speed. Naturally aspirated: valve timing, runner size and friction, held near their starting values.
import type { Core } from "./core.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { idleCam } from "../presets/build.ts"; import { headFor } from "../presets/boost.ts";
const RATE = 48000;
export interface MatchResult { preset: EnginePreset; points: { rpm: number; want: number; got: number }[]; notes: string[] }
/** Torque in Nm at full load, averaged over 8 cycles. */
export function torqueAt(c: Core, p: EnginePreset, rpm: number, quality = 0): number { c.load(p, RATE, quality); c.bench(rpm, 1, RATE); return c.get("torque"); }
/** All targets as torque. A power plateau is given as several points. */
export const targets = (p: EnginePreset) => { const m = new Map<number, number>(); for (const [r, t] of p.reference.torque) m.set(r, t); for (const [r, kw] of p.reference.power) if (!m.has(r)) m.set(r, kw * 9549.3 / r); return [...m].sort((a, b) => a[0] - b[0]); };

/** The highest boost at a speed that keeps the compressor off its surge line. Engine control units limit the boost there too. */
function surgeLimit(p: EnginePreset, rpm: number): number {
  const s = p.induction.stages!.filter(q => q.type === "turbo"), g = p.geometry, litres = Math.PI / 4 * g.bore ** 2 * g.stroke * p.cylinders.length; let b = 0;
  for (let k = 1; k <= 60; k++) { const x = k * 0.05, m = 0.92 * litres * 1.13 * (1 + x) * rpm / 120 / s.filter(q => !q.onRpm).length, U = Math.sqrt(headFor(x) / 0.54); if (m / (1.18 * Math.PI * s[0].wheelRadius! ** 2 * U) < 0.036 * 1.2) break; b = x; } return b;
}
export function matchBoost(c: Core, p0: EnginePreset, progress: (x: number) => void = () => {}, keepCurve = false, spool?: [number, number] /* rpm and Nm the turbine must reach, if lower than the first published point */): MatchResult {
  const p = structuredClone(p0), t = targets(p), curve: [number, number][] = [], notes: string[] = [], points: MatchResult["points"] = [], ind = p.induction;
  const turbines = p.exhaust.filter(e => e.type === "turbine"), scale = (k: number, gate: number) => turbines.forEach((e, i) => { const q = p0.exhaust.filter(x => x.type === "turbine")[i]; e.area = +(q.area! * k).toPrecision(4); if (q.minArea) e.minArea = +(q.minArea * k).toPrecision(4); e.wastegateArea = +(q.wastegateArea! * gate).toPrecision(3); });
  const g = p.geometry, litres = Math.PI / 4 * g.bore ** 2 * g.stroke * p.cylinders.length * 1000, perL = p.ignition === "ci" ? 95 * 0.9 / p.fuel.lambdaFull * 1.12 : 95, guess = (nm: number) => Math.max(0.1, nm / litres / perL * 1.08 - 1); // about 95 Nm per litre without boost
  const flat = (rpm: number, b: number) => { ind.boostCurve = [[rpm * 0.9, b], [rpm * 1.1, b]]; return torqueAt(c, p, rpm); };
  // 1. the turbine: just small enough to reach the torque at the lowest speed with full torque
  const top = Math.max(...t.map(q => q[1])), [r0, want0] = spool ?? t.find(q => q[1] > 0.93 * top)!; let lo = 1, most = 0;
  for (let k = 1.7, i = 0; k > 0.45 && most < want0 * 1.05; k *= 0.88, i++) { scale(k, 1); const q = flat(r0, (keepCurve ? cfgTop(p0) : guess(want0)) + 0.2); if (q > most) { most = q; lo = k; } progress(i / 10 * 0.4); } scale(lo, 1); // a turbine that is far too small chokes the engine, so stop at the first that is enough
  if (most < want0 * 0.98) notes.push(`No turbine size reaches ${want0.toFixed(0)} Nm at ${r0} rpm, the best gives ${most.toFixed(0)}.`);
  let gate = 1; const [r9, want9] = t[t.length - 1]; // the wastegate: wide enough to stay below the torque at the highest speed
  while (flat(r9, 0.05) > want9 * 0.93 && gate < 6) { gate *= 1.35; scale(lo, gate); }
  if (keepCurve) { ind.boostCurve = p0.induction.boostCurve; for (const [rpm, want] of t) points.push({ rpm, want, got: torqueAt(c, p, rpm) }); return { preset: p, points, notes }; }
  // 2. the boost the control unit aims for at each speed. Coming from below, because far too much boost gives less torque again: the exhaust backs up
  for (const [i, [rpm, want]] of t.entries()) {
    let b0 = Math.max(0.02, guess(want) - 0.25), t0 = flat(rpm, b0); while (t0 > want && b0 > 0.02) { b0 = Math.max(0.02, b0 - 0.25); t0 = flat(rpm, b0); }
    let b1 = b0 + 0.25, t1 = 0, best = [Math.min(b0, c.get("boost") + 0.05), t0]; t1 = flat(rpm, b1); while (t1 < want && t1 > t0 && b1 < 2.6) { b0 = b1; t0 = t1; b1 += 0.2; t1 = flat(rpm, b1); }
    const keep = (b: number, q: number) => { if (Math.abs(q - want) < Math.abs(best[1] - want)) best = [Math.min(b, c.get("boost") + 0.05), q]; }; // no use asking for more than the turbo can give keep(b1, t1);
    if (t1 >= want) for (let k = 0; k < 5 && Math.abs(best[1] / want - 1) > 0.004; k++) { const x = Math.min(0.9, Math.max(0.1, (want - t0) / (t1 - t0))), b = b0 + (b1 - b0) * x, q = flat(rpm, b); keep(b, q); if (q < want) { b0 = b; t0 = q; } else { b1 = b; t1 = q; } }
    curve.push([rpm, +best[0].toFixed(3)]); points.push({ rpm, want, got: best[1] }); progress(0.4 + 0.6 * (i + 1) / t.length); if (Math.abs(best[1] / want - 1) > 0.02) notes.push(`At ${rpm} rpm the model gives ${best[1].toFixed(0)} of ${want.toFixed(0)} Nm.`);
  }
  const low = Math.max(700, Math.round(r0 * 0.6 / 50) * 50); if (low < curve[0][0] - 100) curve.unshift([low, +Math.min(curve[0][1], surgeLimit(p, low)).toFixed(3)]); while (curve.length > 8) curve.splice(Math.floor(curve.length / 2), 1); ind.boostCurve = curve; delete ind.boost; return { preset: p, points, notes };
}
const cfgTop = (p: EnginePreset) => Math.max(...p.induction.boostCurve!.map(q => q[1]));
/** Downhill simplex, enough for a handful of parameters. */
function simplex(f: (x: number[]) => number, n: number, step: number, evals: number, good = 2e-5) {
  const pts = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n }, (_, j) => (i === j + 1 ? step : 0))), v = pts.map(f); let used = n + 1; const mix = (a: number[], b: number[], k: number) => a.map((x, i) => x + (b[i] - x) * k);
  while (used < evals) { const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]), hi = o[n], lo = o[0], mid = pts[0].map((_, j) => o.slice(0, n).reduce((s, i) => s + pts[i][j], 0) / n); if (v[lo] < good) break; const r = mix(pts[hi], mid, 2), fr = f(r); used++;
    if (fr < v[lo]) { const e = mix(pts[hi], mid, 3), fe = f(e); used++; if (fe < fr) { pts[hi] = e; v[hi] = fe; } else { pts[hi] = r; v[hi] = fr; } }
    else if (fr < v[o[n - 1]]) { pts[hi] = r; v[hi] = fr; } else { const q = fr < v[hi] ? 1.5 : 0.5, k = mix(pts[hi], mid, q), fk = f(k); used++; if (fk < Math.min(fr, v[hi])) { pts[hi] = k; v[hi] = fk; } else for (const i of o.slice(1)) { pts[i] = mix(pts[lo], pts[i], 0.5); v[i] = f(pts[i]); used++; } } }
  const b = v.indexOf(Math.min(...v)); return pts[b];
}
export function matchNA(c: Core, p0: EnginePreset, progress: (x: number) => void = () => {}, evals = 60, good = 2e-5): MatchResult {
  const t = targets(p0), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)); let n = 0;
  const apply = (x: number[]) => { const p = structuredClone(p0), cam = p.valves.profiles[0]; // one unit of x is a usual uncertainty
    cam.intakeCloseABDC = +clamp(cam.intakeCloseABDC + 12 * x[0], 20, 120).toFixed(1); cam.exhaustOpenBBDC = +clamp(cam.exhaustOpenBBDC + 8 * x[0], 25, 90).toFixed(1); if (p.valves.profiles[1]?.name === "idle") p.valves.profiles[1] = idleCam(cam); p.intake.runnerLength = +clamp(p.intake.runnerLength * Math.exp(0.25 * x[1]), 0.08, 0.8).toFixed(4); p.intake.runnerDiameter = +clamp(p.intake.runnerDiameter * Math.exp(0.08 * x[2]), 0.015, 0.09).toFixed(4);
    p.frictionScale = +clamp(p.frictionScale * Math.exp(0.15 * x[3]), 0.55, 1.6).toFixed(3); p.headerDiameter = +clamp(p.headerDiameter * Math.exp(0.08 * x[4]), 0.02, 0.08).toFixed(4); return p; };
  const x = simplex(q => { const p = apply(q); let e = 0; for (const [rpm, want] of t) e += (torqueAt(c, p, rpm) / want - 1) ** 2; progress(Math.min(1, ++n / evals)); return e + 1e-4 * q.reduce((s, v) => s + v * v, 0); }, 5, 0.7, evals, good);
  const preset = apply(x), points = t.map(([rpm, want]) => ({ rpm, want, got: torqueAt(c, preset, rpm) })), notes = points.filter(q => Math.abs(q.got / q.want - 1) > 0.03).map(q => `At ${q.rpm} rpm the model reaches ${q.got.toFixed(0)} of ${q.want.toFixed(0)} Nm. A real engine may use variable valve timing or intake pipes of changing length there.`); return { preset, points, notes };
}
export const match = (c: Core, p: EnginePreset, progress?: (x: number) => void, spool?: [number, number]) => (p.induction.type !== "turbo" && p.induction.type !== "twincharged" ? matchNA(c, p, progress) : matchBoost(c, p, progress, false, spool));

/** Supercharger: the pulley and the boost limit first, so that the engine reaches its highest torque. */
function matchBlower(c: Core, p0: EnginePreset, progress: (x: number) => void): EnginePreset {
  const t = targets(p0), [rpm, want] = t.reduce((a, b) => (b[1] > a[1] ? b : a)), at = (k: number) => { const p = structuredClone(p0), s = p.induction.stages!.find(q => q.type !== "turbo")!; s.ratio = +Math.min(20, s.ratio! * (s.type === "centrifugal" ? Math.sqrt(k) : k)).toPrecision(4); if (p.induction.boost) p.induction.boost = +Math.min(2.5, p.induction.boost * k ** 1.5).toFixed(3); return p; };
  let a = 0.6, b = 1.8, best = p0, miss = Infinity; for (let i = 0; i < 6; i++) { const k = i ? Math.sqrt(a * b) : 1, p = at(k), got = torqueAt(c, p, rpm); if (Math.abs(got - want) < miss) { miss = Math.abs(got - want); best = p; } if (got < want) a = k; else b = k; progress((i + 1) / 6); if (miss < 0.01 * want) break; } return best;
}
/** For the engine builder: changes what the user has not published figures for until the engine gives the wanted torque and power, then fits its ignition. Takes about half a minute. */
export function reach(c: Core, p: EnginePreset, progress: (x: number) => void = () => {}): MatchResult {
  const turbo = p.induction.type === "turbo" || p.induction.type === "twincharged", blown = !turbo && p.induction.type !== "na", peak = Math.max(...targets(p).map(q => q[1])), full = targets(p).find(q => q[1] > 0.93 * peak)!;
  const m = turbo ? matchBoost(c, p, x => progress(0.65 * x), false, full) : matchNA(c, blown ? matchBlower(c, p, x => progress(0.15 * x)) : p, x => progress((blown ? 0.15 : 0) + (blown ? 0.5 : 0.65) * x), 24, 2e-4 * targets(p).length);
  progress(0.66); const k = matchKnock(c, m.preset, x => progress(0.66 + 0.34 * x)); return { ...m, preset: k.preset };
}

/** Knock resistance and base ignition map. The factor on the formula of spec 3.9 leaves the engine KNOCK_SPARE below knock at full load from KNOCK_FROM of the redline up, on the fuel its maker recommends.
 * Below that speed the gas has more time to ignite by itself, and the map moves the timing later, like the map of a real control unit. */
export const KNOCK_SPARE = 0.8, KNOCK_FROM = 0.38;
const ALTERNATING = 1.35; // a two-stroke has strong and weak cycles in turn, and the strong ones must not knock either
export function matchKnock(c: Core, p0: EnginePreset, progress: (x: number) => void = () => {}): { preset: EnginePreset; worst: number; rpm: number } {
  const p = structuredClone(p0); if (p.ignition !== "si") return { preset: p, worst: 0, rpm: 0 }; const q = p.combustion; delete q.later; q.holdOut = 100;
  const lo = Math.max(1500, 1.4 * p.limits.idle), hi = p.limits.redline, mid = Math.max(lo + 500, KNOCK_FROM * hi); let worst = 0, at = 0; const index = (rpm: number) => { torqueAt(c, p, rpm); return c.get("knockIndex"); };
  for (let k = 0; k <= 6; k++) { const rpm = mid + (hi - mid) * k / 6, x = 100 * index(rpm); if (x > worst) { worst = x; at = rpm; } progress((k + 1) / 10); }
  q.holdOut = +(worst / KNOCK_SPARE * (p.kind === "piston2" ? ALTERNATING : 1)).toPrecision(3); const map: [number, number][] = [], base = q.ca50!;
  for (const rpm of [lo, (2 * lo + mid) / 3, (lo + 2 * mid) / 3]) { let d = 0; q.ca50 = base; while (d < 14 && index(rpm) > KNOCK_SPARE + 0.02) q.ca50 = base + (d += 1); map.push([Math.round(rpm / 10) * 10, d]); progress(0.7 + map.length / 10); }
  q.ca50 = base; if (map.some(m => m[1] > 0)) q.later = [...map, [Math.round(mid / 10) * 10, 0]]; return { preset: p, worst, rpm: at };
}
