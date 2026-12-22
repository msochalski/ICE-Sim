// The engine picture with its controls: real time, slow motion or one recorded cycle (spec 8.2).
import { EngineView, type Camera } from "../render/view.ts";
import type { Housing, Pose } from "../render/engine3d.ts";
import { TAB, type CycleTable } from "../sim/core.ts";
import type { SimClient } from "../sim/client.ts";
import type { EnginePreset } from "../presets/schema.ts";
const $ = <E extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as E, wrap = (a: number, m: number) => ((a % m) + m) % m;
type Mode = "real" | "slow" | "cycle";
export const strokeName = (a: number, burned: number) => (a < 180 ? "Power" : a < 360 ? "Exhaust" : a < 540 ? "Intake" : a > 630 && burned > 0 ? "Ignition" : "Compression");
export class Stage {
  /** the cycle on screen */ table: CycleTable | null = null; /** its crank angle, or null in real time, when it moves too fast to follow */ get shownAngle() { return this.mode === "real" ? null : wrap(this.angle, 720); }
  readonly view: EngineView | null = null; error = ""; /** crank angle on screen */ angle = 0;
  private sim: SimClient; private mode: Mode = "real"; private playing = true; private heard = 0; private last = 0; private frozen: CycleTable | null = null; private cards: { box: HTMLElement; stroke: Text; bar: HTMLElement; p: Text }[] = []; private tick = 0; private gaps = 0; private cam = 0;
  private pose: Pose = { deg: 0, table: null, running: false, cam: 0, plate: 0, spark: 10, cranking: false, rpm: 0, shafts: [0, 0, 0], gate: 0, boost: 0, metal: 300, flames: [0, 0], vapour: 0, time: 0 };
  constructor(sim: SimClient) {
    this.sim = sim; try { (this as { view: EngineView | null }).view = new EngineView($<HTMLCanvasElement>("engineView")); } catch (e) { this.error = (e as Error).message; $("noView").hidden = false; $("engineView").hidden = true; }
    new IntersectionObserver(q => { if (this.view) this.view.visible = q[q.length - 1].isIntersecting; }).observe($("engineView"));
    for (const r of document.querySelectorAll<HTMLInputElement>("input[name=time]")) r.onchange = () => this.setMode(r.value as Mode);
    $("play").onclick = () => { this.playing = !this.playing; this.sync(); };
    const step = (d: number) => { this.playing = false; if (this.mode === "real") { this.setMode("cycle"); this.playing = false; } this.angle += d; this.sync(); };
    $("back").onclick = () => step(-1); $("forth").onclick = () => step(1); $("stroke").onclick = () => step(180 - wrap(this.angle, 180));
    $("scrub").oninput = () => { this.playing = false; this.angle = Math.floor(this.angle / 720) * 720 + +$("scrub").value; this.sync(); };
    $<HTMLSelectElement>("housing").onchange = () => this.view?.setHousing($<HTMLSelectElement>("housing").value as Housing); $("pipesOn").onchange = () => this.view?.setPipes($("pipesOn").checked);
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-look]")) b.onclick = () => this.view?.look(b.dataset.look as Camera);
    $("closer").onclick = () => this.view?.zoom(0.82); $("away").onclick = () => this.view?.zoom(1.22); this.sync();
  }
  engine(p: EnginePreset) {
    this.view?.setEngine(p); this.frozen = null; this.angle = 0; this.last = 0; const box = $<HTMLElement>("cards"); box.replaceChildren(); box.style.setProperty("--n", String(p.cylinders.length));
    this.cards = p.cylinders.map((_, i) => { const d = document.createElement("div"), n = document.createElement("b"), s = document.createTextNode(""), t = document.createElement("span"), m = document.createElement("i"), q = document.createElement("small"), pt = document.createTextNode(""); n.textContent = String(i + 1); t.append(s); q.append(pt); d.append(n, t, q, m); box.append(d); return { box: d, stroke: s, bar: m, p: pt }; });
  }
  setMode(m: Mode) { this.mode = m; this.playing = true; if (m === "cycle") { this.frozen = this.sim.cycle; this.cam = this.sim.get("cam"); } else this.frozen = null; document.querySelector<HTMLInputElement>(`input[name=time][value=${m}]`)!.checked = true; this.sync(); }
  private sync() {
    const real = this.mode === "real"; $("play").textContent = this.playing && !real ? "Pause" : "Play"; $("play").toggleAttribute("disabled", real); $("speed").toggleAttribute("disabled", real); $("scrub").toggleAttribute("disabled", real); $<HTMLElement>("stage").dataset.mode = this.mode;
  }
  frame(now: number) {
    const s = this.sim, rpm = s.get("rpm"), turning = Math.abs(rpm) > 20, heard = s.audibleAngle(); let moved = heard - this.heard; this.heard = heard; const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; if (Math.abs(moved) > 3000) moved = 0;
    const factor = +$<HTMLSelectElement>("speed").value; let table = turning ? s.cycle : null; const before = this.angle;
    if (this.mode === "real") this.angle = heard; else if (this.mode === "slow") { if (this.playing) this.angle += moved / factor; } else { this.frozen ??= s.cycle; table = this.frozen; if (this.playing && table) this.angle += Math.max(600, rpm) * 6 * dt / factor; }
    this.table = table; const o = this.pose; o.deg = this.angle; o.table = table; o.running = this.mode === "cycle" ? !!table : s.state === "Running" || (s.state === "Cranking" && s.get("fuelRate") > 0); o.cam = this.mode === "cycle" ? this.cam : s.get("cam"); o.plate = s.get("plate"); o.spark = s.get("spark"); o.cranking = s.state === "Cranking"; o.rpm = this.mode === "cycle" ? 0 : rpm;
    // turbo wheels: 1000 times slower than they are in real time, and 20 times slower against the crank in slow motion. At the true speed the eye sees only a blur
    const slow = this.mode === "real" ? 6 * dt / 1000 : Math.abs(rpm) > 50 ? Math.abs(this.angle - before) / Math.abs(rpm) / 20 : 0; o.shafts[0] = wrap(o.shafts[0] + s.get("shaft") * slow, 360); o.shafts[1] = wrap(o.shafts[1] + s.get("shaft2") * slow, 360); o.gate = s.get("gate"); o.boost = turning ? s.get("boost") : 0;
    o.metal = s.get("metal") || 300; o.flames[0] = turning ? s.get("flame") : 0; o.flames[1] = turning ? s.get("flame2") : 0; o.vapour = s.state === "Running" ? s.get("cold") * Math.min(1, Math.max(0, (520 - o.metal) / 180)) : 0; o.time = now / 1000;
    if (s.health.underruns > this.gaps) this.view?.relieve(now); this.gaps = s.health.underruns; this.view?.draw(o, now, this.mode === "real");
    if (this.tick++ % (this.mode === "real" ? 12 : 3) === 0) this.numbers(table);
  }
  private numbers(t: CycleTable | null) {
    const a = wrap(this.angle, 720), real = this.mode === "real"; if (!real && document.activeElement !== $("scrub") || !real && this.playing) $("scrub").value = a.toFixed(0); $<HTMLElement>("angleOut").textContent = `${a.toFixed(0)}\u00b0`;
    const f = this.sim.preset.cylinders; this.cards.forEach((c, i) => { const l = wrap(a - f[i].firingAngle, 720), k = (Math.floor(a) * f.length + i) * TAB.fields, ok = t && t.nc === f.length; let p = 1.013, max = 0; if (ok) { p = t.cyl[k + TAB.p] / 1e5; for (let r = 0; r < 720; r += 2) max = Math.max(max, t.cyl[(r * f.length + i) * TAB.fields + TAB.p] / 1e5); }
      const name = real ? "Peak" : strokeName(l, ok ? t.cyl[k + TAB.burn] : 0), v = real ? max : p, txt = real && !ok ? "\u2013" : `${v.toFixed(v < 10 ? 1 : 0)} bar`; if (c.stroke.data !== name) { c.stroke.data = name; c.box.dataset.stroke = real ? "" : name; } if (c.p.data !== txt) c.p.data = txt; c.bar.style.transform = `scaleX(${Math.min(1, v / Math.max(60, max)).toFixed(3)})`; });
  }
}
