// Turns a preset into the flat list of numbers that core/config.c reads. Keep the order identical in both files.
import type { EnginePreset } from "./schema.ts";
import { validatePreset } from "./schema.ts"; import { plainCar } from "./cars.ts";

const MAGIC = 1129466181, VERSION = 7;
const WOOL = 20; // m2/s, full damping wool. Takes about 14 dB per metre off a note of 750 Hz in hot gas and 1.5 dB off one of 250 Hz [T]
const END = 0.73; // end correction of both ends of a resonator neck together, in diameters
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

  const rot = p.rotary, two = p.twoStroke, turn = rot ? 2 / 3 : 1; // chamber degrees per degree of the shaft, see core/crank.h
  const chambers = rot ? p.cylinders.flatMap((c, r) => [0, 1, 2].map(k => ({ ...c, firingAngle: ((c.firingAngle + 360 * k) % 1080) * turn, axial: r }))) : p.cylinders;
  x.push(chambers.length, +ci, rot ? 1 : two ? 2 : 0, g.bore, g.stroke, g.rod, g.compression, g.pinOffset ?? 0);
  for (const c of chambers) x.push(c.firingAngle, c.bankAngle, c.bankIndex, vol(c.collector), c.axial, c.headerLength);
  const v = p.valves;
  x.push(p.headerDiameter, v.intake.count, v.exhaust.count, v.intake.diameter, v.exhaust.diameter, two ? (two.exhaust.opensLow ? two.exhaust.switchRpm ?? 0 : 0) : v.switchRpm ?? 0);
  for (const c of [v.profiles[0], v.profiles[1] ?? v.profiles[0]])
    x.push(c.intakeOpenBTDC * turn, c.intakeCloseABDC * turn, c.exhaustOpenBBDC * turn, c.exhaustCloseATDC * turn, c.intakeLift, c.exhaustLift);
  const i = p.intake;
  x.push(i.runnerLength, i.runnerDiameter, i.plenumVolume, i.throttleDiameter, i.noiseShare);
  // The extra parts come last, so everything that belongs to p.exhaust keeps its place in the tables of the core
  const extra = p.exhaustParts ?? {}, wool = (id: string) => (/^(link|tail)\d$/.test(id) ? WOOL * (extra.wool ?? 0) : 0), lines = pipes.filter(e => /^mid\d$/.test(e.id)).map(e => ({ mid: e, i: e.id.slice(3) })), res = extra.resonator, side = extra.sidePipe, necks: number[][] = [], more: number[][] = [];
  const taps = vols.length + (res ? lines.length : 0), hang = res || side ? lines : []; // places on the first pipe where the resonator and the side pipe hang
  if (res) lines.forEach((l, k) => necks.push([taps + k, vols.length + k, Math.PI / 4 * res.neckDiameter ** 2, res.neckLength + END * res.neckDiameter]));
  for (const [k, l] of lines.entries()) { const tail = pipes.find(e => e.id === `tail${l.i}`), a = vol(`muffA${l.i}`), m = l.mid;
    if (side) more.push([0, taps + k, 2, 0, side.length, side.diameter, m.gamma, m.wallTemp, m.initTemp, 1, PORT_CELLS, 0, 0]);
    if (extra.valve && tail && a >= 0) more.push([0, a, ...end(tail.to), 0.25 + tail.length, tail.diameter, tail.gamma, tail.wallTemp, tail.initTemp, 1, PORT_CELLS, 0, 1]); }
  x.push(vols.length + necks.length); for (const e of vols) x.push(e.volume, e.gamma, e.initTemp, 1); for (const _ of necks) x.push(res!.volume, 1.33, 500, 1);
  x.push(pipes.length + more.length); for (const e of pipes) x.push(...end(e.from), ...end(e.to), e.length, e.diameter, e.gamma, e.wallTemp, e.initTemp, 1, PORT_CELLS, wool(e.id), 0); for (const q of more) x.push(...q);
  x.push(hang.length, ...hang.flatMap(l => [pipes.indexOf(l.mid), extra.place ?? 0.5]));
  x.push(necks.length, ...necks.flat(), extra.valve?.opensAt ?? 0);
  x.push(turbines.length); for (const e of turbines) x.push(vol(e.from), vol(e.to), e.effectiveArea, e.tempRatio, (p.induction.stages ?? []).findIndex(q => q.id === e.stage), e.area ?? e.effectiveArea, e.minArea ?? e.area ?? e.effectiveArea, e.wastegateArea ?? 0);
  x.push(outs.length);
  const b = p.induction, bc = b.boostCurve ?? [], ch = b.charge ?? [], st = b.stages ?? [];
  const place = (id: string) => (id === "air" ? -1 : id === "plenum" ? 0 : 1 + ch.findIndex(q => q.id === id));
  x.push(bc.length ? Math.max(...bc.map(q => q[1])) : b.boost ?? 0, b.chargeTemp, bc.length, ...bc.flat());
  x.push(ch.length, ...ch.map(q => q.volume), place(b.throttle?.from ?? "air"), place(b.throttle?.to ?? "plenum"), st.length);
  for (const q of st) x.push(["turbo", "centrifugal", "roots", "screw"].indexOf(q.type), place(q.from), place(q.to), q.inertia, q.efficiency, q.wheelRadius ?? 0, q.ductArea ?? 0, q.ductLength ?? 1, q.intercooler?.effectiveness ?? 0, q.intercooler?.loss ?? 0,
    q.turbineRadius ?? 0, q.turbineEfficiency ?? 0.7, q.ratio ?? 0, q.displacement ?? 0, q.lobes ?? 0, q.leakArea ?? 0, q.bypassArea ?? 0, q.assist ?? 0, q.onRpm ?? 0, q.offRpm ?? 0);
  x.push(["none", "recirculate", "vent"].indexOf(b.relief?.type ?? "none"), b.relief?.area ?? 0, b.relief?.openAt ?? 0);
  x.push(p.fuel.stoichAFR * p.fuel.lambdaFull, p.fuel.stoichAFR, p.fuel.lhv, p.wallTemp, p.fuel.octane ?? 95, p.fuel.latent ?? 350e3 /* J/kg, petrol */, p.combustion.holdOut ?? 1, (p.combustion.later ?? []).length, ...(p.combustion.later ?? []).flatMap(q => [q[0], q[1] * turn]));
  const c = p.combustion;
  x.push((ci ? c.startOfCombustion! : c.ca50!) * turn, c.burnBase * turn, c.burnPerKrpm * turn, c.variation, p.frictionScale, p.inertia, p.reciprocatingMass);
  x.push(p.limits.idle, p.limits.redline, p.limits.limiterRpm, +(p.limits.limiter === "spark"));
  x.push(p.starter.stallTorque, p.starter.freeRpm, +(p.fuel.injection === "direct"), p.starter.ringGearTeeth, p.timingChainTeeth, p.ringLeakArea);
  x.push(rot?.heat ?? 1, rot?.burned ?? 1, rot?.eccentricity ?? 0, rot?.radius ?? 0, rot?.width ?? 0, rot?.apexGap ?? 0, rot?.ports.length ?? 0);
  for (const q of rot?.ports ?? []) x.push(+(q.side === "exhaust"), ...(q.side === "intake" ? [360 + q.opens * turn, 540 + q.closes * turn] : [180 - q.opens * turn, 360 - q.closes * turn]), q.area, q.ramp * turn, q.onRpm ?? 0);
  x.push(...(two ? [two.exhaust.opens, two.exhaust.opensLow ?? two.exhaust.opens, two.exhaust.width, two.transfer.opens, two.transfer.width, two.crankcaseCompression, two.reed.area, two.reed.frequency, two.reed.fullAt, two.scavenging] : [0, 0, 0, 0, 0, 0, 0, 0, 0, 1]));
  x.push(two?.pipe.length ?? 0, ...(two?.pipe ?? []).flatMap(q => [q.length, q.from, q.to]), two ? 0.7 /* a tuned pipe needs finer cells. At 0.5 the hottest gas crosses more than one cell per step and the calculation fails */ : 1);
  const inj = p.diesel; x.push(...(inj ? [inj.duration, inj.pilot, inj.pilotLead, inj.start, inj.advancePerKrpm, inj.mixing] : [0, 0, 0, 0, 0, 0]));
  const car = p.vehicle ?? plainCar(p.limits.redline); x.push(car.mass, car.dragArea, car.rolling, car.wheelRadius, car.efficiency, car.grip, car.final, car.shiftTime, car.gears.length, ...car.gears);
  x.push(0.6 /* open end correction in radii, spec 12 test 4 */, MAGIC);
  return Float64Array.from(x);
}
