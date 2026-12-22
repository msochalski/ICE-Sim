// The big decisions of an engine builder: cylinder layout, how the air gets in, petrol or diesel, how the exhaust runs. Changing one of them means new parts,
// so those parts get the usual size for the engine as it is then. Everything that does not depend on the change stays as it was. Sizes that nobody publishes are marked [T] like in build.ts.
import type { EnginePreset, Induction, Stage } from "./schema.ts";
import { FUEL, IDLE_CAM, buildExhaust, idleCam } from "./build.ts";
import { airPerKW, fitTurbines, headFor, turboSet } from "./boost.ts";
import { LAYOUTS, layoutOf, placeCylinders } from "./layouts.ts";
import { displacement, equivalentVolume, sweptVolume } from "./chambers.ts";
const r4 = (x: number) => +x.toPrecision(4), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export type Air = "na" | "turbo" | "twin" | "roots" | "screw" | "centrifugal" | "twincharged";
export interface Build { layout: string /* from the table in layouts.ts, "" if it is none of them */; rotors: number; air: Air; fuel: "petrol" | "diesel"; pipes: "one" | "two" /* exhaust pipes to the back of the car */ }
/** Boost a new turbo or supercharger starts with, bar above ambient [T]. */
export const FIRST_BOOST = { turbo: 0.8, twin: 0.8, twincharged: 0.8, roots: 0.6, screw: 0.6, centrifugal: 0.6, diesel: 1.4 };
/** Best possible blower drive and rotor data, typical for the superchargers in specs.ts [T]. */
const BLOWER = { roots: { ratio: 3, efficiency: 0.8, inertia: 1.2e-3 }, screw: { ratio: 2.4, efficiency: 0.72, inertia: 2.2e-3 } };
const NM_PER_LITRE = 95; // full load torque without boost
export const isBike = (p: EnginePreset) => p.intake.position[1] < 1;
export const litres = (p: EnginePreset) => equivalentVolume(p) * 1000;
export const topBoost = (p: EnginePreset) => { const i = p.induction; return i.type === "na" ? 0 : Math.max(0, ...(i.boostCurve ?? []).map(q => q[1])) || i.boost || 0; };
/** Rough power in kW, only to size pipes and turbos. */
export const guessPower = (p: EnginePreset, boost = topBoost(p)) => litres(p) * NM_PER_LITRE * 0.88 * (1 + 0.85 * boost) * (p.ignition === "ci" ? 0.75 : 1) * 0.92 * p.limits.redline / 9549;

