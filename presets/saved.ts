// The file format for engines that users build. A file can come from anywhere, so every field is checked for type and range and everything unknown is dropped.
import type { EnginePreset } from "./schema.ts"; import { validatePreset } from "./schema.ts";
export const FORMAT = "ice-sim-engine", FORMAT_VERSION = 1, MAX_TEXT = 200_000;
export interface OwnEngine { format: typeof FORMAT; version: number; /** id of the engine it was built from */ base: string; preset: EnginePreset }
class Bad extends Error {}
type Check = (x: unknown, at: string) => unknown;
const N = (min: number, max: number): Check => (x, at) => { if (typeof x !== "number" || !Number.isFinite(x)) throw new Bad(`"${at}" is not a number`); if (x < min || x > max) throw new Bad(`"${at}" is ${x}, but must lie between ${min} and ${max}`); return x; };
const S = (len: number): Check => (x, at) => { if (typeof x !== "string") throw new Bad(`"${at}" is not a text`); return x.slice(0, len); };
const ID: Check = (x, at) => { if (typeof x !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(x) || x === "__proto__") throw new Bad(`"${at}" is not a valid name`); return x; };
const E = (...v: string[]): Check => (x, at) => { if (typeof x !== "string" || !v.includes(x)) throw new Bad(`"${at}" must be one of ${v.join(", ")}`); return x; };
const A = (c: Check, min: number, max: number): Check => (x, at) => { if (!Array.isArray(x) || x.length < min || x.length > max) throw new Bad(`"${at}" must be a list of ${min} to ${max}`); return x.map((q, i) => c(q, `${at} ${i + 1}`)); };
const T = (...c: Check[]): Check => (x, at) => { if (!Array.isArray(x) || x.length !== c.length) throw new Bad(`"${at}" must be a list of ${c.length}`); return c.map((q, i) => q(x[i], at)); };
/** Names that end with ? may be missing. */
const O = (f: Record<string, Check>): Check => (x, at) => { if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Bad(`"${at}" is missing`); const out: Record<string, unknown> = {}, src = x as Record<string, unknown>;
  for (const k in f) { const opt = k.endsWith("?"), key = opt ? k.slice(0, -1) : k, has = Object.hasOwn(src, key) && src[key] !== undefined; if (!has) { if (opt) continue; throw new Bad(`"${at ? `${at}, ` : ""}${key}" is missing`); } out[key] = f[k](src[key], at ? `${at}, ${key}` : key); } return out; };
const area = N(0, 0.05), dia = N(0.01, 0.2), gamma = N(1.1, 1.67), temp = N(200, 1500), deg = N(-180, 200), pos = T(N(-20, 20), N(-20, 20), N(-20, 20)), rpm = N(100, 25000), ends = { from: ID, to: ID };
const NODES: Record<string, Check> = {
  volume: O({ id: ID, type: E("volume"), volume: N(5e-5, 0.2), gamma, initTemp: temp }), catalyst: O({ id: ID, type: E("catalyst"), volume: N(5e-5, 0.2), gamma, initTemp: temp }),
  pipe: O({ id: ID, type: E("pipe"), length: N(0.02, 10), diameter: dia, gamma, wallTemp: temp, initTemp: temp, ...ends }), outlet: O({ id: ID, type: E("outlet"), position: pos }),
  turbine: O({ id: ID, type: E("turbine"), effectiveArea: N(1e-6, 0.02), tempRatio: N(0.3, 1), "stage?": ID, "area?": N(1e-6, 0.02), "minArea?": N(1e-7, 0.02), "wastegateArea?": area, ...ends }) };
const node: Check = (x, at) => { const t = (x as { type?: unknown } | null)?.type; if (typeof t !== "string" || !Object.hasOwn(NODES, t)) throw new Bad(`"${at}" has an unknown type`); return NODES[t](x, at); };
const profile = O({ name: S(40), intakeOpenBTDC: deg, intakeCloseABDC: deg, exhaustOpenBBDC: deg, exhaustCloseATDC: deg, intakeLift: N(0.001, 0.03), exhaustLift: N(0.001, 0.03) }), valve = O({ count: N(1, 4), diameter: N(0.008, 0.13) });
const stage = O({ id: ID, type: E("turbo", "roots", "screw", "centrifugal"), ...ends, inertia: N(1e-7, 0.1), efficiency: N(0.2, 0.95), "wheelRadius?": N(0.008, 0.15), "ductArea?": N(1e-5, 0.05), "ductLength?": N(0.05, 10), "turbineRadius?": N(0.006, 0.15), "turbineEfficiency?": N(0.2, 0.95), "ratio?": N(0.2, 40), "displacement?": N(1e-6, 0.02), "lobes?": N(2, 8), "leakArea?": area, "bypassArea?": area,
  "intercooler?": O({ effectiveness: N(0, 1), loss: N(0, 1e8) }), "assist?": N(0, 5e4), "onRpm?": N(0, 25000), "offRpm?": N(0, 25000) });
