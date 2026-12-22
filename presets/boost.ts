// Sizes compressors and turbines from what an engine has to reach. The same curves as in core/turbo.c, turned around.
// Makers publish boost and power but rarely wheel and nozzle sizes, so this gives the first guess and sim/match.ts corrects it. All values [T].
import type { ExhaustNode, Induction, Stage } from "./schema.ts";
const CP = 1004.5, T1 = 298, RHO = 101325 / 287 / T1, PSI = 0.54, PHI_S = 0.036, PHI_MAX = 0.235, PSI_LIN = 0.3, r = (x: number, n = 4) => +x.toPrecision(n);
/** Isentropic work in J/kg for a boost in bar above ambient. */
export const headFor = (bar: number, ambient = 1.01325) => CP * T1 * ((1 + bar / ambient) ** (0.4 / 1.4) - 1);
/** kg/s of air a petrol engine needs per kW at the crank: about 275 g/kWh of fuel at the full load mixture. */
export const airPerKW = (afr = 13.2, bsfc = 275) => (bsfc / 3.6e6) * afr;
export function impellerRadius(flowMax: number, boostAtMax: number, flowLow = 0, boostLow = 0): number {
  const phi = 0.18, d = (phi - PHI_S) / (PHI_MAX - PHI_S), psi = PSI * (1 - PSI_LIN * d - (1 - PSI_LIN) * d * d), big = Math.sqrt(flowMax / (RHO * Math.PI * phi * Math.sqrt(headFor(Math.max(0.25, boostAtMax)) / psi)));
  if (!flowLow) return big; const surge = Math.sqrt(flowLow / (RHO * Math.PI * PHI_S * 1.75 * Math.sqrt(headFor(boostLow) / PSI))); return Math.max(big * 0.9, Math.min(big, surge)); // clear of the surge line at the lowest full boost
}
/** Nozzle area that makes enough turbine power at this flow and boost with the wastegate shut. */
export function turbineArea(flow: number, boost: number, gasTemp: number, etaC = 0.68, etaT = 0.68): number {
  const g = 1.33, cp = 1160, k = (g - 1) / g, need = (headFor(boost) / etaC) / (0.96 * etaT * cp * gasTemp), pr = (1 - Math.min(0.45, need)) ** (-1 / k), p0 = 1.06e5 * pr, x = Math.max(1 / pr, (2 / (g + 1)) ** (g / (g - 1)));
  return (flow * Math.sqrt(287 * gasTemp)) / (p0 * Math.sqrt((2 * g / (g - 1)) * (x ** (2 / g) - x ** ((g + 1) / g))));
}
const DIESEL_WHEEL = 1.25; // diesels carry a larger wheel for their air: moving vanes spin it up, and at rated power it stays clear of its choke [K]
export interface TurboNeed { kW: number; litres: number; airPerKW?: number; full: [rpm: number, nm: number, bar: number] /* lowest speed with full boost */; boostAtMax: number; collectors: number; turbos: 1 | 2; gasTemp?: number; vgt?: boolean; sequential?: [number, number] }
/** One turbo, or two in parallel. With two collectors one turbo gets a twin scroll housing. */
export function turboSet(n: TurboNeed): { induction: Pick<Induction, "charge" | "stages" | "throttle" | "relief">; turbines: { stage: string; area: number; wastegateArea: number; minArea?: number }[] } {
  const a = n.airPerKW ?? airPerKW(), flow = n.kW * a / n.turbos, low = (n.full[1] * n.full[0] / 9549) * a / n.turbos, rc = impellerRadius(flow, n.boostAtMax, low, n.full[2]) * (n.vgt ? DIESEL_WHEEL : 1), area = turbineArea(low, n.full[2], n.gasTemp ?? 1050) * 0.9 * n.turbos, duct = Math.PI / 4 * (0.05 * Math.sqrt(flow / 0.19)) ** 2;
  const stages: Stage[] = Array.from({ length: n.turbos }, (_, i) => ({ id: `turbo${i}`, type: "turbo", from: "air", to: "charge", inertia: r(2.6e-5 * (rc / 0.028) ** 4.5, 3), efficiency: 0.75, wheelRadius: r(rc, 3), ductArea: r(duct, 3), ductLength: 1.2, turbineRadius: r(rc * 0.9, 3), turbineEfficiency: 0.7, intercooler: { effectiveness: 0.75, loss: r(0.05e5 / (n.kW * a) ** 2, 3) } }));
  const lines = Math.max(n.collectors, n.turbos);
  return { induction: { charge: [{ id: "charge", volume: r(0.003 + 0.0015 * n.litres, 3) }], stages, throttle: { from: "charge", to: "plenum" }, relief: { type: "recirculate", area: r(5e-4 * n.kW * a / 0.19, 3), openAt: 40000 } },
    turbines: Array.from({ length: lines }, (_, i) => ({ stage: `turbo${n.turbos > 1 ? i : 0}`, area: r((n.vgt ? 2.2 : 1) * area / lines, 4), wastegateArea: r(n.vgt ? 0 : 1.3 * area / lines, 3), ...(n.vgt ? { minArea: r(0.5 * area / lines, 3) } : {}) })) };
}
/** Writes the turbine sizes into the exhaust. */
export function fitTurbines(ex: ExhaustNode[], t: ReturnType<typeof turboSet>["turbines"]) { let i = 0; for (const e of ex) if (e.type === "turbine") Object.assign(e, t[i++]); }
