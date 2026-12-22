// Every number of spec 9, the graphs of one engine cycle and the energy balance. All of it is read from the running physics.
import { Plot, Scale, legend, upTo, type Axis, type View } from "./plot.ts";
import { TAB, type CycleTable } from "../sim/core.ts";
import { Kinematics } from "../render/kinematics.ts";
import type { SimClient } from "../sim/client.ts";
import type { EnginePreset } from "../presets/schema.ts";
const $ = <E extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as E, wrap = (a: number, m: number) => ((a % m) + m) % m, DASH = "\u2013";
const make = (tag: string, text = "", cls = "") => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
/** What can only be read from a whole recorded cycle. Angles are degrees after the cylinder's own firing top dead centre. */
export interface CycleFacts { peakAt: number; b10: number; b50: number; b90: number }
export function cycleFacts(t: CycleTable, fire: number[]): CycleFacts {
  const at = (cyl: number, local: number, f: number) => t.cyl[(wrap(Math.round(local + fire[cyl]), 720) * t.nc + cyl) * TAB.fields + f]; let peakAt = 0, n = 0; const b = [0, 0, 0];
  for (let c = 0; c < t.nc; c++) { let top = 0, where = 0; for (let a = -60; a <= 120; a++) { const p = at(c, a, TAB.p); if (p > top) { top = p; where = a; } } peakAt += where / t.nc;
    const hit = [NaN, NaN, NaN]; for (let a = -90, before = 0; a <= 200; a++) { const x = at(c, a, TAB.burn); [0.1, 0.5, 0.9].forEach((s, i) => { if (Number.isNaN(hit[i]) && x >= s && before < s) hit[i] = a - (x - s) / (x - before); }); before = x; } if (hit.every(Number.isFinite)) { n++; hit.forEach((h, i) => (b[i] += h)); } }
  return { peakAt, b10: n ? b[0] / n : NaN, b50: n ? b[1] / n : NaN, b90: n ? b[2] / n : NaN };
}
/** Where the energy of the fuel goes, as shares of 1 and in W. Exhaust is what is left over, unburned fuel of a rich mixture included. */
export function energy(fuelPower: number, brake: number, frictionPower: number, wallPercent: number) { const work = Math.max(0, brake), wall = fuelPower * wallPercent / 100; const parts = [work, wall, 0, frictionPower]; parts[2] = Math.max(0, fuelPower - work - wall - frictionPower); const sum = parts.reduce((a, b) => a + b, 0) || 1; return { watts: parts, share: parts.map(p => p / sum) }; }

