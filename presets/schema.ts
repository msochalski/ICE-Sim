// Preset format, spec 10.4. SI units: metres, m2, m3, kg, K, J/kg. Angles in crank degrees.
export type Ends = { from: string; to: string };
export type ExhaustNode =
  | { id: string; type: "volume" | "catalyst"; volume: number /* m3 */; gamma: number; initTemp: number /* K */ }
  | ({ id: string; type: "pipe"; length: number; diameter: number; gamma: number; wallTemp: number; initTemp: number } & Ends)
  | ({ id: string; type: "turbine"; effectiveArea: number /* m2, Cd included. Turbine and wastegate as one nozzle, only for the bench with fixed boost */; tempRatio: number;
       stage?: string /* the turbo it drives */; area?: number /* m2, the turbine as a nozzle */; minArea?: number /* m2, with closed vanes (VGT) */; wastegateArea?: number /* m2, fully open */ } & Ends)
  | { id: string; type: "outlet"; position: Vec3 };
/** Car axes: x right, y forward, z up, metres from the middle of the car at ground level. */
export type Vec3 = [number, number, number];

export interface CamProfile { // seat-to-seat timing in crank degrees, lift in m. Never use "at 0.050 inch" durations here.
  name: string; intakeOpenBTDC: number; intakeCloseABDC: number; exhaustOpenBBDC: number; exhaustCloseATDC: number;
  intakeLift: number; exhaustLift: number;
}
/** One compressor between two places on the intake side: "air", a charge volume or "plenum". */
export interface Stage {
  id: string; type: "turbo" | "roots" | "screw" | "centrifugal"; from: string; to: string;
  inertia: number /* kg m2 */; efficiency: number /* best value of the compressor */;
  wheelRadius?: number /* m, impeller tip, turbo and centrifugal */; ductArea?: number /* m2 */; ductLength?: number /* m */;
  turbineRadius?: number /* m */; turbineEfficiency?: number;
  ratio?: number /* rotor turns per crank turn */; displacement?: number /* m3 per rotor turn, Roots and screw */; lobes?: number; leakArea?: number /* m2 */; bypassArea?: number /* m2 */;
  intercooler?: { effectiveness: number; loss: number /* Pa per (kg/s)^2 */ };
  assist?: number /* W, electric motor on a turbo shaft */; onRpm?: number; offRpm?: number /* engine speeds between which it works */;
}
export interface Induction {
  type: "na" | "turbo" | "roots" | "screw" | "centrifugal" | "twincharged";
  chargeTemp: number /* K, only for the bench with fixed boost, and the inlet of a naturally aspirated engine */;
  boost?: number /* bar above ambient, the same at every speed */;
  boostCurve?: [number, number][] /* what the boost control aims for: rpm and bar above ambient at full load, up to 8 points */;
  charge?: { id: string; volume: number /* m3 */ }[]; stages?: Stage[]; throttle?: { from: string; to: string };
  relief?: { type: "none" | "recirculate" | "vent"; area: number /* m2 */; openAt: number /* Pa across the throttle */ };
}

/** Wankel engine, spec 5.3. Angles in degrees of the shaft: intake after TDC and after BDC, exhaust before BDC and before TDC. */
export interface Rotary {
  eccentricity: number; radius: number /* rotor centre to tip */; width: number /* m */; apexGap: number /* m2 past one apex seal */;
  ports: { name: string; side: "intake" | "exhaust"; opens: number; closes: number; area: number /* m2, flow losses included */; ramp: number /* deg until fully open */; onRpm?: number /* its valve opens above this speed */ }[];
  heat: number /* wall heat relative to a piston engine */; burned: number /* share of the fuel that burns, relative to a piston engine */;
}
/** Two-stroke, spec 5.2. Ports open the given number of degrees after TDC. Widths along the bore wall in m, flow losses included. */
export interface TwoStroke {
  exhaust: { opens: number; opensLow?: number /* with the exhaust valve lowered, below switchRpm */; switchRpm?: number; width: number }; transfer: { opens: number; width: number };
  crankcaseCompression: number; reed: { area: number /* m2 */; frequency: number /* Hz */; fullAt: number /* Pa */ }; scavenging: number /* 1 = perfect mixing, more = less fresh gas lost */;
  pipe: { length: number; from: number; to: number }[] /* the expansion chamber as cones and tubes, m */;
}
/** Common rail diesel. */
export interface DieselInjection { duration: number /* s for the full load quantity */; pilot: number /* kg per injection */; pilotLead: number /* s before the main injection */; start: number /* main injection, deg after TDC, negative before it */; advancePerKrpm: number /* deg earlier per 1000 rpm */; mixing: number /* s, how fast fuel and air mix */ }