export function layoutId(p: EnginePreset): string {
  if (p.kind !== "piston4") return ""; const same = (a: number, b: number) => Math.abs(a - b) < 0.01;
  return LAYOUTS.find(l => { const c = placeCylinders(l); return c.length === p.cylinders.length && c.every((q, i) => same(q.firingAngle, p.cylinders[i].firingAngle) && same(q.bankAngle, p.cylinders[i].bankAngle)); })?.id ?? "";
}
export function buildOf(p: EnginePreset): Build {
  const t = p.induction.type, turbos = (p.induction.stages ?? []).filter(s => s.type === "turbo").length;
  return { layout: layoutId(p), rotors: p.cylinders.length, air: t === "turbo" && turbos > 1 ? "twin" : t, fuel: p.ignition === "ci" ? "diesel" : "petrol", pipes: p.exhaust.filter(e => e.type === "outlet").length > 1 ? "two" : "one" };
}
/** What can be chosen for this engine at all. */
export function possible(p: EnginePreset) {
  const four = p.kind === "piston4", split = new Set(p.cylinders.map(c => c.bankIndex)).size > 1 || buildOf(p).air === "twin";
  const air: Air[] = !four ? (p.kind === "wankel" ? ["na", "turbo"] : ["na"]) : p.ignition === "ci" ? ["na", "turbo", ...(p.cylinders.length > 1 ? ["twin" as const] : [])] : ["na", "turbo", ...(p.cylinders.length > 1 ? ["twin" as const] : []), "roots", "screw", "centrifugal", "twincharged"];
  return { layout: four, rotors: p.kind === "wankel", air, fuel: four && (p.ignition === "ci" || ["na", "turbo", "twin"].includes(buildOf(p).air)), pipes: split && p.kind === "piston4" };
}
/** Which collector each cylinder blows into: one per bank, and two in a row of cylinders with two turbos. */
function collect(p: EnginePreset, air: Air): number {
  const n = p.cylinders.length, banks = p.cylinders.some(c => c.bankIndex === 1), two = banks || (air === "twin" && n > 1);
  for (const c of p.cylinders) c.collector = `col${!two ? 0 : banks ? c.bankIndex : +(c.axial >= n / 2)}`; return two ? 2 : 1;
}
/** Intake side for a kind of boost. The turbine sizes are written into the exhaust, which must exist already. */
function makeAir(p: EnginePreset, air: Air, boost: number, collectors: number): Induction {
  const L = litres(p), top = p.limits.redline, w = top * Math.PI / 30, ci = p.ignition === "ci", kW = guessPower(p, boost), blower = air === "roots" || air === "screw";
  if (air === "na") return { type: "na", chargeTemp: 303 };
  const afr = p.fuel.stoichAFR * p.fuel.lambdaFull, spec = ci ? airPerKW(afr, 215) : airPerKW(afr);
  let out: Induction = { type: "na", chargeTemp: 303 };
  if (air === "turbo" || air === "twin" || air === "twincharged") {
    const full = Math.max(ci ? 0.42 * top : 0.3 * top, 1300), nm = L * NM_PER_LITRE * 0.93 * (1 + boost) * (ci ? 0.8 : 1), set = turboSet({ kW, litres: L, airPerKW: spec, full: [full, nm, boost], boostAtMax: boost * 0.75, collectors, turbos: air === "twin" ? 2 : 1, ...(ci ? { gasTemp: 850, vgt: true } : {}) });
    fitTurbines(p.exhaust, set.turbines); if (ci) delete set.induction.relief;
    const rr = (x: number) => Math.round(x / 50) * 50, b = (k: number) => +(boost * k).toFixed(3); out = { type: "turbo", chargeTemp: 315, boostCurve: [[rr(full * 0.6), b(0.3)], [rr(full), b(1)], [rr(0.72 * top), b(1)], [top, b(0.75)]], ...set.induction };
  }
  if (air === "twincharged") { // a small blower for low speed in front of the turbo
    const q: Stage = { id: "charger", type: "roots", from: "air", to: "between", inertia: 1.5e-4, efficiency: BLOWER.roots.efficiency, ratio: 5, displacement: r4(L / 2000 * 0.32), lobes: 3, leakArea: 5.8e-6, bypassArea: 1.4e-3, offRpm: 3500 };
    out = { ...out, type: "twincharged", charge: [{ id: "between", volume: 0.0015 }, ...out.charge!], stages: [{ ...out.stages![0], from: "between" }, q] };
  }
  const flow = kW * spec, cooler = { effectiveness: 0.8, loss: r4(0.04e5 / flow ** 2) };
  if (blower) { const q = BLOWER[air], d = L / 2000 * 0.95 * (1 + boost) * 1.12 / q.ratio; // it moves a little more air than the engine takes, the rest goes round through the bypass
    out = { type: air, chargeTemp: 330, boost, charge: [{ id: "inlet", volume: r4(0.0004 * L) }], throttle: { from: "air", to: "inlet" }, stages: [{ id: "charger", type: air, from: "inlet", to: "plenum", inertia: r4(q.inertia * (L / 6.2) ** 1.5), efficiency: q.efficiency, ratio: q.ratio, displacement: r4(d), lobes: 4, leakArea: r4(1.6e-5 * (d * 1000) ** (2 / 3)), bypassArea: r4(1.2e-4 * L + 2e-4), intercooler: cooler }] }; }
  if (air === "centrifugal") { const U = Math.sqrt(headFor(boost * 1.1) / 0.4), r = Math.sqrt(flow / (1.18 * Math.PI * 0.115 * U)); // tip speed that gives the boost near the redline, and a wheel that works well below its choke there, like the one of the Ninja H2
    out = { type: air, chargeTemp: 330, boost: r4(boost * 1.15), charge: [{ id: "charge", volume: r4(0.003 + 0.0015 * L) }], throttle: { from: "charge", to: "plenum" }, relief: { type: "vent", area: r4(5e-4 * flow / 0.19), openAt: 40000 }, stages: [{ id: "charger", type: air, from: "air", to: "charge", inertia: r4(4e-5 * (r / 0.0345) ** 4.5), efficiency: 0.76, ratio: r4(U / r / w), wheelRadius: r4(r), ductArea: r4(Math.PI / 4 * (0.05 * Math.sqrt(flow / 0.19)) ** 2), ductLength: 0.5, intercooler: cooler }] }; }
  return out;
}
/** Values that follow from the displacement. */
const flywheel = (L: number) => 0.05 + 0.045 * L;
export function starterFor(p: EnginePreset) { const L = displacement(p) * 1000, one = sweptVolume(p) * 1000, n = p.cylinders.length; return p.ignition === "ci" ? 200 * L : isBike(p) ? 40 + 190 * one + (n > 2 ? 30 * L : 0) : 110 + 36 * L + 90 * one * Math.max(0, 4 - n); }

