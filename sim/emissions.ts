// A rough guess at the exhaust before the catalyst (spec 4.7), for the page only. It shows the direction and the size, not a measured value.
import type { CycleTable } from "./core.ts";
import { TAB } from "./core.ts";
export interface Emissions { co: number /* % by volume */; hc: number /* ppm */; nox: number /* ppm */; soot: number /* mg/m3 */; catalyst: number /* share the catalyst cleans, 0..1 */ }
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** Highest mean gas temperature of a cycle, averaged over the cylinders, in K. */
export function hottest(t: CycleTable): number { let sum = 0; for (let c = 0; c < t.nc; c++) { let m = 0; for (let a = 0; a < 720; a += 2) m = Math.max(m, t.cyl[(a * t.nc + c) * TAB.fields + TAB.T]); sum += m / t.nc; } return sum; }
/** lambda, highest mean gas temperature K, share of fuel leaving unburned, 0 warm to 1 cold, exhaust metal K */
export function estimate(lambda: number, T: number, unburned: number, cold: number, metal: number, diesel: boolean): Emissions {
  if (diesel) { const l = Math.max(lambda, 0.8); return { co: 0.03 + 0.6 * clamp((1.4 - l) / 0.4, 0, 1), hc: 60 + 250 * cold, nox: 1600 * l ** -1.2 * clamp((l - 0.95) / 0.3, 0, 1) /* the flame itself is always hot, so it follows the fuel */, soot: 8 + 260 * Math.exp((1.15 - l) / 0.09) * +(l < 3), catalyst: 0 }; }
  const rich = clamp(1 - lambda, 0, 0.4), lean = clamp(lambda - 1.08, 0, 0.12) / 0.12;
  const co = 0.5 * Math.exp(-Math.max(0, lambda - 1) / 0.03) + 0.1 + 27 * rich; // about 3% at lambda 0.9
  const hc = (200 + 900 * rich + 300 * cold) + 45000 * unburned; // hexane equivalent
  const nox = 3000 * Math.exp(-(((lambda - 1.07) / (lambda < 1.07 ? 0.11 : 0.09)) ** 2)) * clamp(Math.exp(-38000 * (1 / T - 1 / 2650)), 0, 2.2);
  const lit = clamp((metal - 480) / 120, 0, 1); // light-off
  return { co, hc, nox, soot: 0, catalyst: 0.97 * lit * Math.exp(-(((lambda - 1) / 0.02) ** 2)) * (1 - 0.5 * lean) };
}
