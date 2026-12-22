// Builds a complete preset from the figures a maker publishes. Everything else gets a usual value for the engine's size, marked [T] in the spec's sense: tuned or typical, not measured.
import type { CamProfile, EnginePreset, ExhaustNode, Vec3 } from "./schema.ts";
import { layoutOf, placeCylinders } from "./layouts.ts";

export interface EngineSpec {
  id: string; name: string; description: string; source: string; layout: string; order?: number[] /* other cylinder numbering with even gaps */; bike?: boolean;
  bore: number; stroke: number; rod: number; compression: number; boreSpacing?: number /* mm */; valvetrain?: "dohc" | "sohc" | "ohv";
  valvesIn: [number, number]; valvesEx: [number, number] /* count, mm */; lift: [number, number] /* mm */; cam: [number, number, number, number] /* opens BTDC, closes ABDC, opens BBDC, closes ATDC, seat to seat */;
  vvt?: boolean /* turns the cams at idle */; injection: "port" | "direct"; ca50?: number; lambda?: number; burn?: number; idle: number; redline: number; limiter: number; friction?: number; inertia?: number;
  torque: [number, number][] /* rpm, Nm */; power: [number, number][] /* rpm, kW */;
  turbo?: { from: number /* rpm where boost starts */; chargeTemp?: number }; exhaust: "single" | "dual" | "y"; header: number[] /* mm, one or one per cylinder */; oneCollector?: boolean; runner?: number; runnerDia?: number; headerDia?: number; plenum?: number; throttle?: number; muffler?: number /* size, 1 = usual */;
}
/** Second cam position for engines with variable valve timing. At idle the intake cam turns later and the exhaust cam earlier, so that burned gas does not flow back through both open valves. */
export const IDLE_CAM = { overlap: 16 /* deg left at idle, seat to seat */, below: 1500 /* rpm */ };
export function idleCam(m: CamProfile): CamProfile { const x = Math.max(0, m.intakeOpenBTDC + m.exhaustCloseATDC - IDLE_CAM.overlap) / 2, r = (v: number) => +v.toFixed(1); return { ...m, name: "idle", intakeOpenBTDC: r(m.intakeOpenBTDC - x), intakeCloseABDC: r(m.intakeCloseABDC + x), exhaustOpenBBDC: r(m.exhaustOpenBBDC + x), exhaustCloseATDC: r(m.exhaustCloseATDC - x) }; }
export const FUEL = { petrol: { lhv: 42.9e6, stoichAFR: 14.6 }, diesel: { lhv: 42.7e6, stoichAFR: 14.6 } };
const r4 = (x: number) => +x.toPrecision(4);

