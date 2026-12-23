// One minute that shows how well this device keeps up: pictures per second, gaps in the sound, load of the physics thread (spec 8.4 and test 14).
import type { SimClient } from "../sim/client.ts";
import type { Drive } from "./boost.ts";
import type { EngineView } from "../render/view.ts";
import type { EnginePreset } from "../presets/schema.ts";
export interface Leg { name: string; /** pictures per second */ fps: number; /** 99 of 100 pictures came within this time, ms */ late: number; gaps: number; load: number; loadMax: number; quality: number; samples: number; pixels: number; seen: boolean }
/** Times between pictures in ms, turned into the two numbers that say whether motion looks smooth. */
export function pictures(dt: ArrayLike<number>, n: number): { fps: number; late: number } { if (!n) return { fps: 0, late: 0 }; const a = Float32Array.from({ length: n }, (_, i) => dt[i]).sort(); let sum = 0; for (const x of a) sum += x; return { fps: n / sum * 1000, late: a[Math.min(n - 1, Math.floor(n * 0.99))] }; }
export const DETAIL: Record<string, string> = { "-1": "light", "0": "normal", "1": "high" };
export function verdict(legs: Leg[], wanted: number): string {
  const gaps = legs.reduce((s, l) => s + l.gaps, 0), seen = legs.filter(l => l.seen), slow = seen.length ? Math.min(...seen.map(l => l.fps)) : 0, less = legs.some(l => l.quality < wanted);
  const sound = gaps ? `The sound had ${gaps} ${gaps === 1 ? "gap" : "gaps"}` : "The sound had no gaps", light = less ? ", with less detail in the heavier engines" : "";
  const view = !seen.length ? "The engine picture was not on screen, so its speed is unknown." : slow >= 55 ? "The picture ran smoothly." : slow >= 28 ? `The picture went down to ${slow.toFixed(0)} per second. That is still fine to watch, but not fully smooth.` : `The picture went down to ${slow.toFixed(0)} per second, which is too slow. Often the browser is not using the graphics chip then.`;
  return `${sound}${light}. ${view}`;
}
export function report(legs: Leg[], about: string): string { return [`ICE-Sim device test`, about, ...legs.map(l => `${l.name}: ${l.seen ? `${l.fps.toFixed(0)} pictures/s, 99% within ${l.late.toFixed(0)} ms` : "picture not on screen"}, ${l.gaps} gaps, core ${(l.load * 100).toFixed(0)}% (most ${(l.loadMax * 100).toFixed(0)}%), ${DETAIL[l.quality]} detail, ${l.samples} blur samples, ${(l.pixels * 100).toFixed(0)}% pixels`)].join("\n"); }

