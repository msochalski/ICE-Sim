import { GROUPS, PRESETS } from "../presets/index.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { Library, isOwn } from "./library.ts";
import { Builder } from "./builder.ts";
import { DeviceTest } from "./device.ts";
import { Recorder } from "./record.ts";
import { chambers, turnsPerCycle } from "../presets/chambers.ts";
import { SimClient } from "../sim/client.ts";
import type { MixSettings } from "../audio/mixer.ts";
import { Dial } from "./dial.ts";
import { Spectrum } from "./spectrum.ts";
import { TuningPanel } from "./tuning.ts";
import { Stage } from "./stage.ts";
import { Measure } from "./measure.ts";
import { DynoPanel } from "./dyno.ts";
import { BoostPanel } from "./boost.ts";
import { ControlPanel } from "./control.ts";
import { Road } from "./road.ts";

const $ = <T extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as T;
const library = new Library(); let preset: EnginePreset = library.find(library.last) ?? PRESETS[0]; const sim = new SimClient(preset);
const dial = new Dial($<SVGSVGElement>("dial")), spec = new Spectrum($<HTMLCanvasElement>("spectrum"), $<HTMLElement>("read"));
const start = $<HTMLButtonElement>("start"), stop = $<HTMLButtonElement>("stop"), floor = $<HTMLButtonElement>("floor"), pedal = $("pedal"), target = $("target"), latch = $("latch");

const v = sim.get.bind(sim);

const menu = $<HTMLSelectElement>("engine");
function fillMenu() { const own = library.list.map(e => e.preset), groups = [...(own.length ? [{ name: "Your engines", presets: own }] : []), ...GROUPS]; menu.replaceChildren(...groups.map(g => { const o = document.createElement("optgroup"); o.label = g.name; o.append(...g.presets.map(p => new Option(p.name, p.id))); return o; })); menu.value = preset.id; }
const drive = {
  ignite: () => { if (sim.state !== "Running") ignition(true); }, pedal: (x: number) => { latch.checked = true; setPedal(x); },
  dyno: (rpm: number) => { setLoad("1"); target.value = String(rpm); setTarget(); }, free: () => { setLoad("0"); latch.checked = false; } };
const setLoad = (m: string) => { document.querySelector<HTMLInputElement>(`input[name=mode][value='${m}']`)!.checked = true; setMode(); };
const stage = new Stage(sim), measure = new Measure(sim), control = new ControlPanel(sim, drive), dyno = new DynoPanel(sim, () => control.sweep()), boost = new BoostPanel(sim, drive);
const road = new Road(sim), tuning = new TuningPanel(f => sim.tune(f), () => library.list.map(e => e.preset.id));
/** The same engine with other sizes: everything the user has set on the page stays. */
function change(p: EnginePreset, big: boolean) {
  const bare = (q: EnginePreset) => JSON.stringify({ ...q, name: "" }), named = bare(p) === bare(preset); preset = p; if (named) { sim.preset = p; dyno.engine(p); return; }
  sim.change(p); show(big ? "parts" : "sizes");
}
const recorder = new Recorder(sim, () => ({ ...control.settings, ...flapNow() }), () => sim.start());
const device = new DeviceTest(sim, drive, { find: id => library.find(id), open: p => { open(p); menu.value = p.id; }, free: () => { drive.free(); setPedal(0); }, view: () => stage.view, wanted: () => +quality.value });
const builder = new Builder(library, { menu: fillMenu, open: p => { open(p); menu.value = p.id; }, change });
sim.onFailed = back => { preset = back; menu.value = back.id; show(); builder.failed(back); };
function open(p: EnginePreset) { preset = p; library.last = p.id; wanted = false; if (!latch.checked) setPedal(0); sim.load(p); show(); builder.engine(p); }
const flapNow = () => (preset.exhaustParts?.valve ? { flap: +$<HTMLSelectElement>("flap").value } : {});
function show(kept: "" | "sizes" | "parts" = "") {
  $<HTMLElement>("flapBox").hidden = !preset.exhaustParts?.valve; if (!kept) $<HTMLSelectElement>("flap").value = "0";
  stage.engine(preset, kept === "sizes"); measure.engine(preset); dyno.engine(preset); boost.engine(preset); control.engine(preset, !!kept);
  tuning.engine(preset); road.engine(preset, !!kept);
  $<HTMLElement>("about").textContent = `${preset.description ? `${isOwn(preset.id) ? "Built from: " : ""}${preset.description}.` : ""}${preset.kind === "wankel" ? " The picture pulls the rotors apart along the shaft, so you can see all of them." : ""}`; dial.scale(preset.limits.redline, preset.limits.limiterRpm);
  target.min = String(Math.ceil((preset.limits.idle + 100) / 50) * 50); target.max = String(preset.limits.redline); if (+target.value > preset.limits.redline) target.value = String(preset.limits.redline); setTarget();
}
function setPedal(x: number) { pedal.value = String(x); $<HTMLElement>("pedalOut").textContent = `${Math.round(x)}%`; sim.control("pedal", x / 100); $<HTMLElement>("quickGas").style.setProperty("--open", String(x / 100)); }
function setTarget() { $<HTMLElement>("targetOut").textContent = `${target.value} rpm`; sim.control("target", +target.value); }
function message(s: string) { $<HTMLElement>("health").textContent = s; }

