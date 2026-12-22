// The tuning panel: one slider per knob, settings per engine, kept in this browser.
import { ALL_KNOBS, KNOBS, STEPS, factorOf, posOf, type Knob, type Tuning, type TuneKey } from "../audio/tuning.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { PRESETS } from "../presets/index.ts";
import { isOwn } from "./library.ts";
const STORE = "ice-sim-tuning", $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const round = (f: number) => Math.round(f * 100) / 100, percent = (f: number) => (f === 0 ? "off" : `${Math.round(f * 100)}%`);

export class TuningPanel {
  private all: Record<string, Tuning> = {}; private id = ""; private comparing = false; private rows = new Map<TuneKey, { knob: Knob; input: HTMLInputElement; out: HTMLOutputElement; label: HTMLLabelElement }>();
  private apply: (t: Tuning) => void;
  constructor(apply: (t: Tuning) => void, own: () => string[]) {
    this.apply = apply; this.restore();
    for (const [group, knobs] of KNOBS) {
      const f = document.createElement("fieldset"), l = document.createElement("legend"); l.textContent = group; f.append(l); $("knobs").append(f);
      for (const knob of knobs) {
        const label = document.createElement("label"), name = document.createElement("span"), out = document.createElement("output"), hint = document.createElement("small"), input = document.createElement("input");
        name.textContent = knob.label; hint.textContent = knob.hint; input.type = "range"; input.id = `tune-${knob.key}`; input.min = String(knob.off ? -STEPS - 1 : -STEPS); input.max = String(STEPS); input.step = "1";
        label.append(name, out, hint, input); f.append(label); this.rows.set(knob.key, { knob, input, out, label });
        const move = () => { const t = this.all[this.id] ??= {}, v = factorOf(+input.value); if (v === 1) delete t[knob.key]; else t[knob.key] = round(v); this.compare(false); this.changed(); }; input.oninput = move;
        input.ondblclick = () => { input.value = "0"; move(); };
      }
    }
    $("compare").onclick = () => { this.compare(!this.comparing); this.send(); };
    $("reset").onclick = () => { delete this.all[this.id]; this.compare(false); this.changed(); this.say("This engine is back at the starting sound."); };
    $("toAll").onclick = () => { const t = this.all[this.id] ?? {}; for (const id of [...PRESETS.map(p => p.id), ...own()]) this.all[id] = { ...t }; this.compare(false); this.changed(); this.say("All engines now use these settings."); };
    $("copy").onclick = () => this.copy();
  }
  engine(p: EnginePreset) { this.id = p.id; const boosted = !!p.induction.stages?.length, there: Partial<Record<TuneKey, boolean>> = { injectors: p.fuel.injection === "direct", ping: p.ignition !== "ci", valves: p.kind === "piston4", slap: p.kind !== "wankel", reed: p.kind === "piston2", chain: p.timingChainTeeth > 0 }; for (const [g, knobs] of KNOBS) if (g.startsWith("Turbo")) this.rows.get(knobs[0].key)!.label.closest("fieldset")!.hidden = !boosted; for (const k in there) this.rows.get(k as TuneKey)!.label.hidden = !there[k as TuneKey];  this.compare(false); this.changed(); this.say(""); }
  private say(s: string) { $("tuneNote").textContent = s; }
  private compare(on: boolean) { this.comparing = on; $("compare").setAttribute("aria-pressed", String(on)); $("compare").textContent = on ? "Back to my settings" : "Compare with the start"; $("knobs").classList.toggle("compare", on); }
  private send() { this.apply(this.comparing ? {} : { ...this.all[this.id] }); }
  private changed() {
    const t = this.all[this.id] ?? {};
    for (const [k, r] of this.rows) { const f = t[k] ?? 1; r.input.value = String(posOf(f)); r.out.textContent = percent(f); r.input.setAttribute("aria-valuetext", percent(f)); r.label.classList.toggle("changed", f !== 1); }
    $("tuneText").hidden = true; this.send(); try { localStorage.setItem(STORE, JSON.stringify(this.all)); } catch { /* works without storage, the settings are then lost on reload */ }
  }
  private restore() {
    try { const s = JSON.parse(localStorage.getItem(STORE) ?? "{}"); for (const id of [...PRESETS.map(p => p.id), ...Object.keys(s ?? {}).filter(isOwn)]) for (const k of ALL_KNOBS) { const f = s?.[id]?.[k.key]; if (typeof f === "number" && f >= 0 && f <= 16) (this.all[id] ??= {})[k.key] = f; } } catch { /* nothing usable stored */ }
  }
  private async copy() {
    const used = Object.fromEntries(Object.entries(this.all).filter(([, t]) => Object.keys(t).length));
    if (!Object.keys(used).length) { this.say("Every slider is still at the start, so there is nothing to copy yet."); return; }
    const box = $<HTMLTextAreaElement>("tuneText"); box.value = `Sound settings: ${JSON.stringify(used)}`; box.hidden = false;
    try { await navigator.clipboard.writeText(box.value); this.say("Copied. Paste it into the chat."); } catch { box.select(); this.say("Copying was blocked. Select the text below, copy it and paste it into the chat."); }
  }
}
