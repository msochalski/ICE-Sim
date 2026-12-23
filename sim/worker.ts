// Physics thread. The audio output drives it: it renders whenever the ring buffer falls below its target.
import { effort, Forecast } from "./effort.ts";
import { Core, CTRL, SNAP_SIZE, type CtrlKey, type Settings } from "./core.ts";
import { wasmBytes } from "./wasm.ts";
import { NLAY } from "./core.ts";
import { H, SNAP_EXTRA, openShared, ringWrite, type Shared, type SharedBuffers } from "../audio/ring.ts";
import { ALL_KNOBS, type Tuning } from "../audio/tuning.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { SoundLevel } from "./level.ts";

export type ToWorker =
  | { type: "init"; sampleRate: number; preset: EnginePreset; shared?: SharedBuffers; port?: MessagePort }
  | { type: "preset"; preset: EnginePreset; rev: number } | { type: "change"; preset: EnginePreset; rev: number } | { type: "quality"; quality: number } | { type: "control"; key: CtrlKey; value: number } | { type: "settings"; values: Settings } | { type: "pause"; on: boolean } | { type: "tune"; factors: Tuning } | { type: "watch"; on: boolean };
const BLOCK = 128;
const FILL = { shared: 1920, messages: 2880, max: 6144 }; // frames kept ready: 40 ms, 60 ms, at most 128 ms
const LOOK = 250; // ms between two looks at the load
const CALM = 120; // looks without trouble before the reserve shrinks by 5 ms again
/** Share of the processor core that the physics may take. Above it the next lower detail level is used, before the sound has gaps. */
const BUSY = { long: 0.75, once: 0.95, ahead: 0.7 /* expected before an engine starts */ }, LIGHTER = 2.8 /* times the work from one level to the next */, ROOM = 0.6 /* expected load at which the higher level comes back */;
let core: Core, fs = 48000, preset: EnginePreset, quality = 0, down = 0, hot = 0, cool = 0, patience = 8, sh: Shared | null = null, port: MessagePort | null = null;
let target = FILL.shared, produced = 0, played = 0, paused = false, pending: (() => void) | null = null, busy = 0, busyT0 = performance.now(), load = 0, under = 0, calm = 0, snapAt = 0, full = false, grownAt = 0;

/** An engine from the builder can be anything. If the core refuses it, or its calculation breaks down, the last engine that ran well for a while comes back and the page is told. */
let rev = 0, told = 0, /** what the core has loaded. preset is already the next one while the sound fades out */ inCore: EnginePreset, good: EnginePreset, frames = 0; const PROVEN = 3; // s
function accept(keep: boolean) { try { core.load(preset, fs, level(), keep); while (level() > -1 && forecast.load(work(preset)) > BUSY.ahead) { down++; core.load(preset, fs, level(), keep); } inCore = preset; hot = cool = 0; skip = 2; frames = 0; return true; } catch (e) { fall((e as Error).message); return false; } }
function fall(why: string) { const lost = preset; if (good !== preset) preset = good; core.load(preset, fs, level(), false); inCore = preset; core.control("ignition", 0); core.control("starter", 0); frames = 0; for (const [k, x] of chosen) core.control(k, x); core.fadeTo(1); postMessage({ type: "failed", id: lost.id, rev, why, back: preset }); }
/** Chosen on the page and lost when the core reads the preset again, so they are kept here. */
const LASTING: readonly CtrlKey[] = ["relief", "knock", "limiter", "pops", "antilag", "advance", "launch", "warmRate", "octane", "lhv", "stoich", "latent"], chosen = new Map<CtrlKey, number>(); let startTemp: number | null = null;
const reload = (keep = true) => { if (!accept(keep)) return; for (const [k, x] of chosen) core.control(k, x); if (startTemp !== null) core.control("temperature", startTemp); startTemp = null; core.fadeTo(1); };
function set(k: CtrlKey, x: number) { const lasting = LASTING.includes(k); if (lasting) chosen.set(k, x); if (pending && (lasting || k === "temperature")) { if (!lasting) startTemp = x; return; } core.control(k, x); } // while the sound fades out, they wait for the reload
/** Detail level in use: the chosen one, or lower when this device is too slow for it. */
const level = () => Math.max(Math.min(-1, quality), quality - down);
const forecast = new Forecast(), work = (p: EnginePreset) => effort(p, level(), core.cells); let skip = 0; // looks after a change whose load still holds something of the engine before
/** Runs fn once the sound has faded out, so nothing clicks. */
const whenSilent = (fn: () => void) => { pending = fn; core.fadeTo(0); };

