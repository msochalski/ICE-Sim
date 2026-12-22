// Preset format, spec 10.4. SI units: metres, m2, m3, kg, K, J/kg. Angles in crank degrees.
export type Ends = { from: string; to: string };
export type ExhaustNode =
  | { id: string; type: "volume" | "catalyst"; volume: number /* m3 */; gamma: number; initTemp: number /* K */ }
  | ({ id: string; type: "pipe"; length: number; diameter: number; gamma: number; wallTemp: number; initTemp: number } & Ends)
  | ({ id: string; type: "turbine"; effectiveArea: number /* m2, Cd included */; tempRatio: number } & Ends)
  | { id: string; type: "outlet"; position: Vec3 };
/** Car axes: x right, y forward, z up, metres from the middle of the car at ground level. */
export type Vec3 = [number, number, number];

export interface CamProfile { // seat-to-seat timing in crank degrees, lift in m. Never use "at 0.050 inch" durations here.
  name: string; intakeOpenBTDC: number; intakeCloseABDC: number; exhaustOpenBBDC: number; exhaustCloseATDC: number;
  intakeLift: number; exhaustLift: number;
}
export interface EnginePreset {
  id: string; name: string; description?: string;
  kind: "piston4" | "piston2" | "wankel" | "opposed";
  ignition: "si" | "ci" | "hcci" | "spcci";
  geometry: { bore: number; stroke: number; rod: number; compression: number; pinOffset?: number;
              boreSpacing?: number /* only for the picture, about 1.13 bores if missing */ };
  cylinders: { bankAngle: number; firingAngle: number; bankIndex: number; axial: number; headerLength: number; collector: string }[];
  headerDiameter: number;
  valvetrain?: "dohc" | "sohc" | "ohv" /* only for the picture, dohc if missing */;
  valves: { intake: { count: number; diameter: number }; exhaust: { count: number; diameter: number };
            profiles: CamProfile[] /* the second one is used below switchRpm */; switchRpm?: number; floatRpm: number };
  intake: { runnerLength: number; runnerDiameter: number; plenumVolume: number; throttleDiameter: number;
            noiseShare: number /* part of the intake sound pressure that leaves the airbox */; position: Vec3 };
  exhaust: ExhaustNode[];
  induction: { type: "na" | "turbo" | "roots" | "screw" | "centrifugal"; chargeTemp: number;
               boost?: number /* bar above ambient */; rampRpm?: [number, number];
               boostCurve?: [number, number][] /* rpm and bar above ambient at full load, up to 8 points. Replaces boost and rampRpm */ };
  fuel: { type: string; lhv: number; stoichAFR: number; lambdaFull: number; injection: "port" | "direct" };
  combustion: { ca50?: number /* deg ATDC, spark ignition */; startOfCombustion?: number /* deg ATDC, diesel */;
                burnBase: number /* deg */; burnPerKrpm: number /* deg per 1000 rpm */; variation: number /* 1 = normal */ };
  limits: { idle: number; redline: number; limiterRpm: number; limiter: "fuel" | "spark" };
  inertia: number /* kg m2 with flywheel */; reciprocatingMass: number /* kg per cylinder */;
  frictionScale: number; wallTemp: number; ringLeakArea: number;
  starter: { stallTorque: number /* Nm at the crank */; freeRpm: number; ringGearTeeth: number };
  timingChainTeeth: number;
  reference: { torque: [number, number][]; power: [number, number][]; source: string };
}

/** Returns errors (the preset cannot run) and warnings. */
export function validatePreset(p: EnginePreset): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  const pos = (v: number, what: string) => { if (!(v > 0) || !Number.isFinite(v)) errors.push(`${what} must be a positive number`); };
  if (p.kind !== "piston4") errors.push(`engine kind "${p.kind}" is not built yet`);
  if (p.ignition !== "si" && p.ignition !== "ci") errors.push(`ignition "${p.ignition}" is not built yet`);
  const g = p.geometry;
  pos(g.bore, "bore"); pos(g.stroke, "stroke"); pos(g.rod, "rod length"); pos(p.inertia, "inertia");
  pos(p.intake.runnerLength, "runner length"); pos(p.intake.runnerDiameter, "runner diameter");
  if (!(g.compression > 1)) errors.push("compression ratio must be above 1");
  if (g.rod <= g.stroke / 2 + Math.abs(g.pinOffset ?? 0)) errors.push("the rod is too short for this stroke");
  const n = p.cylinders.length;
  if (n < 1 || n > 16) errors.push("1 to 16 cylinders are supported");
  const cycle = 720, f = p.cylinders.map(c => c.firingAngle);
  if (f.some(a => !(a >= 0 && a < cycle))) errors.push(`firing angles must lie in 0 to ${cycle}`);
  else if (n > 1) {
    const s = [...f].sort((a, b) => a - b), gaps = s.map((a, i) => (i + 1 < n ? s[i + 1] : s[0] + cycle) - a);
    if (Math.max(...gaps) > cycle * 0.8) errors.push(`firing angles do not span the ${cycle} degree cycle`);
  }
  const ids = new Map(p.exhaust.map(e => [e.id, e]));
  if (ids.size !== p.exhaust.length) errors.push("exhaust ids must be unique");
  const isVol = (id: string) => { const t = ids.get(id)?.type; return t === "volume" || t === "catalyst"; };
  for (const c of p.cylinders) { if (!isVol(c.collector)) errors.push(`collector "${c.collector}" is not a volume`); pos(c.headerLength, "header length"); }
  for (const e of p.exhaust) if (e.type === "pipe" || e.type === "turbine") for (const end of [e.from, e.to])
    if (!isVol(end) && !(e.type === "pipe" && ids.get(end)?.type === "outlet")) errors.push(`${e.id}: "${end}" is not a valid connection`);
  if (!p.exhaust.some(e => e.type === "outlet")) errors.push("the exhaust needs at least one outlet");
  if (p.valves.profiles.length < 1 || (p.valves.switchRpm && p.valves.profiles.length < 2)) errors.push("cam profiles are missing");
  if (p.ignition === "si" ? p.combustion.ca50 === undefined : p.combustion.startOfCombustion === undefined) errors.push("combustion timing is missing");
  if (!(p.limits.idle < p.limits.redline && p.limits.redline <= p.limits.limiterRpm)) errors.push("limits must rise from idle to redline to limiter");
  const bc = p.induction.boostCurve; if (bc && (bc.length > 8 || bc.length < 2 || bc.some((q, i) => !(q[0] > 0 && q[1] >= 0 && q[1] < 6) || (i > 0 && q[0] <= bc[i - 1][0])))) errors.push("the boost curve needs 2 to 8 points with rising rpm");
  const sp = 2 * g.stroke * p.limits.redline / 60;
  if (sp > 27) warnings.push(`mean piston speed at the redline is ${sp.toFixed(1)} m/s, above the usual 27 m/s limit`);
  return { errors: [...new Set(errors)], warnings };
}