/** Applies one or more big changes and returns the new engine. The old one stays untouched. */
export function rebuild(p0: EnginePreset, change: Partial<Build>): EnginePreset {
  const p = structuredClone(p0), was = buildOf(p0), next = { ...was, ...change }, can = possible(p0), oldL = displacement(p), oldCols = new Set(p.cylinders.map(c => c.collector)).size, wasBoost = topBoost(p);
  if (p.kind === "piston2") return p; const newLayout = can.layout && !!next.layout && next.layout !== was.layout, newRotors = can.rotors && next.rotors !== was.rotors, newFuel = can.fuel && next.fuel !== was.fuel;
  if (newLayout) { const h = p.cylinders.map(c => c.headerLength), mean = h.reduce((a, b) => a + b) / h.length; p.cylinders = placeCylinders(layoutOf(next.layout)).map(c => ({ ...c, headerLength: r4(mean), collector: "col0" })); }
  if (newRotors) { const n = clamp(Math.round(next.rotors), 1, 4), h = p.cylinders[0].headerLength; p.cylinders = Array.from({ length: n }, (_, i) => ({ bankAngle: 0, firingAngle: 360 * i / n, bankIndex: 0, axial: i, headerLength: h, collector: "col0" })); }
  if (newFuel) toFuel(p, next.fuel);
  if (newFuel && next.air !== "na" && next.air !== "turbo" && next.air !== "twin") next.air = "turbo";
  if (next.air === "twin" && p.cylinders.length < 2) next.air = "turbo";
  const newAir = next.air !== was.air || newFuel, k = displacement(p) / oldL;
  if (newLayout || newRotors) { p.inertia = r4(p.inertia * flywheel(displacement(p) * 1000) / flywheel(oldL * 1000)); p.intake.plenumVolume = r4(p.intake.plenumVolume * k); p.intake.throttleDiameter = r4(p.intake.throttleDiameter * k ** 0.4); p.starter.stallTorque = Math.round(starterFor(p)); p.starter.ringGearTeeth = Math.min(168, Math.round(102 + 11 * displacement(p) * 1000)); }
  if (!newLayout && !newRotors && !newAir && next.pipes === was.pipes) return p;
  // the exhaust: new when it has to connect other parts, with the mufflers of the old one
  const cols = p.kind === "wankel" ? 1 : collect(p, next.air), boosted = next.air !== "na", turbo = next.air === "turbo" || next.air === "twin" || next.air === "twincharged", sameAir = !newAir && !newLayout && !newRotors;
  const boost = !boosted ? 0 : wasBoost && was.air !== "na" && !newFuel ? wasBoost : p.ignition === "ci" ? FIRST_BOOST.diesel : FIRST_BOOST[next.air as keyof typeof FIRST_BOOST], bike = isBike(p);
  const muff = p.exhaust.find(e => e.id === "muffA0"), mid = p.exhaust.find(e => e.id === "mid0"), size = muff && "volume" in muff ? muff.volume / (bike ? 0.0016 : 0.004) : 1, old = p.exhaust, pipes = cols > 1 ? next.pipes : "one";
  if (newLayout || newRotors || newAir || next.pipes !== was.pipes || oldCols !== cols) {
    p.exhaust = buildExhaust({ collectors: cols, turbo, style: pipes === "two" ? "dual" : cols > 1 ? "y" : "single", powerKW: guessPower(p, boost) * (p.ignition === "ci" ? 1.9 : 1), mid: mid && "length" in mid ? mid.length : bike ? 0.5 : 2.4, muffler: size, bike });
    if (pipes === "two" && p.cylinders[0].bankAngle < 0) for (const e of p.exhaust) if (e.type === "outlet") e.position[0] *= -1;
  }
  if (sameAir) { // only the pipes changed: the turbines keep their total size
    const a = old.filter(e => e.type === "turbine"), b = p.exhaust.filter(e => e.type === "turbine"), sum = (f: "area" | "minArea" | "wastegateArea" | "effectiveArea") => a.reduce((s, e) => s + (e[f] ?? 0), 0);
    b.forEach((e, i) => { e.stage = a[Math.min(i, a.length - 1)].stage; e.effectiveArea = r4(sum("effectiveArea") / b.length); e.area = r4(sum("area") / b.length); e.wastegateArea = r4(sum("wastegateArea") / b.length); if (a[0].minArea) e.minArea = r4(sum("minArea") / b.length); });
  } else {
    p.induction = makeAir(p, next.air, boost, cols); if (p.ignition === "si") { const q = p.combustion; delete q.later; if (newAir) { q.ca50 = !boosted ? 9 : turbo ? 14 : 15; p.fuel.lambdaFull = turbo ? 0.9 : 0.877; q.holdOut = holdOutFor(p); if (p.kind === "wankel") q.ca50 = p0.combustion.ca50; } }
    if (newAir) p.intake.noiseShare = turbo ? 0.04 : boosted ? 0.15 : 0.3;
  }
  return p;
}
/** Knock resistance before it has been fitted: usual values of the engines that come with the program [T]. Fuel sprayed into the cylinder cools the gas, and the formula of spec 3.9 does not know that. */
export const holdOutFor = (p: EnginePreset) => (p.induction.type === "na" ? 2.4 : p.fuel.injection === "direct" ? 4.6 : 2.6);
function toFuel(p: EnginePreset, to: "petrol" | "diesel") {
  const cam = p.valves.profiles[0], one = sweptVolume(p) * 1000 / 0.5; delete p.combustion.later; delete p.valves.switchRpm;
  if (to === "diesel") {
    p.ignition = "ci"; p.diesel = { duration: 0.0017, pilot: r4(1.7e-6 * one), pilotLead: 0.0011, start: -2, advancePerKrpm: 2.5, mixing: 0.0007 }; p.fuel = { type: "diesel", ...FUEL.diesel, lambdaFull: 1.3, injection: "direct" };
    p.geometry.compression = clamp(p.geometry.compression, 15.5, 18); p.combustion = { startOfCombustion: -2, burnBase: 50, burnPerKrpm: 5, variation: 1 };
    p.valves.profiles = [{ ...cam, name: "main", intakeOpenBTDC: 10, intakeCloseABDC: 38, exhaustOpenBBDC: 45, exhaustCloseATDC: 10, intakeLift: Math.min(cam.intakeLift, 0.009), exhaustLift: Math.min(cam.exhaustLift, 0.009) }];
    p.limits = { idle: clamp(p.limits.idle, 600, 850), redline: Math.min(p.limits.redline, 4800), limiterRpm: Math.min(p.limits.limiterRpm, 5000), limiter: "fuel" }; p.frictionScale = Math.max(p.frictionScale, 1);
  } else {
    p.ignition = "si"; delete p.diesel; p.fuel = { type: "petrol", ...FUEL.petrol, lambdaFull: 0.877, injection: "direct", octane: 95 }; p.geometry.compression = clamp(p.geometry.compression, 8, 11); p.combustion = { ca50: 9, burnBase: 42, burnPerKrpm: 5, variation: 1, holdOut: 2.4 };
    const main = { ...cam, name: "main", intakeOpenBTDC: 18, intakeCloseABDC: 55, exhaustOpenBBDC: 55, exhaustCloseATDC: 18 }; p.valves.profiles = [main, idleCam(main)]; p.valves.switchRpm = IDLE_CAM.below; p.frictionScale = Math.min(p.frictionScale, 0.85);
  }
  p.valves.floatRpm = Math.round(p.limits.limiterRpm * 1.06 / 50) * 50; p.starter.stallTorque = Math.round(starterFor(p));
}
