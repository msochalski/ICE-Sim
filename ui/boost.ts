// Boost over time: the pressure against what the control wants, the speed of the shaft, and a test that measures the lag.
import { Plot, Scale, legend, type Hit, type View } from "./plot.ts";
import type { SimClient } from "../sim/client.ts";
import type { EnginePreset } from "../presets/schema.ts";
const $ = <E extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as E, SPAN = 12 /* s shown */, N = SPAN * 60 + 120, RELIEF = { none: 0, recirculate: 1, vent: 2 } as const;
type Phase = "" | "start" | "calm" | "wait" | "after";
export interface Drive { ignite(): void; pedal(percent: number): void; dyno(rpm: number): void }
export class BoostPanel {
  /** seconds from full throttle to 90% of the boost, of the last test */ lag: number | null = null;
  private sim: SimClient; private drive: Drive; private p!: EnginePreset; private a = new Plot($<HTMLCanvasElement>("gBoost")); private b = new Plot($<HTMLCanvasElement>("gShaft")); private sa = new Scale(); private sb = new Scale();
  private t = new Float64Array(N); private y = Array.from({ length: 4 }, () => new Float32Array(N)); private n = 0; private at = 0; private clock = 0; private drawn = 0; private hold = false; private phase: Phase = ""; private since = 0; private calm = 0; private t0 = NaN; private t90 = NaN; private rpm = 0;
  constructor(sim: SimClient, drive: Drive) {
    this.sim = sim; this.drive = drive; $<HTMLButtonElement>("lagTest").onclick = () => (this.phase === "" || this.phase === "after" ? this.test() : this.end("Stopped."));
    $<HTMLSelectElement>("relief").onchange = () => this.sendRelief(); $<HTMLButtonElement>("holdGraph").onclick = () => this.freeze(!this.hold);
  }
  private get turbo() { return this.p.induction.type === "turbo" || this.p.induction.type === "twincharged"; }
  private get control() { return !!(this.p.induction.boostCurve?.length || this.p.induction.boost); }
  sendRelief() { if (this.p.induction.relief) this.sim.control("relief", RELIEF[$<HTMLSelectElement>("relief").value as keyof typeof RELIEF]); }
  engine(p: EnginePreset) {
    this.p = p; const on = !!p.induction.stages?.length, st = p.induction.stages ?? []; $<HTMLElement>("boostPanel").hidden = !on; $<HTMLElement>("lookBoost").hidden = !on; this.n = this.at = 0; this.phase = ""; this.t0 = this.t90 = NaN; this.lag = null; this.freeze(false); this.button(); if (!on) return;
    $<HTMLElement>("lookBoost").textContent = this.turbo ? "Turbo" : "Supercharger"; $<HTMLElement>("boostTitle").textContent = this.turbo ? "Turbo at work" : "Supercharger at work"; $<HTMLElement>("shaftTitle").textContent = this.turbo ? "Turbo speed" : "Speed of the supercharger";
    $<HTMLElement>("boostText").textContent = this.turbo ? "The exhaust gas first has to spin the turbo up, and until then the engine waits for its boost. That delay is the turbo lag. It is longest at low engine speed, where there is little exhaust gas." : "The crankshaft drives the supercharger, so the boost is there almost at once. The price is the power it takes from the crank.";
    const curve = p.induction.boostCurve ?? [], full = 0.85 * Math.max(0, ...curve.map(q => q[1])), from = curve.find(q => q[1] >= full)?.[0] ?? 0, pick = $<HTMLSelectElement>("lagRpm"); // where this engine wants its full boost
    pick.value = [...pick.options].map(o => o.value).find(r => +r >= Math.max(2000, from)) ?? "5000"; $<HTMLElement>("reliefBox").hidden = !p.induction.relief; if (p.induction.relief) $<HTMLSelectElement>("relief").value = p.induction.relief.type;
    legend($("lgBoost") as unknown as HTMLElement, [{ name: "Boost", color: "--c1" }, ...(this.control ? [{ name: "Wanted by the engine control", color: "--c2" }] : [])]);
    const names = this.names(st.length); legend($("lgShaft") as unknown as HTMLElement, names.length > 1 ? names.map((name, i) => ({ name, color: `--c${i + 1}` })) : []); this.say(""); this.draw();
  }
  private names(n: number) { return this.p.induction.type === "twincharged" ? ["Turbo", "Supercharger"] : n > 1 ? ["First turbo", "Second turbo"] : [this.turbo ? "Turbo" : "Supercharger"]; }
  private say(s: string) { $<HTMLElement>("lagNote").textContent = s; }
  private freeze(x: boolean) { this.hold = x; const b = $<HTMLButtonElement>("holdGraph"); b.textContent = x ? "Let the graphs run" : "Hold the graphs"; b.setAttribute("aria-pressed", String(x)); }
  private button() { const b = $<HTMLButtonElement>("lagTest"), on = this.phase !== "" && this.phase !== "after"; b.textContent = on ? "Stop the test" : "Measure the lag"; b.setAttribute("aria-pressed", String(on)); }
  private go(p: Phase) { this.phase = p; this.since = this.clock; this.calm = 0; this.button(); }
  private end(s: string) { this.go(""); this.drive.pedal(0); this.say(s); }
  private test() { this.rpm = Math.min(+$<HTMLSelectElement>("lagRpm").value, this.p.limits.redline); this.lag = null; this.t0 = this.t90 = NaN; this.freeze(false); this.go("start"); this.drive.pedal(0); this.drive.ignite(); this.say("Starting the engine."); }
  /** The test, step by step. All times come from the clock of the simulation. */
  private step() {
    const v = this.sim.get.bind(this.sim), wait = this.clock - this.since; if (!this.phase) return;
    if (wait > 25) { this.end("The boost did not get there within 25 seconds. Try a higher engine speed."); return; }
    if (this.phase === "start") { if (this.sim.state === "Running" && wait > 1) { this.drive.dyno(this.rpm); this.go("calm"); this.say(`The dyno holds ${this.rpm} rpm with the throttle shut, until the ${this.turbo ? "turbo has slowed down" : "pressure is steady"}.`); } }
    else if (this.phase === "calm") { if (Math.abs(v("rpm") - this.rpm) < 60 && v("boost") < 0.12) this.calm += 1 / 60; if (this.calm > 2.5) { this.t0 = this.clock; this.drive.pedal(100); this.go("wait"); this.say("Full throttle."); } }
    else if (this.phase === "wait") { const want = this.control ? v("boostTarget") : 0; // without a boost control: wait until it stops rising
      const there = want > 0.05 ? v("boost") >= 0.9 * want && wait > 0.02 : wait > 1.5; if (there) { this.t90 = this.clock; this.lag = want > 0.05 ? this.t90 - this.t0 : this.rise(); this.go("after"); this.say(`${this.p.name}: ${this.lag.toFixed(1)} seconds from full throttle to 90% of ${(want > 0.05 ? want : v("boost")).toFixed(2)} bar at ${this.rpm} rpm.`); } }
    else if (this.phase === "after" && wait > 1.2) { this.freeze(true); this.phase = ""; this.drive.pedal(0); this.button(); }
  }
  /** Time to 90% of the last value in the recording, for a supercharger that has no boost control. */
  private rise() { const last = this.at ? this.y[0][(this.at - 1) % N] : 0; for (let k = Math.max(0, this.at - N); k < this.at; k++) { const i = k % N; if (this.t[i] >= this.t0 && this.y[0][i] >= 0.9 * last) { this.t90 = this.t[i]; return this.t[i] - this.t0; } } return 0; }
  private shown = -1;
  frame(now: number) {
    if (!this.p?.induction.stages?.length) return; const v = this.sim.get.bind(this.sim), t = v("time"), s = v("cycleRpm") > 0;
    if (t < this.clock - 0.5) { this.at = this.n = 0; } if (t !== this.clock) { this.clock = t; this.step(); if (!this.hold) { const i = this.at++ % N; this.t[i] = t; this.y[0][i] = s ? v("boost") : 0; this.y[1][i] = s ? Math.max(0, v("boostTarget")) : 0; this.y[2][i] = v("shaft") / 1000; this.y[3][i] = v("shaft2") / 1000; this.n = Math.min(N, this.n + 1); } }
    if ((this.a.visible || this.b.visible) && now - this.drawn > (t === this.shown ? 400 : 66)) { this.drawn = now; this.shown = t; this.draw(); }
  }
  private draw() {
    const from = this.at - this.n, end = this.n ? this.t[(this.at - 1) % N] : 0, idx = Array.from({ length: this.n }, (_, k) => (from + k) % N).filter(i => end - this.t[i] <= SPAN), x = idx.map(i => this.t[i] - end), get = (k: number) => idx.map(i => this.y[k][i]);
    const bands = [{ from: this.t0 - end, to: this.t90 - end, name: "Lag" }, { from: this.t90 - end, to: 0, name: "" }].map(b => ({ ...b, to: Number.isFinite(b.to) ? b.to : 0 })).filter(b => b.from > -SPAN && b.from < 0), ax: View["x"] = { min: -SPAN, max: 0, ticks: [-12, -10, -8, -6, -4, -2, 0], label: "Seconds ago" };
    const empty = this.n > 1 ? undefined : "Start the engine to see its boost", yb = get(0), low = Math.min(0, ...yb), top = Math.max(0.5, ...yb, ...(this.control ? get(1) : [])), tb = this.sa.to(top), step = tb.ticks[1], down = low < -0.02 ? Math.ceil(-low / step) : 0, when = (h: { x: number }) => `${(-h.x).toFixed(1)} s ago`;
    this.a.draw({ x: ax, y: { min: -down * step, max: tb.max, ticks: [...Array.from({ length: down }, (_, i) => -(i + 1) * step), ...tb.ticks], label: "Boost, bar above outside air" }, series: empty ? [] : [...(this.control ? [{ name: "Wanted", color: "--c2", x, y: get(1) }] : []), { name: "Boost", color: "--c1", x, y: yb }], bands, empty, tip: h => [when(h), ...h.rows.map((r: Hit) => `${r.s.name} ${r.y.toFixed(2)} bar`)] });
    const st = this.p.induction.stages!.length, names = this.names(st), s1 = get(2), s2 = st > 1 ? get(3) : [], tt = this.sb.to(Math.max(10, ...s1, ...s2));
    this.b.draw({ x: ax, y: { min: 0, ...tt, label: "Speed, 1000 rpm" }, series: empty ? [] : [{ name: names[0], color: "--c1", x, y: s1 }, ...(st > 1 ? [{ name: names[1], color: "--c2", x, y: s2 }] : [])], bands, empty, tip: h => [when(h), ...h.rows.map((r: Hit) => `${r.s.name} ${Math.round(r.y * 10) * 100} rpm`)] });
  }
}