/** The usual exhaust: collectors, for a turbo the turbine and catalyst, then a long pipe, two mufflers and a tailpipe. All in SI units. */
export function buildExhaust(o: { collectors: number; turbo: boolean; style: "single" | "dual" | "y"; powerKW: number; mid: number; muffler: number; bike: boolean; turbineArea?: number }): ExhaustNode[] {
  const out: ExhaustNode[] = [], lines = o.style === "dual" ? o.collectors : 1, d = r4(Math.min(0.09, Math.max(0.038, 0.0047 * Math.sqrt(o.powerKW / lines)))), g = 1.33;
  const vol = (id: string, volume: number, initTemp: number, type: "volume" | "catalyst" = "volume") => out.push({ id, type, volume: r4(volume), gamma: g, initTemp });
  const pipe = (id: string, from: string, to: string, length: number, diameter: number, wallTemp: number, initTemp: number) => out.push({ id, type: "pipe", from, to, length, diameter: r4(diameter), gamma: g, wallTemp, initTemp });
  for (let c = 0; c < o.collectors; c++) vol(`col${c}`, 0.0008, 900);
  const starts: string[] = []; if (o.turbo) for (let c = 0; c < o.collectors; c++) { vol(`cat${c}`, 0.0015, 800, "catalyst"); out.push({ id: `turbine${c}`, type: "turbine", from: `col${c}`, to: `cat${c}`, effectiveArea: r4((o.turbineArea ?? 6e-4) / o.collectors), tempRatio: 0.93 }); starts.push(`cat${c}`); } else for (let c = 0; c < o.collectors; c++) starts.push(`col${c}`);
  let heads = starts; if (o.collectors > 1 && lines === 1) { vol("join", 0.0012, 750); starts.forEach((s, c) => pipe(`branch${c}`, s, "join", o.bike ? 0.3 : 0.7, d * 0.78, 650, 800)); heads = ["join"]; }
  heads.forEach((h, i) => { const x = heads.length > 1 ? (i ? 0.6 : -0.6) : 0.45, pos: Vec3 = o.bike ? [heads.length > 1 ? (i ? 0.25 : -0.25) : 0.25, -0.9, 0.4] : [x, -2.2, 0.3]; // bank 0 may sit left or right, see makePreset
    vol(`muffA${i}`, 0.004 * o.muffler * (o.bike ? 0.4 : 1), 600); vol(`muffB${i}`, 0.01 * o.muffler * (o.bike ? 0.35 : 1), 600); pipe(`mid${i}`, h, `muffA${i}`, o.mid, d, 600, 700); pipe(`link${i}`, `muffA${i}`, `muffB${i}`, o.bike ? 0.15 : 0.25, d, 500, 600); pipe(`tail${i}`, `muffB${i}`, `out${i}`, o.bike ? 0.2 : 0.5, d * 0.88, 450, 600); out.push({ id: `out${i}`, type: "outlet", position: pos }); });
  return out;
}
export function makePreset(s: EngineSpec): EnginePreset {
  const l = layoutOf(s.layout), cyl = placeCylinders(s.order ? { ...l, order: s.order } : l), n = cyl.length, mm = 1e-3, one = Math.PI / 4 * (s.bore * mm) ** 2 * s.stroke * mm, L = one * n * 1000, two = cyl.some(c => c.bankIndex === 1);
  const kw = Math.max(...s.power.map(q => q[1]), ...s.torque.map(q => q[1] * q[0] / 9549)), cols = two && !s.oneCollector ? 2 : 1, lam = s.lambda ?? (s.turbo ? 0.9 : 0.877);
  const cam: CamProfile = { name: "main", intakeOpenBTDC: s.cam[0], intakeCloseABDC: s.cam[1], exhaustOpenBBDC: s.cam[2], exhaustCloseATDC: s.cam[3], intakeLift: s.lift[0] * mm, exhaustLift: s.lift[1] * mm };
  const ex = buildExhaust({ collectors: cols, turbo: !!s.turbo, style: s.exhaust, powerKW: kw, mid: s.bike ? 0.5 : 2.4, muffler: s.muffler ?? 1, bike: !!s.bike, turbineArea: 1.05e-3 * kw / 239 }), flip = cyl[0].bankAngle < 0 ? -1 : 1; // the car's left is +x of the engine
  for (const e of ex) if (e.type === "outlet" && s.exhaust === "dual" && cols === 2) e.position[0] *= flip;
  return {
    id: s.id, name: s.name, description: s.description, kind: "piston4", ignition: "si",
    geometry: { bore: s.bore * mm, stroke: s.stroke * mm, rod: s.rod * mm, compression: s.compression, pinOffset: 0, ...(s.boreSpacing ? { boreSpacing: s.boreSpacing * mm } : {}) },
    cylinders: cyl.map((c, i) => ({ ...c, headerLength: (s.header[i % s.header.length]) * mm, collector: `col${cols > 1 ? c.bankIndex : 0}` })), headerDiameter: r4((s.headerDia ?? 0.93 * Math.sqrt(s.valvesEx[0]) * s.valvesEx[1]) * mm), valvetrain: s.valvetrain ?? "dohc",
    valves: { intake: { count: s.valvesIn[0], diameter: s.valvesIn[1] * mm }, exhaust: { count: s.valvesEx[0], diameter: s.valvesEx[1] * mm }, profiles: s.vvt ? [cam, idleCam(cam)] : [cam], ...(s.vvt ? { switchRpm: IDLE_CAM.below } : {}), floatRpm: Math.round(s.limiter * 1.06 / 50) * 50 },
    intake: { runnerLength: (s.runner ?? 300) * mm, runnerDiameter: r4((s.runnerDia ?? 0.9 * Math.sqrt(s.valvesIn[0]) * s.valvesIn[1]) * mm), plenumVolume: r4((s.plenum ?? 1.4 * L) / 1000), throttleDiameter: r4((s.throttle ?? 52 * L ** 0.3) * mm), noiseShare: s.turbo ? 0.04 : 0.3, position: s.bike ? [0, 0.1, 0.8] : [0.35, 1.75, 0.7] },
    exhaust: ex, induction: s.turbo ? { type: "turbo", chargeTemp: s.turbo.chargeTemp ?? 315, boostCurve: [[s.turbo.from, 0.05], [s.redline, 0.6]] } : { type: "na", chargeTemp: 303 },
    fuel: { type: "petrol", ...FUEL.petrol, lambdaFull: lam, injection: s.injection }, combustion: { burnBase: s.burn ?? 42, burnPerKrpm: 5, variation: 1, ca50: s.ca50 ?? (s.turbo ? 14 : 9) },
    limits: { idle: s.idle, redline: s.redline, limiterRpm: s.limiter, limiter: "fuel" }, inertia: r4(s.inertia ?? 0.05 + 0.045 * L), reciprocatingMass: r4(0.6 * (one * 1e6 / 500) ** 0.75), frictionScale: s.friction ?? 0.85, wallTemp: 450, ringLeakArea: 1.5e-7,
    starter: { stallTorque: s.bike ? Math.round(40 + 190 * one * 1000) : Math.round(110 + 36 * L + 90 * one * 1000 * Math.max(0, 4 - n)), freeRpm: s.bike ? 200 : 260, ringGearTeeth: Math.min(168, Math.round(102 + 11 * L)) }, timingChainTeeth: 22, reference: { torque: s.torque, power: s.power, source: s.source },
  };
}
