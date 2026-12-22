import { GROUPS, PRESETS } from "../presets/index.ts";
import { SimClient } from "../sim/client.ts";
import type { MixSettings } from "../audio/mixer.ts";
import { Dial } from "./dial.ts";
import { Spectrum } from "./spectrum.ts";
import { TuningPanel } from "./tuning.ts";
import { Stage } from "./stage.ts";

const $ = <T extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as T;
let preset = PRESETS[0]; const sim = new SimClient(preset);
const dial = new Dial($<SVGSVGElement>("dial")), spec = new Spectrum($<HTMLCanvasElement>("spectrum"), $<HTMLElement>("read"));
const start = $<HTMLButtonElement>("start"), stop = $<HTMLButtonElement>("stop"), floor = $<HTMLButtonElement>("floor"), pedal = $("pedal"), target = $("target"), latch = $("latch");

// numbers shown below the dial: label, unit, value. Averages over whole cycles come from the core.
type Row = [string, string, () => string]; const v = sim.get.bind(sim), on = () => v("cycleRpm") > 0;
const num = (x: number, d = 0) => (on() && Number.isFinite(x) ? x.toFixed(d).replace("-", "\u2212") : "\u2013");
const ROWS: Row[] = [
  ["Torque", "Nm", () => num(v("torque"))], ["Power", "kW", () => num(v("power") / 1000, 1)], ["Volumetric efficiency", "%", () => num(v("ve") * 100)],
  ["Peak pressure", "bar", () => num(v("pmax"))], ["Manifold pressure", "bar", () => num(v("map") / 1e5, 2)], ["Lambda", "", () => (v("fuelRate") > 0 ? num(v("lambda"), 2) : "\u2013")],
  ["Exhaust gas", "\u00b0C", () => num(v("texh") - 273)], ["Fuel flow", "g/s", () => num(v("fuelRate") * 1000, 2)], ["Fuel per kWh", "g", () => (v("power") > 2000 && v("fuelRate") > 0 ? num(v("bsfc")) : "\u2013")],
  ["Brake efficiency", "%", () => (v("power") > 2000 && v("fuelRate") > 0 ? num(v("bte"), 1) : "\u2013")], ["Mean pressure (BMEP)", "bar", () => num(v("bmep"), 1)], ["Residual gas", "%", () => num(v("resid") * 100)],
];
const cells = ROWS.map(([label, unit]) => { const d = document.createElement("div"), t = document.createElement("dt"), b = document.createElement("dd"), n = document.createTextNode("\u2013"), u = document.createElement("small"); t.textContent = label; u.textContent = unit; b.append(n, u); d.append(t, b); $<HTMLElement>("stats").append(d); return n; });

for (const g of GROUPS) { const o = document.createElement("optgroup"); o.label = g.name; o.append(...g.presets.map(p => new Option(p.name, p.id))); $("engine").append(o); }
const stage = new Stage(sim);
const tuning = new TuningPanel(f => sim.tune(f));
function show() {
  stage.engine(preset);
  tuning.engine(preset.id, preset.fuel.injection === "direct");
  $<HTMLElement>("about").textContent = `${preset.description}.`; dial.scale(preset.limits.redline, preset.limits.limiterRpm);
  target.min = String(Math.ceil((preset.limits.idle + 100) / 50) * 50); target.max = String(preset.limits.redline); if (+target.value > preset.limits.redline) target.value = String(preset.limits.redline); setTarget();
}
function setPedal(x: number) { pedal.value = String(x); $<HTMLElement>("pedalOut").textContent = `${Math.round(x)}%`; sim.control("pedal", x / 100); }
function setTarget() { $<HTMLElement>("targetOut").textContent = `${target.value} rpm`; sim.control("target", +target.value); }
function message(s: string) { $<HTMLElement>("health").textContent = s; }

let wanted = false, starting = false;
async function ignition(go: boolean) {
  if (go) {
    if (starting) return; starting = true; start.disabled = true;
    try { await sim.start(); sim.control("variation", +$("variation").checked); sim.control("mode", +mode()); setPedal(+pedal.value); setTarget(); if (+quality.value) sim.quality(+quality.value); sim.control("ignition", 1); sim.control("starter", 1); wanted = true; }
    catch (e) { message(`The sound could not start: ${(e as Error).message}`); start.disabled = false; }
    starting = false;
  } else { sim.control("starter", 0); sim.control("ignition", 0); wanted = false; }
}
const mode = () => document.querySelector<HTMLInputElement>("input[name=mode]:checked")!.value, quality = $<HTMLSelectElement>("quality");
start.onclick = () => ignition(true); stop.onclick = () => ignition(false);
$<HTMLSelectElement>("engine").onchange = e => { preset = PRESETS.find(p => p.id === (e.target as HTMLSelectElement).value)!; wanted = false; if (!latch.checked) setPedal(0); sim.load(preset); show(); };