/** Extra parts in every line of the exhaust, spec 7.5. They need a first pipe called mid0 and mufflers called muffA0 and muffB0. */
export interface ExhaustParts {
  resonator?: { volume: number /* m3 */; neckLength: number; neckDiameter: number } /* a closed can on a short neck */; sidePipe?: { length: number; diameter: number } /* closed at its end */;
  place?: number /* where the two hang on the first pipe, 0 front..1 back, 0.5 if missing */; wool?: number /* 0..1, damping wool around the pipes of the mufflers */; valve?: { opensAt: number /* rpm */ } /* opens a way around the last muffler */;
}

/** What the engine has to move, spec 4.6. */
export interface Vehicle {
  name: string; mass: number /* kg, with driver */; dragArea: number /* m2, drag coefficient times frontal area */; rolling: number /* rolling resistance coefficient */; wheelRadius: number /* m */;
  efficiency: number /* share of the torque that reaches the wheels */; grip: number /* g, highest acceleration the driven tyres allow */; final: number /* ratio behind the gearbox */; gears: number[] /* 1 to 12 */; shiftTime: number /* s without drive while the lever moves, 0 for an automatic or a double clutch */;
}

export interface EnginePreset {
  id: string; name: string; description?: string;
  kind: "piston4" | "piston2" | "wankel" | "opposed";
  ignition: "si" | "ci" | "hcci" | "spcci";
  rotary?: Rotary; twoStroke?: TwoStroke; diesel?: DieselInjection;
  geometry: { /* a rotary fills in values with the same displacement and speed of the gas, see presets/special.ts */ bore: number; stroke: number; rod: number; compression: number; pinOffset?: number;
              boreSpacing?: number /* only for the picture, about 1.13 bores if missing */ };
  cylinders: { bankAngle: number; firingAngle: number; bankIndex: number; axial: number; headerLength: number; collector: string }[];
  headerDiameter: number;
  valvetrain?: "dohc" | "sohc" | "ohv" /* only for the picture, dohc if missing */;
  valves: { intake: { count: number; diameter: number }; exhaust: { count: number; diameter: number };
            profiles: CamProfile[] /* the second one is used below switchRpm */; switchRpm?: number; floatRpm: number };
  intake: { runnerLength: number; runnerDiameter: number; plenumVolume: number; throttleDiameter: number;
            noiseShare: number /* part of the intake sound pressure that leaves the airbox */; position: Vec3 };
  exhaust: ExhaustNode[];
  induction: Induction;
  fuel: { type: string; lhv: number; stoichAFR: number; lambdaFull: number; injection: "port" | "direct"; octane?: number /* RON the maker recommends, petrol engines */; latent?: number /* J/kg to evaporate it, 350e3 if missing */ };
  combustion: { ca50?: number /* deg ATDC, spark ignition */; startOfCombustion?: number /* deg ATDC, diesel */;
                burnBase: number /* deg */; burnPerKrpm: number /* deg per 1000 rpm */; variation: number /* 1 = normal */; holdOut?: number /* how much longer the end gas resists knock than the formula of spec 3.9 says, found by tools/fit-knock.ts */;
                later?: [number, number][] /* base ignition map: rpm and degrees later at full load, up to 8 points, so the recommended fuel does not knock */ };
  limits: { idle: number; redline: number; limiterRpm: number; limiter: "fuel" | "spark" };
  inertia: number /* kg m2 with flywheel */; reciprocatingMass: number /* kg per cylinder */;
  frictionScale: number; wallTemp: number; ringLeakArea: number;
  starter: { stallTorque: number /* Nm at the crank */; freeRpm: number; ringGearTeeth: number };
  timingChainTeeth: number;
  exhaustParts?: ExhaustParts; vehicle?: Vehicle /* a middle-sized car if missing */;
  reference: { torque: [number, number][]; power: [number, number][]; source: string };
}