let wanted = false, starting = false;
async function ignition(go: boolean) {
  if (go) {
    if (starting) return; starting = true; start.disabled = true;
    try { await sim.start(); sim.control("variation", +$("variation").checked); sim.control("mode", +mode()); setPedal(+pedal.value); setTarget(); boost.sendRelief(); control.send(); road.send(); sim.settings(flapNow()); if (+quality.value) sim.quality(+quality.value); sim.control("ignition", 1); sim.control("starter", 1); wanted = true; }
    catch (e) { message(`The sound could not start: ${(e as Error).message}`); start.disabled = false; }
    starting = false;
  } else { sim.control("starter", 0); sim.control("ignition", 0); wanted = false; }
}
const mode = () => document.querySelector<HTMLInputElement>("input[name=mode]:checked")!.value, quality = $<HTMLSelectElement>("quality");
start.onclick = () => ignition(true); stop.onclick = () => ignition(false);
menu.onchange = () => { const p = library.find(menu.value); if (p) open(p); };

pedal.oninput = () => setPedal(+pedal.value);
const letGo = () => { if (!latch.checked && !keys.size) setPedal(0); };
pedal.onpointerup = pedal.onpointercancel = letGo; latch.onchange = letGo;
const full = (x: boolean) => { floor.classList.toggle("on", x); if (x) { before = +pedal.value; setPedal(100); } else setPedal(latch.checked ? before : 0); }; let before = 0;
floor.onpointerdown = e => { floor.setPointerCapture(e.pointerId); full(true); }; floor.onpointerup = floor.onpointercancel = () => full(false); floor.oncontextmenu = e => e.preventDefault();
const keys = new Set<string>();
// Small screens: start and throttle stay within reach of the thumb while the engine is in view. Where the finger lies on the button sets the throttle.
const quick = $<HTMLElement>("quick"), gas = $<HTMLButtonElement>("quickGas"), quickKey = $<HTMLButtonElement>("quickKey"), quickRpm = $<HTMLElement>("quickRpm");
new IntersectionObserver(q => { quick.hidden = q[q.length - 1].isIntersecting; }, { threshold: 0.4 }).observe($<HTMLElement>("dial").closest(".drive")!);
const press = (e: PointerEvent) => { const r = gas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; setPedal(Math.round(Math.min(1, Math.max(0.05, x / 0.85)) * 100)); };
gas.onpointerdown = e => { gas.setPointerCapture(e.pointerId); press(e); }; gas.onpointermove = e => { if (gas.hasPointerCapture(e.pointerId)) press(e); }; gas.onpointerup = gas.onpointercancel = letGo; gas.oncontextmenu = e => e.preventDefault();
gas.onkeydown = e => { if ((e.code === "Space" || e.code === "Enter") && !e.repeat) { e.preventDefault(); full(true); } }; gas.onkeyup = e => { if (e.code === "Space" || e.code === "Enter") full(false); };
quickKey.onclick = () => ignition(!wanted);
addEventListener("keydown", e => {
  const t = e.target as HTMLElement; if (e.ctrlKey || e.metaKey || e.altKey || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && ["text", "number"].includes((t as HTMLInputElement).type))) return;
  if (e.code === "KeyE" && !e.repeat) ignition(!wanted);
  else if (road.on && e.code === "KeyB") { if (!e.repeat) road.brake(true); }
  else if (road.on && (e.code === "ArrowLeft" || e.code === "ArrowRight") && t.tagName !== "INPUT") { e.preventDefault(); if (!e.repeat) road.shift(e.code === "ArrowRight" ? 1 : -1); }
  else if (e.code === "Space" && t.tagName !== "BUTTON" && (t as HTMLInputElement).type !== "checkbox" && (t as HTMLInputElement).type !== "radio") { e.preventDefault(); if (!e.repeat) { keys.add("Space"); full(true); } }
  else if ((e.code === "ArrowUp" || e.code === "ArrowDown") && (t === document.body || t === pedal)) { e.preventDefault(); latch.checked = true; setPedal(Math.min(100, Math.max(0, +pedal.value + (e.code === "ArrowUp" ? 4 : -4)))); }
});
addEventListener("keyup", e => { if (e.code === "KeyB" && road.on) road.brake(false); if (e.code === "Space" && keys.delete("Space")) full(false); });
addEventListener("blur", () => { if (road.on) road.brake(false); if (keys.delete("Space")) full(false); });
for (const r of document.querySelectorAll<HTMLInputElement>("input[name=mode]")) r.onchange = setMode;
// Chosen with the mouse or a finger, the button gives the keyboard back to throttle, gears and brake.
document.querySelector<HTMLElement>(".drive")!.addEventListener("click", e => { const t = e.target as HTMLInputElement; if (e.detail > 0 && t.tagName === "INPUT" && t.type !== "range") t.blur(); });
function setMode() { document.querySelector<HTMLElement>(".target")!.hidden = mode() !== "1"; if (mode() === "1") latch.checked = true; sim.control("mode", +mode()); road.mode(mode() === "3"); roadside(); }
target.oninput = setTarget;