pedal.oninput = () => setPedal(+pedal.value);
const letGo = () => { if (!latch.checked && !keys.size) setPedal(0); };
pedal.onpointerup = pedal.onpointercancel = letGo; latch.onchange = letGo;
const full = (x: boolean) => { floor.classList.toggle("on", x); if (x) { before = +pedal.value; setPedal(100); } else setPedal(latch.checked ? before : 0); }; let before = 0;
floor.onpointerdown = e => { floor.setPointerCapture(e.pointerId); full(true); }; floor.onpointerup = floor.onpointercancel = () => full(false); floor.oncontextmenu = e => e.preventDefault();
const keys = new Set<string>();
addEventListener("keydown", e => {
  const t = e.target as HTMLElement; if (e.ctrlKey || e.metaKey || e.altKey || t.tagName === "SELECT") return;
  if (e.code === "KeyE" && !e.repeat) ignition(!wanted);
  else if (e.code === "Space" && t.tagName !== "BUTTON" && (t as HTMLInputElement).type !== "checkbox" && (t as HTMLInputElement).type !== "radio") { e.preventDefault(); if (!e.repeat) { keys.add("Space"); full(true); } }
  else if ((e.code === "ArrowUp" || e.code === "ArrowDown") && (t === document.body || t === pedal)) { e.preventDefault(); latch.checked = true; setPedal(Math.min(100, Math.max(0, +pedal.value + (e.code === "ArrowUp" ? 4 : -4)))); }
});
addEventListener("keyup", e => { if (e.code === "Space" && keys.delete("Space")) full(false); });
addEventListener("blur", () => { if (keys.delete("Space")) full(false); });
for (const r of document.querySelectorAll<HTMLInputElement>("input[name=mode]")) r.onchange = () => { document.querySelector<HTMLElement>(".target")!.hidden = mode() !== "1"; if (mode() === "1") latch.checked = true; sim.control("mode", +mode()); };
target.oninput = setTarget;

const LEVELS = ["volume", "exhaust", "intake", "mechanical"] as const;
const sendMix = () => { const m: Partial<MixSettings> = { listener: $<HTMLSelectElement>("listener").value as MixSettings["listener"], surroundings: $<HTMLSelectElement>("surroundings").value as MixSettings["surroundings"], smallSpeakers: $("small").checked }; for (const k of LEVELS) m[k] = +$(k).value / 100; sim.setMix(m); };
for (const id of [...LEVELS, "listener", "surroundings", "small"]) $(id).addEventListener("input", sendMix);
$("variation").onchange = () => sim.control("variation", +$("variation").checked); quality.onchange = () => { if (sim.ready) sim.quality(+quality.value); };

show(); sendMix(); let tick = 0;
function frame(now = performance.now()) {
  sim.update(); stage.frame(now); const state = sim.state;
  dial.set(v("rpm"), Math.max(0, Math.round((v("state") === 3 ? v("cycleRpm") : v("rpm")) / 10) * 10), v("cut") === 1 && state === "Running" ? "Rev limiter" : state);
  spec.draw(sim.analyser, v("rpm"), preset.cylinders.length);
  if (tick++ % 8 === 0) {
    ROWS.forEach((r, i) => { const t = r[2](); if (cells[i].data !== t) cells[i].data = t; });
    const running = state === "Running" || state === "Cranking"; if (!starting) start.disabled = running; stop.disabled = !(wanted || running);
    if (sim.ready) { const h = sim.health; message(`Physics uses ${(h.load * 100).toFixed(0)}% of one processor core. Sound buffer ${(h.buffer * 1000).toFixed(0)} ms, ${h.underruns} gaps, passed through ${h.mode}.${h.quality < 0 && +quality.value >= 0 ? " This device is slow, so the light detail level is active." : ""}`); }
  }
  requestAnimationFrame(frame);
}
frame();
Object.assign(globalThis, { sim, stage }); // for automated browser tests
