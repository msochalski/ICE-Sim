// The engine builder: takes any engine as a start, shows its sizes in groups, checks every change and hands the engine to the running simulation.
import { KNOB_GROUPS, facts, knobsFor, review, shown, turn, type Knob } from "../presets/knobs.ts";
import { buildOf, possible, rebuild, type Air, type Build } from "../presets/structure.ts";
import { LAYOUTS } from "../presets/layouts.ts"; import { pack, read, MAX_TEXT } from "../presets/saved.ts"; import type { EnginePreset } from "../presets/schema.ts";
import { fit } from "../sim/fit.ts"; import { fileName, prepare, saveFile } from "./files.ts"; import { isOwn, MAX_OWN, type Library } from "./library.ts";
const $ = <E extends Element = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as E, el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const AIR: Record<Air, string> = { na: "Naturally aspirated", turbo: "One turbo", twin: "Two turbos", roots: "Roots supercharger", screw: "Screw supercharger", centrifugal: "Centrifugal supercharger", twincharged: "Supercharger and turbo" }, PS = { kW: 1, PS: 0.735499, hp: 0.7457 }, STEPS = 60, WAIT = 220 /* ms without a further move before the engine changes */;
interface Row { knob: Knob; box: HTMLElement; num: HTMLInputElement | HTMLSelectElement; bar: HTMLInputElement | null }
export interface Host { /** show another engine */ open(p: EnginePreset): void; /** the shown engine got other sizes. big = other parts, the picture needs a new view */ change(p: EnginePreset, big: boolean): void; /** the list of engines is out of date */ menu(): void }
export class Builder {
  private p!: EnginePreset; private lib: Library; private host: Host; private rows: Row[] = []; private group = KNOB_GROUPS[0]; private back: EnginePreset[] = []; private ahead: EnginePreset[] = []; private timer = 0; private from: EnginePreset | null = null; private stop: (() => void) | null = null; private sure = 0; private unit: keyof typeof PS = "PS";
  constructor(lib: Library, host: Host) {
    this.lib = lib; this.host = host; prepare(); const click = (id: string, f: () => void) => { $<HTMLButtonElement>(id).onclick = f; };
    click("buildFrom", () => this.copy()); click("buildCopy", () => this.copy()); click("buildUndo", () => this.step(this.back, this.ahead)); click("buildRedo", () => this.step(this.ahead, this.back)); click("buildSave", () => this.save()); click("buildDelete", () => this.remove()); click("buildOpen", () => $("buildFile").click()); click("reachGo", () => (this.stop ? this.stop() : this.reach()));
    click("buildUseText", () => this.load($<HTMLTextAreaElement>("buildText").value)); $<HTMLDetailsElement>("buildAsText").ontoggle = () => this.text();
    $("buildFile").onchange = async () => { const f = $("buildFile").files?.[0]; $("buildFile").value = ""; if (!f) return; if (f.size > MAX_TEXT * 4) { this.say("This file is far too large for an engine."); return; } try { this.load(await f.text()); } catch { this.say("This file could not be opened."); } };
    const name = $("buildName"); name.onchange = () => { const s = name.value.trim().slice(0, 60); if (!s) { name.value = this.p.name; return; } this.p = { ...this.p, name: s }; this.lib.save(this.p); this.host.menu(); this.host.change(this.p, false); };
    for (const [id, key] of [["buildLayout", "layout"], ["buildAir", "air"], ["buildFuel", "fuel"], ["buildPipes", "pipes"], ["buildRotors", "rotors"]] as const) $<HTMLSelectElement>(id).onchange = () => { const v = $<HTMLSelectElement>(id).value; this.build({ [key]: key === "rotors" ? +v : v } as Partial<Build>); };
    const u = $<HTMLSelectElement>("reachUnit"); u.onchange = () => { const k = PS[this.unit]; this.unit = u.value as keyof typeof PS; const x = $("reachPower"); if (x.value) x.value = String(Math.round(+x.value * k / PS[this.unit])); };
  }
  engine(p: EnginePreset) { this.flush(); this.stop?.(); this.p = p; this.back = []; this.ahead = []; this.group = KNOB_GROUPS.find(g => knobsFor(p).some(k => k.group === g))!; const own = isOwn(p.id); $<HTMLElement>("buildStart").hidden = own; $<HTMLElement>("buildOwn").hidden = !own; $<HTMLElement>("buildBody").hidden = !own; this.calm(); this.say(own && !this.lib.stored ? "This browser does not keep anything after you close the page. Save your engine as a file." : ""); $("reachNote").textContent = ""; if (own) this.show(true); }
  /** The physics could not run this engine and went back. */
  failed(back: EnginePreset) { clearTimeout(this.timer); this.timer = 0; this.from = null; this.p = back; if (isOwn(back.id)) { this.lib.save(back); this.show(true); } this.say("The calculation broke down with these sizes, so the last engine that ran well is back."); }
  private say(s: string) { $<HTMLElement>("buildNote").textContent = s; }
  private copy() { if (this.lib.engines.size >= MAX_OWN) { this.say(`You have ${MAX_OWN} engines. Delete one first.`); return; } this.flush(); const own = isOwn(this.p.id), p = this.lib.add(this.p, own ? this.p.name : `My ${this.p.name}`); this.host.menu(); this.host.open(p); $("buildName").focus(); $("buildName").select(); }
  // ---- everything on screen from the engine
  private show(fresh = false) {
    const p = this.p, b = buildOf(p), can = possible(p); if (document.activeElement !== $("buildName") || fresh) $("buildName").value = p.name; $<HTMLButtonElement>("buildUndo").disabled = !this.back.length; $<HTMLButtonElement>("buildRedo").disabled = !this.ahead.length;
    const fill = (id: string, on: boolean, options: [string, string][], now: string) => { $<HTMLElement>(`${id}Box`).hidden = !on; const s = $<HTMLSelectElement>(id); s.replaceChildren(...options.map(([v, t]) => new Option(t, v))); s.value = now; };
    fill("buildLayout", can.layout, [...(b.layout ? [] : [["", "As it is"] as [string, string]]), ...LAYOUTS.map(l => [l.id, l.name] as [string, string])], b.layout); fill("buildAir", can.air.length > 1, can.air.map(a => [a, AIR[a]]), b.air); fill("buildFuel", can.fuel, [["petrol", "Petrol"], ["diesel", "Diesel"]], b.fuel);
    fill("buildPipes", can.pipes, [["one", "Join into one pipe"], ["two", "Two pipes to the back"]], b.pipes); fill("buildRotors", can.rotors, [1, 2, 3, 4].map(n => [String(n), String(n)]), String(b.rotors)); $<HTMLElement>("reach").hidden = p.kind !== "piston4";
    if (fresh) this.figures(); this.tabs(); this.facts(); this.text();
  }
  private tabs() {
    const have = KNOB_GROUPS.filter(g => knobsFor(this.p).some(k => k.group === g)); if (!have.includes(this.group)) this.group = have[0]; const nav = $<HTMLElement>("buildTabs"), old = [...nav.querySelectorAll("input")].map(i => i.value);
    if (old.join() !== have.join()) nav.replaceChildren(...have.map(g => { const l = el("label"), i = el("input"); i.type = "radio"; i.name = "buildGroup"; i.value = g; i.onchange = () => { this.group = g; this.table(); }; l.append(i, el("span", g)); return l; }));
    for (const i of nav.querySelectorAll("input")) i.checked = i.value === this.group; this.table();
  }
  private table(using?: Element) {
    const knobs = knobsFor(this.p).filter(k => k.group === this.group), box = $<HTMLElement>("buildKnobs"); if (this.rows.length === knobs.length && this.rows.every((r, i) => r.knob === knobs[i])) { this.values(using); return; }
    // fields that stay are left where they are, so a slider can be held while others come and go
    const old = this.rows; this.rows = knobs.map(k => old.find(r => r.knob === k) ?? this.row(k)); for (const r of old) if (!this.rows.includes(r)) r.box.remove();
    this.rows.forEach((r, i) => { if (box.children[i] !== r.box) box.insertBefore(r.box, box.children[i] ?? null); }); this.values(using);
  }
  private row(k: Knob): Row {
    const box = el("div", "", "size"), label = el("label", k.label), id = `size-${k.id}`; label.htmlFor = id; const line = el("div", "", "value");
    if (k.options) { const s = el("select"); s.id = id; s.append(...k.options.map(([v, t]) => new Option(t, String(v)))); s.onchange = () => { this.turn(k, +s.value); this.flush(); }; line.append(s); box.append(label, line); if (k.hint) box.append(el("small", k.hint)); return { knob: k, box, num: s, bar: null }; }
    const num = el("input"), bar = el("input"); num.type = "number"; num.id = id; num.inputMode = "decimal"; num.min = String(k.min); num.max = String(k.max); num.step = "any"; bar.type = "range"; bar.setAttribute("aria-label", k.label); bar.step = String(k.step);
    num.oninput = () => { const x = num.valueAsNumber; if (Number.isFinite(x) && x >= k.min && x <= k.max) this.turn(k, x, num); }; num.onchange = () => { const x = num.valueAsNumber; if (Number.isFinite(x)) this.turn(k, x); this.flush(); this.values(); }; num.onkeydown = e => { if (e.key === "Enter") num.blur(); };
    bar.oninput = () => this.turn(k, +bar.value, bar); bar.onchange = () => { this.flush(); this.values(); }; line.append(num); if (k.unit) line.append(el("span", k.unit)); box.append(label, line, bar); if (k.hint) box.append(el("small", k.hint)); return { knob: k, box, num, bar };
  }
  /** Writes the values into the fields, except into the one being used. */
  private values(using?: Element) {
    for (const r of this.rows) { const x = shown(r.knob, this.p), k = r.knob; if (r.num !== using) r.num.value = String(x); if (!r.bar || r.bar === using) continue; // the slider covers the useful range around the value, the field takes everything
      const lo = +r.bar.min, hi = +r.bar.max, fits = r.bar.dataset.set && x > lo + (hi - lo) * 0.02 && x < hi - (hi - lo) * 0.02; if (!fits) { const wide = k.min <= 0 || k.max / Math.max(1e-9, k.min) < 3, a = wide ? k.min : Math.max(k.min, x * 0.55), b = wide ? k.max : Math.min(k.max, x * 1.7), n = Math.max(k.step, k.step * Math.floor((b - a) / k.step / 1000)); r.bar.min = String(+(Math.floor(a / k.step) * k.step).toFixed(4)); r.bar.max = String(+(Math.ceil(b / k.step) * k.step).toFixed(4)); r.bar.step = String(+n.toFixed(4)); r.bar.dataset.set = "1"; }
      r.bar.value = String(x); r.bar.setAttribute("aria-valuetext", `${x} ${k.unit ?? ""}`); }
  }
  private facts() {
    const list = $<HTMLElement>("buildFacts"); list.replaceChildren(...facts(this.p).map(f => { const d = el("div"), v = el("dd", f.value); v.append(el("small", f.unit)); d.append(el("dt", f.name), v); return d; }));
    const notes = review(this.p), ul = $<HTMLElement>("buildRemarks"); ul.replaceChildren(...(notes.length ? notes.map(m => { const li = el("li", m.text); li.dataset.level = m.level; return li; }) : [Object.assign(el("li", "These sizes fit together."), {})])); if (!notes.length) (ul.firstChild as HTMLElement).dataset.level = "ok";
  }
  // ---- changes
  private turn(k: Knob, x: number, using?: Element) { const q = turn(this.p, k.id, x); if (JSON.stringify(q) === JSON.stringify(this.p)) return; this.from ??= this.p; this.p = q; this.table(using); this.facts(); clearTimeout(this.timer); this.timer = window.setTimeout(() => this.flush(), WAIT); }
  /** Hands over what has changed, unless the engine cannot run like that. Then the picture and the sound stay as they are until it fits again. */
  private flush() {
    clearTimeout(this.timer); this.timer = 0; const was = this.from; if (!was) return; if (review(this.p).some(m => m.level === "bad")) { this.say("The engine cannot run with these sizes. What you see and hear is still the one before."); return; }
    this.from = null; this.note(was); this.say(""); this.host.change(this.p, false); this.text();
  }
  private note(was: EnginePreset) { this.back.push(was); if (this.back.length > STEPS) this.back.shift(); this.ahead = []; this.lib.save(this.p); $<HTMLButtonElement>("buildUndo").disabled = false; $<HTMLButtonElement>("buildRedo").disabled = true; }
  private build(b: Partial<Build>) { this.flush(); const was = this.from ?? this.p, q = rebuild(this.p, b); this.from = null; if (JSON.stringify(q) === JSON.stringify(was)) { this.show(); return; } this.p = q; this.note(was); this.say(b.air || b.layout || b.fuel || b.rotors ? "New parts got the usual size for this engine. Change them below, or let the page find them from torque and power." : ""); this.show(); this.host.change(q, true); }
  private step(a: EnginePreset[], b: EnginePreset[]) { this.flush(); if (this.from) { this.p = this.from; this.from = null; this.say(""); this.show(true); return; } const q = a.pop(); if (!q) return; b.push(this.p); const big = JSON.stringify(buildOf(q)) !== JSON.stringify(buildOf(this.p)); this.p = { ...q, name: this.p.name }; this.lib.save(this.p); this.say(""); this.show(true); this.host.change(this.p, big); }
  // ---- torque and power
  private figures() { const has = this.p.reference.torque.length + this.p.reference.power.length > 0, r = has ? this.p.reference : this.lib.base(this.p.id)?.reference, t = r?.torque ?? [], w = r?.power ?? [], set = (id: string, x: number | undefined) => { $(id).value = x === undefined ? "" : String(Math.round(x)); }; $<HTMLSelectElement>("reachUnit").value = this.unit;
    set("reachTorque", t[0]?.[1]); set("reachT1", t[0]?.[0]); set("reachT2", t[t.length - 1]?.[0]); set("reachPower", w[0] ? w[0][1] / PS[this.unit] : undefined); set("reachP1", w[0]?.[0]); set("reachP2", w[w.length - 1]?.[0]); }
  private reach() {
    this.flush(); const note = $<HTMLElement>("reachNote"), v = (id: string) => $(id).valueAsNumber, nm = v("reachTorque"), t1 = v("reachT1"), t2 = v("reachT2") || t1, kw = v("reachPower") * PS[this.unit], p1 = v("reachP1"), p2 = v("reachP2") || p1, top = this.p.limits.limiterRpm, low = Math.max(700, this.p.limits.idle * 1.15);
    if (review(this.p).some(m => m.level === "bad")) { note.textContent = "Fix the sizes first, the engine cannot run yet."; return; } if (![nm, t1, kw, p1].every(x => x > 0)) { note.textContent = "Fill in torque, power and the engine speeds they belong to."; return; } if ([t1, t2, p1, p2].some(x => x < low || x > top)) { note.textContent = `The speeds must lie between ${Math.ceil(low / 10) * 10} and ${top} rpm, the range of this engine.`; return; } if (t2 < t1 || p2 < p1) { note.textContent = "The second speed must be the higher one."; return; }
    if (nm * t2 / 9549.3 > kw * 1.03) { note.textContent = `These figures do not go together: ${nm} Nm at ${t2} rpm is already ${(nm * t2 / 9549.3 / PS[this.unit]).toFixed(0)} ${this.unit}.`; return; }
    const q = structuredClone(this.p), pair = (a: number, b: number, y: number): [number, number][] => { const mid = Math.round((a + b) / 100) * 50; return b > a ? [[a, y], ...(b - a > 1500 ? [[mid, y] as [number, number]] : []), [b, y]] : [[a, y]]; }; q.reference = { torque: pair(t1, t2, nm), power: pair(p1, p2, +kw.toFixed(1)), source: "" };
    const was = this.p, bar = $<HTMLProgressElement>("reachBar"), b = $<HTMLButtonElement>("reachGo"); bar.hidden = false; bar.value = 0; b.textContent = "Stop"; b.setAttribute("aria-pressed", "true"); note.textContent = "Trying sizes at full load. This takes up to a minute, the engine keeps running.";
    const t0 = performance.now(); this.stop = fit(q, x => { bar.value = x; }, (m, error) => { this.stop = null; bar.hidden = true; b.textContent = "Find the sizes"; b.setAttribute("aria-pressed", "false"); if (this.p.id !== was.id) return; if (!m) { note.textContent = error ? `The search stopped: ${error}` : "Stopped. Nothing was changed."; return; }
      this.from = null; clearTimeout(this.timer); const now = this.p; this.p = { ...m.preset, id: now.id, name: now.name }; this.note(now); this.show(true); this.host.change(this.p, false); const off = m.points.filter(o => Math.abs(o.got / o.want - 1) > 0.03);
      note.textContent = `${off.length ? "It comes close, but not everywhere. " : "Done. "}${m.points.map(o => `${o.rpm} rpm: ${o.got.toFixed(0)} Nm, wanted ${o.want.toFixed(0)}`).join(". ")}.${off.length ? " More displacement, more boost or other cams would help." : ""} It took ${((performance.now() - t0) / 1000).toFixed(0)} seconds.`; });
  }
  // ---- files
  private json() { return JSON.stringify(pack(this.p, this.lib.engines.get(this.p.id)?.base ?? ""), null, 1); }
  private text() { const d = $<HTMLDetailsElement>("buildAsText"); if (d.open) $<HTMLTextAreaElement>("buildText").value = isOwn(this.p.id) ? this.json() : ""; }
  private async save() { this.flush(); const why = await saveFile(`${fileName(this.p.name)}.json`, new Blob([this.json()], { type: "application/json" })); if (!why) { this.say("Saved. You can open the file here again, also in another browser."); return; } $<HTMLDetailsElement>("buildAsText").open = true; this.text(); this.say(`${why} You can copy the text at the end of this section instead.`); }
  private load(s: string) { const r = read(s); if ("error" in r) { this.say(r.error); return; } if (this.lib.engines.size >= MAX_OWN) { this.say(`You have ${MAX_OWN} engines. Delete one first.`); return; } const bad = review(r.engine.preset).find(m => m.level === "bad"); if (bad) { this.say(`This engine cannot run: ${bad.text}`); return; } const p = this.lib.add(r.engine.preset, r.engine.preset.name, r.engine.base); p.reference = r.engine.preset.reference; this.lib.save(p); this.host.menu(); this.host.open(p); this.say(`${p.name} is in your list now.`); }
  private calm() { clearTimeout(this.sure); this.sure = 0; $<HTMLButtonElement>("buildDelete").textContent = "Delete"; }
  private remove() { if (!this.sure) { $<HTMLButtonElement>("buildDelete").textContent = "Really delete it?"; this.sure = window.setTimeout(() => this.calm(), 4000); return; } this.calm(); this.from = null; clearTimeout(this.timer); const next = this.lib.base(this.p.id); this.lib.remove(this.p.id); this.host.menu(); this.host.open(next ?? this.lib.find("i4_f20c")!); this.say("Deleted."); }
}
