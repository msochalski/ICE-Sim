// Fuel, ignition, warm-up and the tricks of the engine control, with graphs of what they do (spec 3.9, 4.2 to 4.5).
import { Plot, Scale, legend, upTo, type Hit, type View } from "./plot.ts";
import { FUELS, fuelOf, fuelSettings } from "../presets/fuels.ts";
import type { Settings } from "../sim/core.ts";
import type { SimClient } from "../sim/client.ts";
import type { EnginePreset } from "../presets/schema.ts";
const $ = <E extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as E, SHORT = 12 /* s shown for knock */, N = SHORT * 60 + 120, SLOW = 1200 /* points, one every half second */, C0 = 273.15;
const GUARD = { free: 1, on: 2 }, LIMIT = { built: 0, fuel: 1, spark: 2, soft: 3 } as const, TEMP = { frost: 263, cool: 293, warm: 363 } as const;
export interface Drive { ignite(): void; pedal(percent: number): void; dyno(rpm: number): void; free(): void }
export class ControlPanel {
  /** knocks per second, over the last second */ rate = 0;
  private sim: SimClient; private drive: Drive; private p!: EnginePreset; private temps = new Plot($<HTMLCanvasElement>("gTemp")); private metal = new Plot($<HTMLCanvasElement>("gMetal")); private index = new Plot($<HTMLCanvasElement>("gKnock")); private taken = new Plot($<HTMLCanvasElement>("gRetard")); private sm = new Scale(); private sr = new Scale();
  private t = new Float64Array(N); private y = [new Float32Array(N), new Float32Array(N)]; private at = 0; private n = 0; private clock = 0; private slow: number[][] = []; private slowAt = -9; private drawn = 0; private showing = false; private marks: [number, number][] = []; /** temperature to start from, until the physics has it */ private first: number | null = null;
  constructor(sim: SimClient, drive: Drive) {
    this.sim = sim; this.drive = drive; $<HTMLSelectElement>("fuel").append(...FUELS.map(f => new Option(f.name, f.id)));
    for (const id of ["fuel", "advance", "guard", "warmRate", "limiterKind", "pops", "launch", "antilag", "pilot"]) $(id).addEventListener("input", () => { if (this.showing && id !== "pops") this.demo(false, false); this.send(); });
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-temp]")) b.onclick = () => { this.first = TEMP[b.dataset.temp as keyof typeof TEMP]; this.slowAt = -9; if (sim.ready) this.send(); };
    $<HTMLButtonElement>("knockDemo").onclick = () => this.demo(!this.showing); legend($<HTMLElement>("lgTemp"), [{ name: "Coolant", color: "--c1" }, { name: "Oil", color: "--c2" }]);
  }
  private get diesel() { return this.p.ignition === "ci"; } private get fuel() { return FUELS.find(f => f.id === $<HTMLSelectElement>("fuel").value) ?? fuelOf(this.p); }
  /** Fuel and timing only: what a sweep has to know. label is empty when everything is as the engine was built. */
  sweep(): { settings: Settings; label: string } { if (this.diesel) return { settings: {}, label: "" }; const a = +$("advance").value, f = this.fuel, own = f === fuelOf(this.p); return { settings: { ...fuelSettings(this.p, f), advance: a }, label: [own ? "" : f.name.split(",")[0], a ? `${Math.abs(a)}\u00b0 ${a > 0 ? "earlier" : "later"}` : ""].filter(Boolean).join(", ") }; }
  /** Everything as it is set now, for a run computed elsewhere. */ get settings(): Settings { return this.values(); }
  private values(): Settings {
    const v = (id: string) => $<HTMLSelectElement>(id).value, out: Settings = { warmRate: +v("warmRate"), limiter: LIMIT[v("limiterKind") as keyof typeof LIMIT] }; if (this.diesel) return { warmRate: out.warmRate, pilot: +$("pilot").checked }; if (this.p.kind === "piston2") return { ...out, limiter: LIMIT.built, ...this.sweep().settings, knock: $("guard").checked ? GUARD.on : GUARD.free, pops: 0, launch: 0, antilag: 0 };
    return { ...out, ...this.sweep().settings, knock: $("guard").checked ? GUARD.on : GUARD.free, pops: +v("pops"), launch: +v("launch"), antilag: +($("antilag").checked && !$("antilagBox").hidden) };
  }
  /** Everything to the physics, after a change and after the engine has been loaded. */
  send() { const a = +$("advance").value; $<HTMLElement>("advanceOut").textContent = a ? `${Math.abs(a)}\u00b0 ${a > 0 ? "earlier" : "later"}` : "as built"; this.sim.settings(this.first === null ? this.values() : { ...this.values(), temperature: this.first }); if (this.sim.ready) this.first = null; }
  /** keep = the same engine with other sizes, so fuel and timing stay as chosen */
  engine(p: EnginePreset, keep = false) {
    const tank = $<HTMLSelectElement>("fuel").value, own0 = this.p && tank === fuelOf(this.p).id, early = $("advance").value, held = $<HTMLSelectElement>("launch").value; this.p = p; this.showing = false; this.first = null; this.button(); this.clear(); const own = fuelOf(p), d = this.diesel, st = p.induction.stages ?? []; for (const e of document.querySelectorAll<HTMLElement>("[data-petrol]")) e.hidden = d; for (const e of document.querySelectorAll<HTMLElement>("[data-diesel]")) e.hidden = !d; if (p.kind === "piston2") $<HTMLElement>("tricks").hidden = true; /* a carburettor and a plain spark box: nothing to set */ $<HTMLElement>("antilagBox").hidden = d || !st.some(s => s.type === "turbo");
    $<HTMLElement>("controlTitle").textContent = d ? "Injection and temperatures" : "Fuel, ignition and temperatures"; $<HTMLElement>("controlText").textContent = d ? "A diesel ignites its fuel with hot air alone. The fuel that has mixed before it catches fire burns at once, and that is the knock you hear. A cold engine has thick oil and cold walls, so it needs more fuel to turn over. The coolant and oil warm up over minutes, the exhaust in seconds." : "Knock is petrol that ignites by itself before the flame gets there. It pings, and it can break pistons. Poor fuel, early ignition, high boost and low engine speed all make it more likely.";
    for (const o of $<HTMLSelectElement>("fuel").options) { const f = FUELS.find(q => q.id === o.value)!; o.textContent = f === own ? `${f.name} (made for this engine)` : f.name; } $<HTMLSelectElement>("fuel").value = own.id; $("advance").value = "0"; $<HTMLSelectElement>("launch").value = "0"; for (const o of $<HTMLSelectElement>("launch").options) o.disabled = +o.value > 0.8 * p.limits.redline; if (keep) { if (!own0) $<HTMLSelectElement>("fuel").value = tank; $("advance").value = early; if (+held <= 0.8 * p.limits.redline) $<HTMLSelectElement>("launch").value = held; } this.send(); this.draw();
  }
  private clear() { this.at = this.n = 0; this.slow = []; this.slowAt = -9; this.marks = []; this.rate = 0; }
  private button() { const b = $<HTMLButtonElement>("knockDemo"); b.textContent = this.showing ? "Back to normal" : "Make it knock"; b.setAttribute("aria-pressed", String(this.showing)); }
  /** The quickest way to hear it: poor fuel, early ignition, no protection, full throttle at a middle speed. */
  private demo(on: boolean, reset = true) {
    this.showing = on; this.button(); if (!reset) return; $<HTMLSelectElement>("fuel").value = on ? "ron80" : fuelOf(this.p).id; $("advance").value = on ? "8" : "0"; $("guard").checked = !on; this.send();
    if (on) { this.drive.ignite(); this.drive.dyno(Math.round(Math.max(2000, 0.45 * this.p.limits.redline) / 100) * 100); this.drive.pedal(100); } else { this.drive.pedal(0); this.drive.free(); }
  }
  private shown = -1;
  frame(now: number) {
    const v = this.sim.get.bind(this.sim), t = v("time"), on = v("cycleRpm") > 0; if (t < this.clock - 0.5) this.clear();
    if (t !== this.clock) { this.clock = t; const i = this.at++ % N; this.t[i] = t; this.y[0][i] = on ? Math.min(2, v("knockIndex")) : 0; this.y[1][i] = on ? v("knockRetard") : 0; this.n = Math.min(N, this.n + 1);
      this.marks.push([t, v("knocks")]); while (this.marks.length > 2 && t - this.marks[0][0] > 1) this.marks.shift(); const a = this.marks[0], span = t - a[0]; this.rate = span > 0.2 ? Math.max(0, (v("knocks") - a[1]) / span) : 0;
      if (t - this.slowAt >= 0.5) { this.slowAt = t; this.slow.push([t, v("coolant") - C0, v("oil") - C0, v("metal") - C0]); if (this.slow.length > SLOW) this.slow.shift(); } }
    if (now - this.drawn > (t === this.shown ? 400 : 100)) { this.drawn = now; this.shown = t; if (this.temps.visible || this.metal.visible || this.index.visible || this.taken.visible) this.draw(); this.lamp(); }
  }
  private lamp() {
    const e = $<HTMLElement>("knockLamp"), v = this.sim.get.bind(this.sim), run = this.sim.state === "Running", ret = v("knockRetard"), r = this.rate; if (this.diesel) return; const bad = run && r > ($("guard").checked ? 1.5 : 0.5), held = run && !bad && ret > 0.7;
    const s = !run ? "Engine off" : bad && $("guard").checked ? `Knock now and then, ignition moved ${ret.toFixed(0)}\u00b0 later` : bad ? `Knocking, ${r < 10 ? r.toFixed(0) : Math.round(r / 5) * 5} times a second` : held ? `No knock, ignition is ${ret.toFixed(0)}\u00b0 later to avoid it` : "No knock"; e.dataset.state = bad && !$("guard").checked ? "bad" : bad || held ? "warn" : run ? "ok" : ""; if (e.textContent !== s) e.textContent = s;
  }
  private draw() {
    const q = this.slow, end = q.length ? q[q.length - 1][0] : 0, long = q.length ? end - q[0][0] : 0, min = [1, 2, 5, 10].find(m => long <= m * 60) ?? 10, step = min > 5 ? 2 : min > 2 ? 1 : min > 1 ? 0.5 : 0.25, x: View["x"] = { min: -min, max: 0, ticks: Array.from({ length: Math.round(min / step) + 1 }, (_, i) => -min + i * step), label: "Minutes ago", fmt: m => String(Math.abs(m)) };
    const show = q.filter(r => end - r[0] <= min * 60), xs = show.map(r => (r[0] - end) / 60), empty = q.length > 1 ? undefined : "Start the engine to see its temperatures", col = (k: number) => show.map(r => r[k]), all = [...col(1), ...col(2)], low = Math.min(0, ...all) < 0 ? -20 : 0, deg = (h: { x: number; rows: Hit[] }) => [`${(-h.x).toFixed(1)} min ago`, ...h.rows.map(r => `${r.s.name} ${r.y.toFixed(0)} \u00b0C`)];
    this.temps.draw({ x, y: { min: low, max: 120, ticks: low ? [-20, 0, 20, 40, 60, 80, 100, 120] : [0, 20, 40, 60, 80, 100, 120], label: "Temperature, \u00b0C" }, series: empty ? [] : [{ name: "Coolant", color: "--c1", x: xs, y: col(1) }, { name: "Oil", color: "--c2", x: xs, y: col(2) }], empty, tip: deg });
    const tm = this.sm.to(Math.max(600, ...col(3))); this.metal.draw({ x, y: { min: 0, ...tm, label: "Temperature, \u00b0C" }, series: empty ? [] : [{ name: "Glows from here", color: "--soft", x: [-min, 0], y: [500, 500], quiet: true }, { name: "Exhaust metal", color: "--c3", x: xs, y: col(3).map(z => Math.max(0, z)) }], empty, tip: deg }); if (this.diesel) return;
    const from = this.at - this.n, last = this.n ? this.t[(this.at - 1) % N] : 0, idx = Array.from({ length: this.n }, (_, k) => (from + k) % N).filter(i => last - this.t[i] <= SHORT), xk = idx.map(i => this.t[i] - last), get = (k: number) => idx.map(i => this.y[k][i]), ax: View["x"] = { min: -SHORT, max: 0, ticks: [-12, -10, -8, -6, -4, -2, 0], label: "Seconds ago", fmt: s => String(Math.abs(s)) }, none = this.n > 1 ? undefined : "Start the engine to see its knock", when = (h: { x: number }) => `${(-h.x).toFixed(1)} s ago`;
    const yi = upTo(1.5, 3); this.index.draw({ x: ax, y: { min: 0, ...yi, label: "1 = the gas ignites by itself" }, series: none ? [] : [{ name: "Limit", color: "--soft", x: [-SHORT, 0], y: [1, 1], quiet: true }, { name: "Closest cylinder", color: "--c1", x: xk, y: get(0).map(z => Math.min(yi.max, z)) }], empty: none, tip: h => [when(h), ...h.rows.map(r => `${r.s.name} ${r.y >= 1 ? "knocks" : r.y.toFixed(2)}`)] });
    const yr = get(1), tr = this.sr.to(Math.max(4, ...yr)); this.taken.draw({ x: ax, y: { min: 0, ...tr, label: "Ignition later by, degrees" }, series: none ? [] : [{ name: "Later", color: "--c2", x: xk, y: yr }], empty: none, tip: h => [when(h), ...h.rows.map(r => `${r.s.name} by ${r.y.toFixed(1)}\u00b0`)] });
  }
}