/** The knobs: starting value, factor now and factor wanted. They glide, so turning one does not click. */
const knobs = ALL_KNOBS.filter(k => k.index >= 0).map(k => ({ ...k, base: 0, now: 1, want: 1 }));
function glide() { for (const k of knobs) if (k.now !== k.want) { k.now += (k.want - k.now) * 0.12; if (Math.abs(k.now - k.want) < 1e-3) k.now = k.want; core.tune(k.index, k.base * k.now); } }
function renderBlock(n: number) {
  glide();
  const t = performance.now(); core.render(n); busy += performance.now() - t; if (!Number.isFinite(core.snapshot[0]) || !Number.isFinite(core.layers[0][n - 1]) || !Number.isFinite(core.layers[2][n - 1])) { fall("numbers without a meaning"); core.render(n); } else if (core.snapshot[0] > 200 && (frames += n) > PROVEN * fs) good = inCore; meter?.add(core.layers, n);
  if (pending && core.fade === 0) { const f = pending; pending = null; f(); if (told !== rev) { told = rev; postMessage({ type: "loaded", rev }); } }
}
function account(now: number) {
  if (now - busyT0 < LOOK) return;
  load = busy / (now - busyT0); busy = 0; busyT0 = now; if (skip > 0) skip--; else if (!pending) forecast.learn(load, work(inCore)); adapt();
  if (sh) react(Atomics.load(sh.head, H.Underruns));
  if (++calm >= quiet) { calm = 0; target = Math.max(sh ? FILL.shared : FILL.messages, target - 240); }
}
/** The reserve was nearly or really empty. A device that has stumbled will do it again, so each time it takes twice as long until the reserve shrinks, up to half an hour. */
let quiet = CALM; function grow() { target = Math.min(FILL.max, target + 480); calm = 0; quiet = Math.min(7200, quiet * 2); }
/** Every change of level costs a short dip in the sound, so going back up needs patience, and more of it after every time it went wrong. */
function adapt() {
  if (pending) return; hot = load > BUSY.long ? hot + 1 : 0;
  if (load > BUSY.once || hot >= 3) { if (level() > -1) lower(); }
  else if (down > 0 && load * LIGHTER < ROOM) { if (++cool >= patience) { cool = 0; down--; whenSilent(() => reload()); } } else cool = 0;
}
function lower() { down++; hot = cool = 0; patience = Math.min(2400, patience * 3); whenSilent(() => reload()); }
/** A gap in the sound: keep a larger reserve, and if the machine is really too slow use less detail. */
function react(u: number) {
  if (u > under) grow();
  if (u > under && load > BUSY.long && level() > -1 && !pending) lower();
  under = u;
}
const extras = (ahead: number, frames: number) => [load, target / fs, level(), performance.timeOrigin + performance.now(), ahead / fs, frames, meter?.dB ?? 0];
let meter: SoundLevel | null = null;
/** The picture wants the last full cycle a few times a second. */
let watched = false, sentTable = 0;
function showCycle(now: number) { if (watched && now - sentTable > 180) { sentTable = now; const t = core.table(); postMessage({ type: "table", rev, table: t }, { transfer: [t.cyl.buffer, t.pipe.buffer, t.vol.buffer] as ArrayBuffer[] }); } }