const LEG = 19, WARM = 3, HEAVY = ["v8_cross_ls3", "v12_s70"]; // s per engine after it has started, of which s to settle, and two engines with more pipes than most
interface Page { find(id: string): EnginePreset | undefined; open(p: EnginePreset): void; free(): void; view(): EngineView | null; wanted(): number }
export class DeviceTest {
  busy = false; legs: Leg[] = []; private sim: SimClient; private drive: Drive; private page: Page; private $: (id: string) => HTMLElement = id => document.getElementById(id)!;
  private queue: EnginePreset[] = []; private back: EnginePreset | null = null; private total = 0; private t0 = 0; private last = 0; private at = 0; private phase = -1; private dt = new Float32Array(20 * 260); private n = 0; private gaps = 0; private loads = 0; private loadN = 0; private loadMax = 0; private quality = 1; private seen = true; private looked = 0; private ran = false;
  constructor(sim: SimClient, drive: Drive, page: Page) {
    this.sim = sim; this.drive = drive; this.page = page; this.$("deviceGo").onclick = () => (this.busy ? this.end(true) : this.begin()); this.$("deviceCopy").onclick = () => void this.copy();
    document.addEventListener("visibilitychange", () => { if (document.hidden && this.busy) this.end(true); });
  }
  private say(s: string) { this.$("deviceNote").textContent = s; }
  private begin() {
    const now = this.back = this.sim.preset; this.queue = [now, ...HEAVY.filter(id => id !== now.id).map(id => this.page.find(id)!).filter(Boolean)]; this.total = this.queue.length; this.legs = []; this.busy = true; this.$("deviceGo").textContent = "Stop the test"; this.$("deviceOut").hidden = true;
    this.$("engineView").scrollIntoView({ block: "center" }); this.next();
  }
  private next() {
    const p = this.queue.shift(); if (!p) { this.end(false); return; } if (p !== this.sim.preset) this.page.open(p); this.drive.dyno(Math.round(0.5 * p.limits.redline / 50) * 50); this.drive.pedal(20); this.ran = false;
    this.t0 = this.last = this.at = performance.now(); this.phase = -1; this.pressed = -9; this.n = this.loads = this.loadN = this.loadMax = 0; this.quality = 1; this.seen = true; this.gaps = this.sim.health.underruns; this.say(`Engine ${this.total - this.queue.length} of ${this.total}: ${p.name}. Please leave the page as it is.`);
  }
  /** True once the new engine runs. Until then it presses the starter, but not in the first moment, when the page still shows the state of the engine before. */
  private starting(t: number): boolean {
    if (t < 0.6) return false; const s = this.sim.state; if (s === "Running") return true; if (s !== "Cranking" && t - this.pressed > 1) { this.pressed = t; this.drive.ignite(); }
    if (t > 15) { const p = this.sim.preset; this.end(true); this.say(`${p.name} did not start, so the test was stopped.`); } return false;
  }
  private pressed = -9;
  /** Call for every picture. */
  frame(now: number) {
    if (!this.busy) return; let t = (now - this.t0) / 1000; if (!this.ran && !this.starting(t)) return; if (!this.ran) { this.ran = true; this.t0 = now; t = 0; } const h = this.sim.health, dt = now - this.last; this.last = now; if (t < WARM) return;
    if (dt > 0 && this.n < this.dt.length) this.dt[this.n++] = dt; const view = this.page.view(); if (now - this.looked > 300) { this.looked = now; if (!view?.visible) this.seen = false; }
    if (now - this.at > 250) { this.at = now; this.loads += h.load; this.loadN++; this.loadMax = Math.max(this.loadMax, h.load); this.quality = Math.min(this.quality, h.quality); }
    const p = this.sim.preset, k = Math.floor((t - WARM) / 4); if (k !== this.phase) { this.phase = k; const top = k % 2 === 0; this.drive.dyno(Math.round((top ? 0.9 : 0.35) * p.limits.redline / 50) * 50); this.drive.pedal(top ? 100 : 40); } // the highest load, then a slow speed, where blur and picture differ most
    if (t >= LEG) { this.legs.push({ name: p.name, ...pictures(this.dt, this.n), gaps: h.underruns - this.gaps, load: this.loads / Math.max(1, this.loadN), loadMax: this.loadMax, quality: this.quality, samples: view?.pacer.step.samples ?? 0, pixels: view?.pacer.step.pixels ?? 0, seen: this.seen }); this.next(); }
  }
  private end(stopped: boolean) {
    this.busy = false; this.$("deviceGo").textContent = "Test this device"; this.drive.pedal(0); this.page.free(); if (this.back && this.sim.preset !== this.back) this.page.open(this.back); if (stopped) { this.say("Test stopped."); return; }
    const c = navigator as Navigator & { deviceMemory?: number }, about = [`${c.hardwareConcurrency ?? "?"} processor cores`, `screen ${screen.width} x ${screen.height}, density ${devicePixelRatio.toFixed(2)}`, `graphics: ${this.page.view()?.chip ?? "none"}`, `sound through ${this.sim.health.mode}`].join(", ");
    this.say(verdict(this.legs, this.page.wanted())); (this.$("deviceText") as HTMLTextAreaElement).value = report(this.legs, about); this.$("deviceOut").hidden = false; this.$("deviceNote").scrollIntoView({ block: "center" });
  }
  private async copy() { const t = this.$("deviceText") as HTMLTextAreaElement, b = this.$("deviceCopy"); let ok = false; try { await navigator.clipboard.writeText(t.value); ok = true; } catch { t.select(); ok = document.execCommand("copy"); } b.textContent = ok ? "Copied" : "Please copy the marked text"; setTimeout(() => { b.textContent = "Copy the result"; }, 2500); }
}
