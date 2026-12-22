// Sound as a file: what comes out of the speakers right now, or a finished run computed in a thread of its own.
import TakeWorker from "../sim/take.worker.ts?worker&inline"; import { TAKES, type Take, type TakeOrder } from "../sim/take.ts"; import { toInt16, wav, zip } from "../audio/wav.ts"; import { fileName, insideClaude, saveFile } from "./files.ts"; import type { SimClient } from "../sim/client.ts"; import type { Settings } from "../sim/core.ts";
const $ = <E extends Element = HTMLButtonElement>(id: string) => document.getElementById(id) as unknown as E, LONGEST = 600; // s, about 115 MB
export class Recorder {
  private sim: SimClient; private settings: () => Settings; private blocks: Int16Array[][] = []; private frames = 0; private on = false; private name = ""; private worker: Worker | null = null; private kept: { name: string; file: Uint8Array<ArrayBuffer> } | null = null;
  constructor(sim: SimClient, settings: () => Settings, start: () => Promise<void>) {
    this.sim = sim; this.settings = settings; $<HTMLSelectElement>("take").append(...Object.entries(TAKES).map(([id, t]) => new Option(`${t.name}, ${t.seconds} s`, id))); $("record").onclick = async () => { if (this.on) { this.finish(); return; } if (!sim.ready) await start(); if (sim.ready) this.begin(); else this.say("Start the engine first."); };
    $("render").onclick = () => (this.worker ? this.cancel() : this.render()); $("saveSound").onclick = () => this.save(); sim.onSound = (l, r) => this.take(l, r); $<HTMLElement>("zipHint").hidden = !insideClaude();
  }
  private say(s: string) { $<HTMLElement>("recordNote").textContent = s; }
  private get fs() { return this.sim.ctx?.sampleRate ?? 48000; }
  private begin() { this.blocks = []; this.frames = 0; this.on = true; this.name = `${fileName(this.sim.preset.name)}-recording`; this.offer(null); this.sim.record(true); $("record").textContent = "Stop recording"; $("record").setAttribute("aria-pressed", "true"); this.say("Recording. Everything you hear goes into the file."); }
  private take(l: Float32Array, r: Float32Array) { if (!this.on) return; const before = Math.floor(this.frames / this.fs); this.blocks.push([toInt16(l), toInt16(r)]); this.frames += l.length; const s = Math.floor(this.frames / this.fs); if (s !== before) this.say(`Recording, ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}. Everything you hear goes into the file.`); if (s >= LONGEST) this.finish(); }
  private finish() { this.on = false; this.sim.record(false); $("record").textContent = "Record what you hear"; $("record").setAttribute("aria-pressed", "false"); if (!this.frames) { this.say("Nothing was recorded."); return; } const s = this.frames / this.fs; this.offer({ name: this.name, file: wav(this.blocks, this.fs) }); this.blocks = []; this.say(`${s.toFixed(1)} seconds recorded.`); }
  private render() {
    const take = $<HTMLSelectElement>("take").value as Take, p = this.sim.preset, w = this.worker = new TakeWorker(), bar = $<HTMLProgressElement>("renderBar"), q = this.sim.sound; this.offer(null); bar.hidden = false; bar.value = 0; $("render").textContent = "Stop"; $("render").setAttribute("aria-pressed", "true"); this.say(`Computing the run of the ${p.name}.`); const t0 = performance.now();
    w.onmessage = e => { if (this.worker !== w) return; if (e.data.file) { this.done(); this.offer({ name: `${fileName(p.name)}-${take}`, file: e.data.file }); this.say(`Ready after ${((performance.now() - t0) / 1000).toFixed(0)} seconds. The volume is set so that the loudest moment just fits into the file.`); } else bar.value = e.data.progress; }; w.onerror = e => { if (this.worker === w) { this.done(); this.say(`It did not work: ${e.message || "the thread did not start"}`); } };
    w.postMessage({ preset: p, take, mix: q.mix, tuning: q.tuning, settings: this.settings(), quality: 1 } satisfies TakeOrder);
  }
  private done() { this.worker?.terminate(); this.worker = null; $<HTMLElement>("renderBar").hidden = true; $("render").textContent = "Compute this run"; $("render").setAttribute("aria-pressed", "false"); }
  private cancel() { this.done(); this.say("Stopped."); }
  /** The finished file waits here with a player, saving it is a click of its own. */
  private offer(k: Recorder["kept"]) { this.kept = k; const a = $<HTMLAudioElement>("playSound"); if (a.src) URL.revokeObjectURL(a.src); a.removeAttribute("src"); $<HTMLElement>("soundReady").hidden = !k; if (k) a.src = URL.createObjectURL(new Blob([k.file], { type: "audio/wav" })); }
  private async save() { const k = this.kept; if (!k) return; const boxed = insideClaude(), why = await saveFile(`${k.name}.${boxed ? "zip" : "wav"}`, new Blob([boxed ? zip(`${k.name}.wav`, k.file) : k.file], { type: boxed ? "application/zip" : "audio/wav" })); this.say(why ?? "Saved."); }
}