const LEVELS = ["volume", "exhaust", "intake", "mechanical", "turbo"] as const;
const sendMix = () => { const m: Partial<MixSettings> = { listener: $<HTMLSelectElement>("listener").value as MixSettings["listener"], surroundings: $<HTMLSelectElement>("surroundings").value as MixSettings["surroundings"], smallSpeakers: $("small").checked }; for (const k of LEVELS) m[k] = +$(k).value / 100; sim.setMix(m); roadside(); };
function roadside() { $<HTMLElement>("listenerNote").hidden = $<HTMLSelectElement>("listener").value !== "roadside" || mode() === "3"; }
$<HTMLSelectElement>("flap").onchange = () => sim.settings(flapNow());
for (const id of [...LEVELS, "listener", "surroundings", "small"]) $(id).addEventListener("input", sendMix);
$("variation").onchange = () => sim.control("variation", +$("variation").checked); quality.onchange = () => { if (sim.ready) sim.quality(+quality.value); };

fillMenu(); show(); builder.engine(preset); sendMix(); let tick = 0;
function frame(now = performance.now()) {
  sim.update(); stage.frame(now); measure.frame(now, stage.table, stage.shownAngle); boost.frame(now); control.frame(now); device.frame(now); const state = sim.state;
  dial.set(v("rpm"), Math.max(0, Math.round((v("state") === 3 ? v("cycleRpm") : v("rpm")) / 10) * 10), v("cut") === 1 && state === "Running" ? "Rev limiter" : state);
  spec.draw(sim.analyser, v("rpm"), chambers(preset).length * 2 / turnsPerCycle(preset), now);
  if (tick++ % 8 === 0) {
    measure.numbers(); dyno.frame(); road.frame();
    if (!quick.hidden) { const r = road.on ? road.speed : String(Math.max(0, Math.round(v("rpm") / 10) * 10)), unit = road.on ? "km/h" : "rpm", u = $<HTMLElement>("quickUnit"), k = wanted ? "Stop" : "Start"; if (quickRpm.textContent !== r) quickRpm.textContent = r; if (u.textContent !== unit) u.textContent = unit; if (quickKey.textContent !== k) quickKey.textContent = k; quickKey.disabled = starting; }
    const running = state === "Running" || state === "Cranking"; if (!starting) start.disabled = running; stop.disabled = !(wanted || running);
    if (sim.ready) { const h = sim.health; message(`Physics uses ${(h.load * 100).toFixed(0)}% of one processor core. Sound buffer ${(h.buffer * 1000).toFixed(0)} ms, ${h.underruns} gaps, passed through ${h.mode}.${h.quality < 0 && +quality.value >= 0 ? " This device is slow, so the light detail level is active." : ""}`); }
  }
  requestAnimationFrame(frame);
}
frame();
Object.assign(globalThis, { sim, stage, measure, dyno, boost, control, builder, library, recorder, spec, dial, device, road }); // for automated browser tests
