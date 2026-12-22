// Turns a preset into the flat list of numbers that core/config.c reads. Keep the order identical in both files.
import type { EnginePreset } from "./schema.ts";
import { validatePreset } from "./schema.ts";

const MAGIC = 1129466181, VERSION = 2;
const PORT_CELLS = 1; // cell size of exhaust pipes relative to the engine's

export function flattenPreset(p: EnginePreset): Float64Array {
  const { errors } = validatePreset(p);
  if (errors.length) throw new Error(`Preset ${p.id}: ${errors.join("; ")}`);
  const x: number[] = [MAGIC, VERSION], g = p.geometry, ci = p.ignition === "ci";
  const vols = p.exhaust.flatMap(e => (e.type === "volume" || e.type === "catalyst" ? [e] : []));
  const pipes = p.exhaust.filter(e => e.type === "pipe"), turbines = p.exhaust.filter(e => e.type === "turbine");
  const outs = p.exhaust.filter(e => e.type === "outlet");
  const vol = (id: string) => vols.findIndex(v => v.id === id);
  const end = (id: string) => (vol(id) >= 0 ? [0, vol(id)] : [1, outs.findIndex(o => o.id === id)]);

  x.push(p.cylinders.length, +ci, g.bore, g.stroke, g.rod, g.compression, g.pinOffset ?? 0);
  for (const c of p.cylinders) x.push(c.firingAngle, c.bankAngle, c.bankIndex, vol(c.collector), c.axial, c.headerLength);
  const v = p.valves;
  x.push(p.headerDiameter, v.intake.count, v.exhaust.count, v.intake.diameter, v.exhaust.diameter, v.switchRpm ?? 0);
  for (const c of [v.profiles[0], v.profiles[1] ?? v.profiles[0]])
    x.push(c.intakeOpenBTDC, c.intakeCloseABDC, c.exhaustOpenBBDC, c.exhaustCloseATDC, c.intakeLift, c.exhaustLift);
  const i = p.intake;
  x.push(i.runnerLength, i.runnerDiameter, i.plenumVolume, i.throttleDiameter, i.noiseShare);
  x.push(vols.length); for (const e of vols) x.push(e.volume, e.gamma, e.initTemp, 1);
  x.push(pipes.length); for (const e of pipes) x.push(...end(e.from), ...end(e.to), e.length, e.diameter, e.gamma, e.wallTemp, e.initTemp, 1, PORT_CELLS);
  x.push(turbines.length); for (const e of turbines) x.push(vol(e.from), vol(e.to), e.effectiveArea, e.tempRatio);
  x.push(outs.length);
  const b = p.induction, ramp = b.rampRpm ?? [0, 1];
  const bc = b.boostCurve ?? [];
  x.push(bc.length ? Math.max(...bc.map(q => q[1])) : b.boost ?? 0, b.chargeTemp, ...ramp, bc.length, ...bc.flat(), p.fuel.stoichAFR * p.fuel.lambdaFull, p.fuel.stoichAFR, p.fuel.lhv, p.wallTemp);
  const c = p.combustion;
  x.push(ci ? c.startOfCombustion! : c.ca50!, c.burnBase, c.burnPerKrpm, c.variation, p.frictionScale, p.inertia, p.reciprocatingMass);
  x.push(p.limits.idle, p.limits.redline, p.limits.limiterRpm, +(p.limits.limiter === "spark"));
  x.push(p.starter.stallTorque, p.starter.freeRpm, +(p.fuel.injection === "direct"), p.starter.ringGearTeeth, p.timingChainTeeth, p.ringLeakArea);
  x.push(0.6 /* open end correction in radii, spec 12 test 4 */, MAGIC);
  return Float64Array.from(x);
}