function loopShared() {
  const s = sh!; // stays in here so that the audio thread can wake it at once. Leaves when the page sends a command.
  while (Atomics.load(s.head, H.Command) === handled) {
    const r = Atomics.load(s.head, H.Read), w = Atomics.load(s.head, H.Write), fill = (w - r) | 0;
    if (paused) break;
    if (fill >= target) full = true;
    else if (full && fill < target / 3) { const now = performance.now(); if (now - grownAt > 100) { grownAt = now; grow(); } } // running low: do not wait for a gap
    if (fill < target) {
      for (const k in CTRL) { const i = CTRL[k as CtrlKey]; if (k === "pedal" || k === "target") core.control(k, s.ctrl[i]); }
      renderBlock(BLOCK); ringWrite(s.data, w, core.layers, BLOCK); Atomics.store(s.head, H.Write, (w + BLOCK) | 0);
      if (++snapAt % 4 === 0) { s.snap.set(core.snapshot); s.snap.set(extras((w + BLOCK - Atomics.load(s.head, H.Read)) | 0, w + BLOCK), SNAP_SIZE); }
    } else Atomics.wait(s.head, H.Read, r, 20);
    const now = performance.now(); account(now); showCycle(now);
  }
  if (!paused) again.port2.postMessage(0); // back to the event loop, so the waiting command is delivered, then on
}
let handled = 0; // commands received so far. The page counts the ones it sent in H.Command
const again = new MessageChannel(); again.port1.onmessage = loopShared;
function pump() {
  if (paused || !port) return;
  while (produced - played < target) {
    const N = 256, x = new Float32Array(N * NLAY); renderBlock(N); for (let l = 0; l < NLAY; l++) x.set(core.layers[l].subarray(0, N), l * N);
    port.postMessage(x, [x.buffer]); produced += N;
  }
  const now = performance.now(); account(now); showCycle(now);
  if (now - snapAt > 15) { snapAt = now; const d = new Float64Array(SNAP_SIZE + SNAP_EXTRA); d.set(core.snapshot); d.set(extras(produced - played, produced), SNAP_SIZE); postMessage({ type: "snap", data: d }); }
}
self.onmessage = async (e: MessageEvent<ToWorker | { type: "under"; count: number }>) => {
  const m = e.data; if (m.type !== "init") handled++;
  if (m.type === "init") {
    fs = m.sampleRate; meter = new SoundLevel(fs); preset = good = inCore = m.preset; core = await Core.create(wasmBytes()); for (const k of knobs) k.base = core.tuned(k.index); core.load(preset, fs, quality);
    // run silently at speed first, so the browser has compiled the fast version of the code before any sound is needed
    core.control("mode", 2); core.setSpeed(3000); core.control("target", 3000); for (let t = performance.now(); performance.now() - t < 250;) core.render(BLOCK);
    { const t = performance.now(); for (let i = 0; i < 12; i++) core.render(BLOCK); forecast.learn((performance.now() - t) / (12 * BLOCK / fs * 1000), work(preset)); }
    core.control("mode", 0); accept(false); core.fadeTo(1);
    if (m.shared) { sh = openShared(m.shared); again.port2.postMessage(0); }
    else { port = m.port!; target = FILL.messages; port.onmessage = q => { played = q.data; pump(); }; pump(); }
    postMessage({ type: "ready" });
  } else if (!core) return;
  else if (m.type === "preset") { preset = m.preset; rev = m.rev; chosen.clear(); startTemp = null; down = 0; patience = 8; whenSilent(() => { core.control("ignition", 0); core.control("starter", 0); reload(false); }); }
  else if (m.type === "change") { preset = m.preset; rev = m.rev; if (!pending) whenSilent(() => reload()); } // the engine keeps running. Several changes in a row need one reload
  else if (m.type === "quality") { quality = m.quality; down = 0; patience = 8; whenSilent(() => reload()); }
  else if (m.type === "control") set(m.key, m.value);
  else if (m.type === "settings") for (const k in m.values) set(k as CtrlKey, m.values[k as CtrlKey]!);
  else if (m.type === "under") { if (m.count !== under) react(m.count); }
  else if (m.type === "tune") for (const k of knobs) k.want = m.factors[k.key] ?? 1;
  else if (m.type === "watch") { watched = m.on; sentTable = 0; }
  else if (m.type === "pause") { const was = paused; paused = m.on; full = false; if (was && !paused) { if (sh) again.port2.postMessage(0); else pump(); } }
};