const port = O({ name: S(40), side: E("intake", "exhaust"), opens: deg, closes: deg, area: N(1e-5, 0.01), ramp: N(5, 150), "onRpm?": N(0, 25000) }), points = A(T(rpm, N(0, 20000)), 0, 40);
const PRESET = O({
  id: ID, name: S(60), "description?": S(300), kind: E("piston4", "piston2", "wankel"), ignition: E("si", "ci"),
  "rotary?": O({ eccentricity: N(0.004, 0.04), radius: N(0.03, 0.25), width: N(0.02, 0.25), apexGap: N(0, 1e-4), ports: A(port, 2, 8), heat: N(0.1, 5), burned: N(0.3, 1.2) }),
  "twoStroke?": O({ exhaust: O({ opens: deg, "opensLow?": deg, "switchRpm?": rpm, width: N(0.003, 0.2) }), transfer: O({ opens: deg, width: N(0.003, 0.4) }), crankcaseCompression: N(1.1, 2.2), reed: O({ area: N(1e-5, 0.01), frequency: N(20, 2000), fullAt: N(500, 1e5) }), scavenging: N(1, 10), pipe: A(O({ length: N(0.02, 3), from: dia, to: dia }), 1, 8) }),
  "diesel?": O({ duration: N(2e-4, 0.01), pilot: N(0, 1e-4), pilotLead: N(0, 0.01), start: N(-30, 30), advancePerKrpm: N(-5, 20), mixing: N(5e-5, 0.01) }),
  geometry: O({ bore: N(0.03, 0.2), stroke: N(0.03, 0.25), rod: N(0.04, 0.5), compression: N(4, 25), "pinOffset?": N(-0.01, 0.01), "boreSpacing?": N(0.03, 0.4) }),
  cylinders: A(O({ bankAngle: N(-180, 180), firingAngle: N(0, 720), bankIndex: N(0, 1), axial: N(0, 15), headerLength: N(0.03, 3), collector: ID }), 1, 16), headerDiameter: dia, "valvetrain?": E("dohc", "sohc", "ohv"),
  valves: O({ intake: valve, exhaust: valve, profiles: A(profile, 1, 2), "switchRpm?": rpm, floatRpm: N(500, 60000) }), intake: O({ runnerLength: N(0.03, 1.5), runnerDiameter: dia, plenumVolume: N(5e-5, 0.1), throttleDiameter: dia, noiseShare: N(0, 1), position: pos }), exhaust: A(node, 2, 40),
  induction: O({ type: E("na", "turbo", "roots", "screw", "centrifugal", "twincharged"), chargeTemp: N(220, 500), "boost?": N(0, 4), "boostCurve?": A(T(rpm, N(0, 4)), 2, 8), "charge?": A(O({ id: ID, volume: N(5e-5, 0.1) }), 0, 2), "stages?": A(stage, 0, 3), "throttle?": O(ends), "relief?": O({ type: E("none", "recirculate", "vent"), area, openAt: N(0, 1e6) }) }),
  fuel: O({ type: S(20), lhv: N(1e7, 6e7), stoichAFR: N(5, 20), lambdaFull: N(0.6, 3), injection: E("port", "direct"), "octane?": N(60, 120), "latent?": N(1e5, 2e6) }),
  combustion: O({ "ca50?": N(-10, 60), "startOfCombustion?": N(-40, 40), burnBase: N(10, 150), burnPerKrpm: N(-5, 20), variation: N(0, 3), "holdOut?": N(0.2, 60), "later?": A(T(rpm, N(0, 30)), 0, 8) }),
  limits: O({ idle: N(300, 5000), redline: rpm, limiterRpm: rpm, limiter: E("fuel", "spark") }), inertia: N(5e-4, 50), reciprocatingMass: N(0, 20), frictionScale: N(0.2, 3), wallTemp: N(300, 700), ringLeakArea: N(0, 1e-5), starter: O({ stallTorque: N(1, 10000), freeRpm: N(50, 2000), ringGearTeeth: N(20, 400) }), timingChainTeeth: N(0, 200),
  "exhaustParts?": O({ "resonator?": O({ volume: N(1e-4, 0.05), neckLength: N(0.01, 1), neckDiameter: N(0.001, 0.2) }), "sidePipe?": O({ length: N(0.05, 5), diameter: N(0.01, 0.15) }), "place?": N(0, 1), "wool?": N(0, 1), "valve?": O({ opensAt: N(500, 20000) }) }),
  "vehicle?": O({ name: S(60), mass: N(50, 80000), dragArea: N(0.05, 15), rolling: N(0.001, 0.1), wheelRadius: N(0.08, 1), efficiency: N(0.5, 1), grip: N(0.1, 3), final: N(0.5, 20), gears: A(N(0.2, 30), 1, 12), shiftTime: N(0, 2) }),
  reference: O({ torque: points, power: points, source: S(600) }) });
export const pack = (preset: EnginePreset, base: string): OwnEngine => ({ format: FORMAT, version: FORMAT_VERSION, base, preset });
/** Reads a saved engine from a parsed file. */
export function check(x: unknown): { engine: OwnEngine } | { error: string } {
  try {
    const o = x as Partial<OwnEngine> | null; if (typeof o !== "object" || o === null || o.format !== FORMAT) return { error: "This is not an engine file from this program." };
    if (typeof o.version !== "number" || o.version > FORMAT_VERSION) return { error: "This file comes from a newer version of the program." };
    const preset = PRESET(o.preset, "") as EnginePreset, bad = validatePreset(preset).errors; if (bad.length) return { error: `This engine cannot run: ${bad[0]}.` };
    return { engine: pack(preset, typeof o.base === "string" && /^[A-Za-z0-9_]{1,40}$/.test(o.base) ? o.base : "") };
  } catch (e) { if (e instanceof Bad) return { error: `Something in this file is wrong: ${e.message}.` }; throw e; }
}
export function read(text: string): { engine: OwnEngine } | { error: string } { if (text.length > MAX_TEXT) return { error: "This file is far too large for an engine." }; let x: unknown; try { x = JSON.parse(text); } catch { return { error: "This file cannot be read. Its text is damaged or it is of another kind." }; } return check(x); }
/** A new engine for the library, built from another one. Published figures belong to the original, so they are left out. */
export function derive(p: EnginePreset, id: string, name: string): EnginePreset { return { ...structuredClone(p), id, name, reference: { torque: [], power: [], source: "" } }; }