/** Crank degrees from one firing of a chamber to the next. */
export const cycleOf = (p: EnginePreset) => (p.kind === "wankel" ? 1080 : p.kind === "piston2" ? 360 : 720);
/** Returns errors (the preset cannot run) and warnings. */
export function validatePreset(p: EnginePreset): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  const pos = (v: number, what: string) => { if (!(v > 0) || !Number.isFinite(v)) errors.push(`${what} must be a positive number`); };
  if (p.kind === "opposed") errors.push(`engine kind "${p.kind}" is not built yet`);
  if (p.kind === "wankel" && !p.rotary) errors.push("the rotor data are missing"); if (p.kind === "piston2" && !p.twoStroke) errors.push("the port data are missing");
  if (p.ignition !== "si" && p.ignition !== "ci") errors.push(`ignition "${p.ignition}" is not built yet`);
  const g = p.geometry;
  pos(g.bore, "bore"); pos(g.stroke, "stroke"); pos(g.rod, "rod length"); pos(p.inertia, "inertia");
  pos(p.intake.runnerLength, "runner length"); pos(p.intake.runnerDiameter, "runner diameter");
  if (!(g.compression > 1)) errors.push("compression ratio must be above 1");
  if (g.rod <= g.stroke / 2 + Math.abs(g.pinOffset ?? 0)) errors.push("the rod is too short for this stroke");
  const n = p.cylinders.length;
  if (n < 1 || n > 16) errors.push("1 to 16 cylinders are supported");
  const cycle = cycleOf(p) === 1080 ? 360 : cycleOf(p) /* the three chambers of a rotor fire one turn apart */, f = p.cylinders.map(c => c.firingAngle);
  if (f.some(a => !(a >= 0 && a < cycle))) errors.push(`firing angles must lie in 0 to ${cycle}`);
  else if (n > 1) {
    const s = [...f].sort((a, b) => a - b), gaps = s.map((a, i) => (i + 1 < n ? s[i + 1] : s[0] + cycle) - a);
    if (Math.max(...gaps) > cycle * 0.8) errors.push(`firing angles do not span the ${cycle} degree cycle`);
  }
  if (p.rotary) { const r = p.rotary; pos(r.eccentricity, "eccentricity"); pos(r.radius, "rotor radius"); pos(r.width, "rotor width"); if (r.radius / r.eccentricity < 5) errors.push("the rotor radius must be at least 5 times the eccentricity"); if (n > 5) errors.push("at most 5 rotors are supported");
    if (r.ports.length > 8 || !r.ports.some(q => q.side === "intake") || !r.ports.some(q => q.side === "exhaust")) errors.push("a rotary needs intake and exhaust ports, 8 at most"); }
  if (p.twoStroke) { const q = p.twoStroke; if (!(q.exhaust.opens > 60 && q.exhaust.opens < q.transfer.opens && q.transfer.opens < 170)) errors.push("the exhaust port must open before the transfer ports, both between 60 and 170 degrees"); if (!(q.crankcaseCompression > 1.1 && q.crankcaseCompression < 2.2)) errors.push("crankcase compression must lie between 1.1 and 2.2"); if (q.pipe.length < 1 || q.pipe.length > 8) errors.push("the expansion chamber needs 1 to 8 pieces"); }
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
  const ind = p.induction, ch = ind.charge ?? [], st = ind.stages ?? [], places = new Set(["air", "plenum", ...ch.map(q => q.id)]);
  if (ch.length > 2 || st.length > 3) errors.push("at most 2 charge volumes and 3 compressors are supported");
  for (const q of ch) pos(q.volume, "charge volume");
  for (const e of [...st, ...(ind.throttle ? [ind.throttle] : [])]) if (!places.has(e.from) || !places.has(e.to) || e.from === e.to) errors.push(`the air path "${e.from}" to "${e.to}" does not exist`);
  for (const q of st) { pos(q.inertia, "rotor inertia"); pos(q.efficiency, "compressor efficiency");
    if (q.type === "turbo" || q.type === "centrifugal") { pos(q.wheelRadius ?? 0, "impeller radius"); pos(q.ductArea ?? 0, "duct area"); pos(q.ductLength ?? 0, "duct length"); }
    if (q.type === "roots" || q.type === "screw") pos(q.displacement ?? 0, "supercharger displacement");
    if (q.type !== "turbo") pos(q.ratio ?? 0, "supercharger drive ratio");
    else { pos(q.turbineRadius ?? 0, "turbine radius"); if (!p.exhaust.some(e => e.type === "turbine" && e.stage === q.id)) errors.push(`turbo "${q.id}" has no turbine`); } }
  for (const e of p.exhaust) if (e.type === "turbine" && st.some(q => q.type === "turbo")) { if (!st.some(q => q.id === e.stage)) errors.push(`${e.id} drives no turbo`); pos(e.area ?? 0, "turbine area"); }
  if (st.length && !ind.throttle) errors.push("the place of the throttle is missing");
  const car = p.vehicle; if (car) { pos(car.mass, "mass of the car"); pos(car.wheelRadius, "wheel radius"); pos(car.final, "final drive"); pos(car.grip, "grip"); if (car.gears.length < 1 || car.gears.length > 12 || car.gears.some((q, i) => !(q > 0) || (i > 0 && q >= car.gears[i - 1]))) errors.push("the car needs 1 to 12 gears, each longer than the one before"); }
  const sp = 2 * g.stroke * p.limits.redline / 60;
  if (sp > 27 && !p.rotary) warnings.push(`mean piston speed at the redline is ${sp.toFixed(1)} m/s, above the usual 27 m/s limit`);
  return { errors: [...new Set(errors)], warnings };
}
