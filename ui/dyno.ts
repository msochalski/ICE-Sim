// Torque and power curves: a full load sweep in its own threads, kept for comparison with other engines and with the published figures (spec 9 and 11.1).
import { Plot, Scale, legend, type Hit, type Series } from "./plot.ts";
import { sweep, sweepSpeeds, type DynoPoint } from "../sim/dyno.ts";
import type { EnginePreset } from "../presets/schema.ts";
import type { SimClient } from "../sim/client.ts";
import type { Settings } from "../sim/core.ts";
const $ = <E extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as E, make = (tag: string, text = "") => { const e = document.createElement(tag); e.textContent = text; return e; }, KEEP = 4;
interface Run { slot: number; preset: EnginePreset; /** engine, and fuel or timing when they are not as built */ name: string; quality: number; points: DynoPoint[]; want: number }
const UNITS = { kW: { t: "Nm", tk: 1, p: "kW", pk: 1e-3 }, PS: { t: "Nm", tk: 1, p: "PS", pk: 1 / 735.499 }, hp: { t: "lb-ft", tk: 0.737562, p: "hp", pk: 1 / 745.7 } } as const;
export class DynoPanel {
  readonly runs: Run[] = []; busy = false; private preset!: EnginePreset; private sim: SimClient; private stop: (() => void) | null = null; private torque = new Plot($<HTMLCanvasElement>("gTorque")); private power = new Plot($<HTMLCanvasElement>("gPower")); private a = new Scale(); private b = new Scale(); private live = ""; private setup: () => { settings: Settings; label: string }; private button = $<HTMLButtonElement>("sweep");
  constructor(sim: SimClient, setup: () => { settings: Settings; label: string }) { this.sim = sim; this.setup = setup; this.button.onclick = () => (this.stop ? this.stop() : this.run()); $<HTMLSelectElement>("units").onchange = () => this.show(); }
  engine(p: EnginePreset) { this.preset = p; this.stop?.(); this.show(); }
  run() {
    const p = this.preset, { settings, label } = this.setup(), name = label ? `${p.name}, ${label}` : p.name, quality = +$<HTMLSelectElement>("sweepDetail").value, old = this.runs.findIndex(r => r.name === name); if (old >= 0) this.runs.splice(old, 1); if (this.runs.length >= KEEP) this.runs.shift();
    let slot = 0; while (this.runs.some(r => r.slot === slot)) slot++; const rpms = sweepSpeeds(p), r: Run = { slot, preset: p, name, quality, points: [], want: rpms.length }; this.runs.push(r); this.busy = true; this.button.textContent = "Stop the sweep"; this.button.setAttribute("aria-pressed", "true");
    const alone = !this.sim.ready || this.sim.state === "Off", cores = navigator.hardwareConcurrency || 2, threads = alone ? Math.min(4, Math.max(1, cores - 1)) : Math.min(2, Math.max(1, cores - 2)); // the sound of a running engine goes first
    const note = $<HTMLElement>("sweepNote"); note.textContent = `Measuring ${name}, 0 of ${rpms.length} speeds done.`;
    this.stop = sweep(p, rpms, quality, threads, q => { r.points.push(q); r.points.sort((x, y) => x.rpm - y.rpm); note.textContent = `Measuring ${name}, ${r.points.length} of ${rpms.length} speeds done.`; this.show(); },
      e => { this.stop = null; this.busy = false; this.button.textContent = "Measure the power curve"; this.button.setAttribute("aria-pressed", "false"); note.textContent = e ? `The sweep stopped: ${e}` : r.points.length < r.want ? `Stopped after ${r.points.length} of ${r.want} speeds.` : this.summary(r); if (!r.points.length) this.runs.splice(this.runs.indexOf(r), 1); this.show(); }, settings); this.show();
  }
  private summary(r: Run) { const u = UNITS[this.unit], t = r.points.reduce((a, b) => (b.torque > a.torque ? b : a)), p = r.points.reduce((a, b) => (b.power > a.power ? b : a)); return `${r.name}: most torque ${(t.torque * u.tk).toFixed(0)} ${u.t} at ${t.rpm} rpm, most power ${(p.power * u.pk).toFixed(0)} ${u.p} at ${p.rpm} rpm.`; }
  private get unit() { return $<HTMLSelectElement>("units").value as keyof typeof UNITS; }
  /** The running engine on the dyno as a diamond in the charts. */
  frame() { const s = this.sim, on = s.state === "Running" && s.get("fuelRate") > 0, key = on ? `${Math.round(s.get("cycleRpm") / 10)} ${s.get("torque").toFixed(0)}` : ""; if (key !== this.live) { this.live = key; this.charts(); } }
  private charts() {
    const u = UNITS[this.unit], s = this.sim, v = this.live && s.get("torque") >= 0; const mk = (k: "torque" | "power") => { const f = k === "torque" ? u.tk : u.pk, out: Series[] = [];
      for (const r of this.runs) { const c = `--c${r.slot + 1}`; out.push({ name: r.name, color: c, x: r.points.map(q => q.rpm), y: r.points.map(q => q[k] * f) }); const pub = r.preset.reference[k]; if (pub.length && r.name === r.preset.name) out.push({ name: `${r.preset.name}, published`, color: c, x: pub.map(q => q[0]), y: pub.map(q => q[1] * (k === "torque" ? f : f * 1000)), mark: "ring" }); }
      if (v) out.push({ name: "Engine now", color: "--ink", x: [s.get("cycleRpm")], y: [s.get(k) * f], mark: "diamond" }); return out; };
    const last = Math.max(4000, ...this.runs.map(r => r.preset.limits.redline), this.preset.limits.redline), step = last > 8000 ? 2000 : 1000, max = Math.ceil(last / 500) * 500, x = { min: 0, max, ticks: Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step), label: "Engine speed, rpm" }, top = (a: Series[]) => Math.max(10, ...a.flatMap(q => Array.from(q.y))), empty = this.runs.some(r => r.points.length) || v ? undefined : "No curve yet";
    const t = mk("torque"), p = mk("power"), tip = (unit: string) => (h: { x: number; rows: Hit[] }) => [`${Math.round(h.x / 10) * 10} rpm`, ...h.rows.map(r => `${r.s.name} ${r.y.toFixed(0)} ${unit}`)];
    this.torque.draw({ x, y: { min: 0, ...this.a.to(top(t)), label: `Torque, ${u.t}` }, series: t, empty, tip: tip(u.t) }); this.power.draw({ x, y: { min: 0, ...this.b.to(top(p)), label: `Power, ${u.p}` }, series: p, empty, tip: tip(u.p) });
  }
  private show() {
    this.charts(); const u = UNITS[this.unit], lg = $<HTMLElement>("lgDyno"); legend(lg, this.runs.length ? [...this.runs.map(r => ({ name: r.name, color: `--c${r.slot + 1}` })), { name: "Published figure", color: "--soft", kind: "ring" as const }, { name: "The engine now", color: "--ink", kind: "diamond" as const }] : []);
    this.runs.forEach((r, i) => { const b = make("button", "Remove") as HTMLButtonElement; b.type = "button"; b.setAttribute("aria-label", `Remove the curve of ${r.name}`); b.onclick = () => { if (this.busy && r === this.runs[this.runs.length - 1]) this.stop?.(); const k = this.runs.indexOf(r); if (k >= 0) this.runs.splice(k, 1); this.show(); }; lg.children[i].append(b); });
    const body = $<HTMLElement>("compareRows"), all = $<HTMLElement>("sweepRows"); body.replaceChildren(); all.replaceChildren(); const row = (to: HTMLElement, cells: string[]) => { const tr = document.createElement("tr"); cells.forEach((c, i) => tr.append(make(i ? "td" : "th", i ? c.replace("-", "\u2212") : c))); (tr.firstChild as HTMLElement).setAttribute("scope", "row"); to.append(tr); };
    for (const r of this.runs) { if (r.name === r.preset.name) for (const k of ["torque", "power"] as const) for (const [rpm, want] of r.preset.reference[k]) { const q = r.points.find(o => o.rpm === rpm); if (!q) continue; const w = k === "torque" ? want * u.tk : want * 1000 * u.pk, got = k === "torque" ? q.torque * u.tk : q.power * u.pk, un = k === "torque" ? u.t : u.p, d = (got / w - 1) * 100; row(body, [r.preset.name, `${rpm} rpm`, `${w.toFixed(0)} ${un}`, `${got.toFixed(0)} ${un}`, `${d > 0 ? "+" : ""}${d.toFixed(1)}%`]); }
      for (const q of r.points) row(all, [r.name, String(q.rpm), (q.torque * u.tk).toFixed(0), (q.power * u.pk).toFixed(0), `${(q.ve * 100).toFixed(0)}%`, q.pmax.toFixed(0), q.bsfc.toFixed(0), (q.texh - 273).toFixed(0), r.preset.ignition === "ci" ? "\u2013" : q.retard.toFixed(1)]); }
    $<HTMLElement>("thTorque").textContent = `Torque, ${u.t}`; $<HTMLElement>("thPower").textContent = `Power, ${u.p}`; $<HTMLElement>("sweepTables").hidden = !this.runs.some(r => r.points.length); const src = $<HTMLElement>("source"); src.textContent = `Where the published figures of the ${this.preset.name} come from: ${(this.preset.reference.source ?? "not recorded").replaceAll("[K]", "(typical value, no source found)")}`;
  }
}
