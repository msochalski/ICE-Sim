// What differs between the kinds of engine when a cycle is shown: how many working chambers there are, how long a cycle lasts and which ports are open. Same rules as in the core.
// The core counts every cycle in "chamber degrees": 720 for a four-stroke and a rotary, 360 for a two-stroke. A rotary's shaft turns 1.5 degrees per chamber degree.
import type { EnginePreset } from "./schema.ts";
const wrap = (a: number, m: number) => ((a % m) + m) % m, RAD = Math.PI / 180;
export interface Chamber { group: number /* cylinder or rotor */; fire: number /* chamber degrees */; name: string; short: string }
export const turnOf = (p: EnginePreset) => (p.kind === "wankel" ? 2 / 3 : 1);
export const chamberCycle = (p: EnginePreset) => (p.kind === "piston2" ? 360 : 720);
/** Turns of the shaft per cycle of one chamber. */
export const turnsPerCycle = (p: EnginePreset) => (p.kind === "wankel" ? 3 : p.kind === "piston2" ? 1 : 2);
export function chambers(p: EnginePreset): Chamber[] {
  if (p.kind !== "wankel") return p.cylinders.map((c, i) => ({ group: i, fire: c.firingAngle, name: `Cylinder ${i + 1}`, short: String(i + 1) }));
  return p.cylinders.flatMap((c, r) => [0, 1, 2].map(k => ({ group: r, fire: wrap(c.firingAngle + 360 * k, 1080) * 2 / 3, name: `Rotor ${r + 1}, chamber ${"ABC"[k]}`, short: `${r + 1}${"ABC"[k]}` })));
}
/** Swept volume of one chamber in m3. */
export const sweptVolume = (p: EnginePreset) => { const r = p.rotary, g = p.geometry; return r ? 3 * Math.sqrt(3) * r.eccentricity * r.radius * r.width : Math.PI / 4 * g.bore ** 2 * g.stroke; };
/** Displacement as makers count it: one chamber per rotor. */
export const displacement = (p: EnginePreset) => sweptVolume(p) * p.cylinders.length;
/** Volume of the four-stroke piston engine that breathes the same air at the same speed. The mean pressures refer to it. */
export const equivalentVolume = (p: EnginePreset) => sweptVolume(p) * chambers(p).length * 2 / turnsPerCycle(p);
/** Travel of the piston from the top, over the stroke of the crank, at a two-stroke's chamber angle. */
function travel(p: EnginePreset, deg: number) { const a = p.geometry.stroke / 2, l = p.geometry.rod, s = Math.sin(deg * RAD), c = Math.cos(deg * RAD); return a + l - a * c - Math.sqrt(l * l - a * a * s * s); }
const ROUND = 0.003; // m, PORT_ROUND in core/twostroke.c
const opening = (s: number, h: number) => { const d = s - h; return d <= 0 ? 0 : d < ROUND ? d * (0.5 + 0.5 * d / ROUND) : d; };
/** Open area of the ports in m2. exhaustValve: 0 lowered, 1 raised. */
export function portArea(p: EnginePreset, local: number, exhaust: boolean, rpm: number, exhaustValve = 1): number {
  const r = p.rotary, t = p.twoStroke; local = wrap(local, chamberCycle(p));
  if (t) { const s = travel(p, local); if (!exhaust) return opening(s, travel(p, t.transfer.opens)) * t.transfer.width; const hi = travel(p, t.exhaust.opens), lo = travel(p, t.exhaust.opensLow ?? t.exhaust.opens); return opening(s, lo + (hi - lo) * exhaustValve) * t.exhaust.width; }
  if (!r) return 0; let A = 0; for (const q of r.ports) { if ((q.side === "exhaust") !== exhaust || (q.onRpm && rpm < q.onRpm)) continue; const o = exhaust ? 180 - q.opens * 2 / 3 : 360 + q.opens * 2 / 3, c = exhaust ? 360 - q.closes * 2 / 3 : 540 + q.closes * 2 / 3; const x = Math.min(1, Math.min(local - o, c - local) / (q.ramp * 2 / 3)); if (x > 0) A += q.area * x * x * (3 - 2 * x); } return A;
}
export const strokeAt = (p: EnginePreset, local: number, burned: number) => { if (p.twoStroke) { const e = p.twoStroke.exhaust.opens; return local < e ? "Power" : local < 360 - e ? "Gas change" : local > 270 && burned > 0 ? "Ignition" : "Compression"; } return local < 180 ? "Power" : local < 360 ? "Exhaust" : local < 540 ? "Intake" : local > 630 && burned > 0 ? "Ignition" : "Compression"; };