type Item = [string, string, () => string, string?];
export class Measure {
  private sim: SimClient; private p!: EnginePreset; private k!: Kinematics; private cells: { t: Text; f: () => string }[] = []; private facts: CycleFacts | null = null; private seen: CycleTable | null = null; private vd = 0;
  private pressure = new Plot($<HTMLCanvasElement>("gPressure")); private pv = new Plot($<HTMLCanvasElement>("gVolume")); private lift = new Plot($<HTMLCanvasElement>("gLift")); private flow = new Plot($<HTMLCanvasElement>("gFlow"));
  private sP = new Scale(); private sPV = new Scale(); private sF = new Scale(); private sL = new Scale(); private cyl = 0; private vol = new Float32Array(721); private x = Float32Array.from({ length: 721 }, (_, i) => i - 360); private y = Array.from({ length: 6 }, () => new Float32Array(721)); private lastAngle = -1; private lastDraw = 0; private bal = [0, 0, 0, 0, 0]; private bars: { box: HTMLElement; pc: Text; kw: Text }[] = [];
  constructor(sim: SimClient) {
    this.sim = sim; const v = sim.get.bind(sim), on = () => v("cycleRpm") > 0, fired = () => on() && v("fuelRate") > 0, num = (x: number, d = 0, ok = on()) => (ok && Number.isFinite(x) ? x.toFixed(d).replace("-", "\u2212") : DASH), pulls = () => fired() && v("power") > 2000;
    const f = (g: (c: CycleFacts) => number, d = 0) => () => num(this.facts ? g(this.facts) : NaN, d, fired()), sp = () => 2 * this.p.geometry.stroke * v("cycleRpm") / 60;
    const groups: [string, Item[]][] = [
      ["At the crank", [["Speed", "rpm", () => num(v("cycleRpm"))], ["Torque", "Nm", () => num(v("torque"))], ["", "lb-ft", () => num(v("torque") * 0.737562)], ["Power", "kW", () => num(v("power") / 1000, 1)], ["", "PS", () => num(v("power") / 735.499)], ["", "hp", () => num(v("power") / 745.7)]]],
      ["Pressure on the pistons", [["Brake (BMEP)", "bar", () => num(v("bmep"), 1), "What reaches the crank, as an average pressure over the power stroke"], ["Indicated (IMEP)", "bar", () => num(v("imep"), 1), "Work of the gas on the pistons, compression and power stroke included"], ["Pumping (PMEP)", "bar", () => num(v("pmep"), 2), "Work for breathing in and out. Negative costs power"], ["Friction (FMEP)", "bar", () => num(v("fmep"), 2)], ["Highest pressure", "bar", () => num(v("pmax"))], ["Its crank angle", "\u00b0 after top", f(c => c.peakAt)]]],
      ["Air and fuel", [["Volumetric efficiency", "%", () => num(v("ve") * 100), "Fresh air caught in the cylinders, compared with their volume at outside pressure"], ["Intake pressure", "bar", () => num(v("map") / 1e5, 2)], ["Boost", "bar", () => num(v("boost"), 2, on() && this.p.induction.type !== "na")], ["Lambda", "", () => num(v("lambda"), 2, fired())], ["Air to fuel", ": 1", () => num(v("lambda") * this.p.fuel.stoichAFR, 1, fired())], ["Burned gas left over", "%", () => num(v("resid") * 100)]]],
      ["Fuel use", [["Fuel flow", "g/s", () => num(v("fuelRate") * 1000, 2)], ["Fuel per kWh", "g", () => num(v("bsfc"), 0, pulls())], ["Efficiency", "%", () => num(v("bte"), 1, pulls())]]],
      ["Burning", [["Spark", "\u00b0 before top", () => num(v("spark"), 0, fired())], ["Half burned", "\u00b0 after top", f(c => c.b50)], ["10 to 90% burned in", "\u00b0", f(c => c.b90 - c.b10)], ["Exhaust gas", "\u00b0C", () => num(v("texh") - 273)]]],
      ["Mechanics and sound", [["Mean piston speed", "m/s", () => num(sp(), 1)], ["Highest piston acceleration", "g", () => num(this.acc() * (v("cycleRpm") * Math.PI / 30) ** 2 / 9.80665)], ["Sound at 1 m", "dB(A)", () => num(sim.health.level, 0)]]],
    ];
    const root = $<HTMLElement>("stats"); for (const [title, items] of groups) { const box = make("div", "", "group"), dl = document.createElement("dl"); box.append(make("h3", title), dl); for (const [label, unit, get, note] of items) { const d = document.createElement("div"), dt = make("dt", label), dd = document.createElement("dd"), t = document.createTextNode(DASH); if (!label) d.className = "again"; if (note) d.title = note; if (title === "Burning" && label === "Spark") dt.id = "sparkName"; dd.append(t, make("small", unit)); if (label) d.append(dt); d.append(dd); dl.append(d); this.cells.push({ t, f: get }); } root.append(box); }
    $<HTMLSelectElement>("cylPick").onchange = () => { this.cyl = +$<HTMLSelectElement>("cylPick").value; this.seen = null; }; $("logScale").onchange = () => { this.seen = null; };
    legend($<HTMLElement>("lgLift"), [{ name: "Intake", color: "--c1" }, { name: "Exhaust", color: "--c2" }]); legend($<HTMLElement>("lgFlow"), [{ name: "Intake, into the cylinder", color: "--c1" }, { name: "Exhaust, out of it", color: "--c2" }]);
    const NAMES = ["Work at the crank", "Heat to the coolant", "Exhaust", "Friction"], bar = $<HTMLElement>("balance"), list = $<HTMLElement>("balanceList"); NAMES.forEach((n, i) => { const b = document.createElement("i"); b.style.background = `var(--c${i + 1})`; bar.append(b); const li = document.createElement("li"), sw = make("i", "", "sw block"), pc = document.createTextNode(DASH), kw = document.createTextNode(""); sw.style.setProperty("--c", `var(--c${i + 1})`); const strong = document.createElement("b"), small = document.createElement("small"); strong.append(pc); small.append(kw); li.append(sw, make("span", n), strong, small); list.append(li); this.bars.push({ box: b, pc, kw }); });
  }
  /** Highest piston acceleration at 1 rad/s, in m per rad^2. */
  private accValue = 0; private acc() { return this.accValue; }
  engine(p: EnginePreset) {
    this.p = p; this.k = new Kinematics(p); this.seen = null; this.facts = null; this.cyl = 0; this.bal.fill(0); const g = p.geometry, area = Math.PI / 4 * g.bore ** 2; this.vd = area * g.stroke * p.cylinders.length; const { sMax } = this.k.dims, vc = area * (sMax - this.low()) / (g.compression - 1);
    for (let i = 0; i <= 720; i++) this.vol[i] = (vc + area * (sMax - this.k.pinHeight(i - 360))) * 1e6; let m = 0; const h = 0.5, R = Math.PI / 180; for (let q = 0; q < 360; q++) m = Math.max(m, Math.abs(this.k.pinHeight(q + h) - 2 * this.k.pinHeight(q) + this.k.pinHeight(q - h)) / (h * R) ** 2); this.accValue = m;
    const s = $<HTMLSelectElement>("cylPick"); s.replaceChildren(...p.cylinders.map((_, i) => new Option(`Cylinder ${i + 1}`, String(i)))); const spark = document.getElementById("sparkName"); if (spark) spark.textContent = p.ignition === "ci" ? "Burning starts" : "Spark"; this.draw(null, null);
  }
  private low() { let m = 1e9; for (let q = 150; q < 210; q++) m = Math.min(m, this.k.pinHeight(q)); return m; }
  /** angle = crank angle on screen, or null while the picture runs in real time. */
  frame(now: number, table: CycleTable | null, angle: number | null) {
    const t = table && table.nc === this.p.cylinders.length ? table : null, moved = angle !== null && Math.abs(angle - this.lastAngle) > 0.2;
    if ((t !== this.seen && now - this.lastDraw > 90) || (moved && now - this.lastDraw > 30)) { this.lastDraw = now; this.lastAngle = angle ?? -1; if (t && t !== this.seen) this.facts = cycleFacts(t, this.p.cylinders.map(c => c.firingAngle)); this.seen = t; this.draw(t, angle); }
  }
  numbers() { for (const c of this.cells) { const s = c.f(); if (c.t.data !== s) c.t.data = s; } this.balance(); }
  private balance() {
    const v = this.sim.get.bind(this.sim), rpm = v("cycleRpm"), q = v("fuelRate") * this.p.fuel.lhv, ok = rpm > 0 && q > 0, e = energy(q, v("power"), v("fmep") * 1e5 * this.vd * rpm / 120, v("heat")); if (ok) e.watts.forEach((w, i) => { this.bal[i] += (w - this.bal[i]) * (this.bal[4] ? 0.25 : 1); }); this.bal[4] = +ok; const sum = this.bal[0] + this.bal[1] + this.bal[2] + this.bal[3] || 1;
    $<HTMLElement>("balance").classList.toggle("off", !ok); this.bars.forEach((b, i) => { const s = this.bal[i] / sum, pc = ok ? `${(s * 100).toFixed(0)}%` : DASH, kw = ok ? `${(this.bal[i] / 1000).toFixed(1)} kW` : ""; b.box.style.flexGrow = String(ok ? s : 0.25); if (b.pc.data !== pc) b.pc.data = pc; if (b.kw.data !== kw) b.kw.data = kw; });
  }
  private draw(t: CycleTable | null, angle: number | null) {
    const n = this.p.cylinders.length, fire = this.p.cylinders[this.cyl].firingAngle, cam = this.sim.get("cam"), [P, IN, EX, LI, LE] = this.y, empty = t ? undefined : "Start the engine to see its cycle"; let top = 1, fl = 1, lo = 0;
    for (let i = 0; i <= 720; i++) { const local = i - 360; LI[i] = this.k.lift(wrap(local, 720), false, cam) * 1000; LE[i] = this.k.lift(wrap(local, 720), true, cam) * 1000; if (t) { const k = (wrap(Math.round(local + fire), 720) * n + this.cyl) * TAB.fields; P[i] = t.cyl[k + TAB.p] / 1e5; IN[i] = t.cyl[k + TAB.flowIn] * 1000; EX[i] = t.cyl[k + TAB.flowEx] * 1000; top = Math.max(top, P[i]); fl = Math.max(fl, IN[i], EX[i]); lo = Math.min(lo, IN[i], EX[i]); } }
    const bands = [{ from: -360, to: -180, name: "Intake" }, { from: -180, to: 0, name: "Compression" }, { from: 0, to: 180, name: "Power" }, { from: 180, to: 360, name: "Exhaust" }], x: Axis = { min: -360, max: 360, ticks: [-360, -180, 0, 180, 360], label: "Crank angle, 0\u00b0 = piston at the top when it fires", fmt: q => `${q}\u00b0` };
    const local = angle === null ? null : wrap(angle - fire + 360, 720), cursor = local === null || !t ? null : { x: local - 360 }, when = (q: number) => `${q.toFixed(0)}\u00b0`, one = (u: string, d: number) => (h: Parameters<NonNullable<View["tip"]>>[0]) => [when(h.x), ...h.rows.map(r => `${r.s.name} ${r.y.toFixed(d)} ${u}`)];
    const yp = this.sP.to(top), pct = (q: number) => String(q);
    this.pressure.draw({ x, y: { min: 0, ...yp, label: "Pressure, bar", fmt: pct }, series: t ? [{ name: "Pressure", color: "--ink", x: this.x, y: P, fill: true }] : [], cursor, bands, empty, tip: one("bar", 1) });
    const yl = this.sL.to(Math.max(this.p.valves.profiles[0].intakeLift, this.p.valves.profiles[0].exhaustLift) * 1000, 3); this.lift.draw({ x, y: { min: 0, ...yl, label: "Valve lift, mm" }, series: [{ name: "Intake", color: "--c1", x: this.x, y: LI }, { name: "Exhaust", color: "--c2", x: this.x, y: LE }], cursor, bands, tip: one("mm", 1) });
    const yf = this.sF.to(fl, 3), step = yf.ticks[1], down = lo < -0.02 * yf.max ? Math.ceil(-lo / step) * step : 0; this.flow.draw({ x, y: { min: -down, max: yf.max, ticks: down ? [...Array.from({ length: Math.round(down / step) }, (_, i) => -(i + 1) * step), ...yf.ticks] : yf.ticks, label: "Gas flow, g/s" }, series: t ? [{ name: "Intake", color: "--c1", x: this.x, y: IN }, { name: "Exhaust", color: "--c2", x: this.x, y: EX }] : [], cursor, bands, empty, tip: one("g/s", 0) });
    const log = $("logScale").checked, vmax = Math.max(...this.vol), vmin = Math.min(...this.vol), dec = (a: number, b: number) => { const out: number[] = []; for (let e = 10 ** Math.floor(Math.log10(a)); e <= b; e *= 10) for (const m of [1, 2, 5]) if (m * e >= a && m * e <= b) out.push(m * e); return out; }, ypv = this.sPV.to(top), nx = upTo(vmax * 1.02, 5);
    const ax: Axis = log ? { min: vmin * 0.9, max: vmax * 1.1, ticks: dec(vmin * 0.9, vmax * 1.1), log, label: "Gas volume, cm\u00b3" } : { min: 0, max: nx.max, ticks: nx.ticks, label: "Gas volume, cm\u00b3" }, ay: Axis = log ? { min: 0.2, max: Math.max(20, top * 1.3), ticks: dec(0.2, Math.max(20, top * 1.3)), log, label: "Pressure, bar" } : { min: 0, ...ypv, label: "Pressure, bar" };
    const i0 = local === null ? 0 : Math.round(local); this.pv.draw({ x: ax, y: ay, series: t ? [{ name: "Pressure", color: "--ink", x: this.vol, y: P }] : [], cursor: local === null || !t ? null : { x: this.vol[i0], y: P[i0] }, empty, loop: true, tip: h => { const i = h.rows[0].i; return [`${this.vol[i].toFixed(0)} cm\u00b3`, `Pressure ${P[i].toFixed(P[i] < 10 ? 2 : 0)} bar`, `at ${when(i - 360)}, ${bands[Math.min(3, Math.floor(i / 180))].name.toLowerCase()}`]; } });
  }
}
