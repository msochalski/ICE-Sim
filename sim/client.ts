// Runs on the page: starts the audio output and the physics thread and connects them.
import { SNAP, SNAP_SIZE, STATE, type CtrlKey, type CycleTable, type Settings, type SnapKey, CTRL } from "./core.ts";
import { H, RING, SNAP_EXTRA, makeShared, openShared, type Shared, type SharedBuffers } from "../audio/ring.ts";
import { Player } from "../audio/player.ts";
import { ringWrite } from "../audio/ring.ts";
import { NLAY } from "./core.ts";
import { DEFAULT_MIX, type MixSettings } from "../audio/mixer.ts";
import { EngineClock } from "../render/clock.ts";
import type { Tuning } from "../audio/tuning.ts";
import type { EnginePreset } from "../presets/schema.ts";
import workletUrl from "../audio/worklet.ts?worker&url";
import PhysicsWorker from "./worker.ts?worker&inline";

export interface Health { load: number; buffer: number; underruns: number; quality: number; mode: "shared memory" | "messages" | "messages (page audio)"; loudness: number; limiter: number; /** dB(A), all sound sources together at 1 m */ level: number }
export class SimClient {
  ctx: AudioContext | null = null; analyser: AnalyserNode | null = null; ready = false;
  readonly health: Health = { load: 0, buffer: 0, underruns: 0, quality: 0, mode: "messages", loudness: 0, limiter: 1, level: 0 };
  private worker: Worker | null = null; private node: AudioWorkletNode | null = null; private player: Player | null = null;
  private shared: Shared | null = null; private snap: Float64Array = new Float64Array(SNAP_SIZE + SNAP_EXTRA); private mix = structuredClone(DEFAULT_MIX); preset: EnginePreset; private factors: Tuning = {};
  onLoaded: () => void = () => {}; /** the physics could not go on with this engine and went back to another one */ onFailed: (back: EnginePreset) => void = () => {}; private rev = 0;
  /** The last full cycle of the running engine, renewed a few times a second. */ cycle: CycleTable | null = null;
  private clock = new EngineClock(); private copy = new Float64Array(SNAP_SIZE + SNAP_EXTRA);
  constructor(preset: EnginePreset) { this.preset = preset; this.place(preset); }

  /** Must be called from a click or key press, browsers do not allow sound before that. */
  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const ctx = this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    this.analyser = new AnalyserNode(ctx, { fftSize: 8192, smoothingTimeConstant: 0.75 }); this.analyser.connect(ctx.destination);
    const worker = this.worker = new PhysicsWorker();
    const isReady = new Promise<void>((res, rej) => { worker.onerror = e => rej(new Error(e.message || "The physics thread did not start")); worker.onmessage = e => this.receive(e.data, res); });
    let buffers: SharedBuffers | undefined, port: MessagePort | undefined, out: MessagePort | undefined;
    const isolated = typeof SharedArrayBuffer !== "undefined" && globalThis.crossOriginIsolated;
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      this.node = new AudioWorkletNode(ctx, "ice-out", { numberOfInputs: 0, outputChannelCount: [2] }); this.node.connect(this.analyser);
      this.node.port.onmessage = e => { const m = e.data; if (m.sound) { this.onSound(m.sound[0], m.sound[1]); return; } this.health.underruns = m.under; this.health.loudness = m.loud; this.health.limiter = m.lim; if (!this.shared) worker.postMessage({ type: "under", count: m.under }); };
    } catch (e) { console.warn("AudioWorklet is not available here, mixing on the page instead", e); }
    if (isolated && this.node) { buffers = makeShared(); this.shared = openShared(buffers); this.health.mode = "shared memory"; this.node.port.postMessage({ type: "shared", buffers }); }
    else { const c = new MessageChannel(); port = c.port1; out = c.port2; if (this.node) this.node.port.postMessage({ type: "port", port: out }, [out]); else this.pageAudio(ctx, out); }
    this.sendMix(); const first = this.preset;
    worker.postMessage({ type: "init", sampleRate: ctx.sampleRate, preset: this.preset, shared: buffers, port }, port ? [port] : []);
    if (ctx.state !== "running") await ctx.resume();
    await isReady; this.ready = true; if (this.preset !== first) this.load(this.preset); // another engine was chosen in the meantime
    this.post({ type: "tune", factors: this.factors }); this.post({ type: "watch", on: true });
    document.addEventListener("visibilitychange", () => this.hide(document.hidden));
  }
  /** Fallback for pages where AudioWorklet is blocked. */
  private pageAudio(ctx: AudioContext, port: MessagePort) {
    this.health.mode = "messages (page audio)"; const p = this.player = new Player(ctx.sampleRate), data = new Float32Array(RING * NLAY); let w = 0, r = 0, ticks = 0;
    port.onmessage = q => { const x = q.data as Float32Array, n = x.length / NLAY; ringWrite(data, w, Array.from({ length: NLAY }, (_, l) => x.subarray(l * n, (l + 1) * n)), n); w += n; }; port.postMessage(0);
    const sp = ctx.createScriptProcessor(1024, 0, 2); sp.connect(this.analyser!);
    sp.onaudioprocess = e => { r += p.play(data, r, w - r, e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1)); port.postMessage(r); if (this.taping) this.onSound(e.outputBuffer.getChannelData(0).slice(), e.outputBuffer.getChannelData(1).slice());
      this.health.underruns = p.underruns; this.health.loudness = p.mixer.loudness; if (++ticks % 8 === 0) { this.health.limiter = p.mixer.reduction; p.mixer.reduction = 1; this.worker!.postMessage({ type: "under", count: p.underruns }); } };
  }
  private receive(m: { type: string; data?: Float64Array; rev?: number; back?: EnginePreset; table?: CycleTable }, ready: () => void) { if (m.type === "table") { if (m.rev === this.rev && this.loaded) this.cycle = m.table!; return; } if (m.type === "ready") ready(); else if (m.type === "snap") this.snap = m.data!; else if (m.type === "loaded") { this.loaded = m.rev === this.rev; this.clock.reset(); this.onLoaded(); } else if (m.type === "failed" && m.rev === this.rev) { this.preset = m.back!; this.cycle = null; this.loaded = true; this.clock.reset(); this.place(m.back!); this.sendMix(); this.onFailed(m.back!); } }
  private loaded = true;
  private post(m: unknown) {
    if (!this.ready) return; // the thread is still starting, everything is sent again after that
    if (this.shared) { Atomics.add(this.shared.head, H.Command, 1); Atomics.notify(this.shared.head, H.Read); }
    this.worker?.postMessage(m);
  }
  control(key: CtrlKey, value: number) {
    if (this.shared && (key === "pedal" || key === "target")) this.shared.ctrl[CTRL[key]] = value; else this.post({ type: "control", key, value });
  }
  /** Fuel, timing, limiter and so on. They stay until the next engine is loaded. */
  settings(values: Settings) { if (this.ready) this.post({ type: "settings", values }); if (values.lhv) this.fuel = { lhv: values.lhv, stoichAFR: values.stoich ?? this.preset.fuel.stoichAFR }; }
  /** what is in the tank now */ fuel = { lhv: 43e6, stoichAFR: 14.6 };
  load(p: EnginePreset) { this.preset = p; this.cycle = null; this.loaded = !this.ready; this.place(p); if (this.ready) { this.post({ type: "preset", preset: p, rev: ++this.rev }); this.sendMix(); } }
  /** Other sizes for the engine that is running. It keeps its speed and its temperature. */
  change(p: EnginePreset) { this.preset = p; this.cycle = null; this.place(p); if (this.ready) { this.loaded = false; this.post({ type: "change", preset: p, rev: ++this.rev }); this.sendMix(); } }
  /** The mixed sound in pieces, while it is recorded. */ onSound: (left: Float32Array, right: Float32Array) => void = () => {}; private taping = false;
  record(on: boolean) { this.taping = on; this.node?.port.postMessage({ type: "record", on }); }
  /** How the engine sounds right now, for a run computed elsewhere. */ get sound() { return { mix: structuredClone(this.mix), tuning: { ...this.factors } }; }
  quality(q: number) { this.post({ type: "quality", quality: q }); }
  private place(p: EnginePreset) { this.fuel = { lhv: p.fuel.lhv, stoichAFR: p.fuel.stoichAFR }; this.mix.exhaustPos = p.exhaust.flatMap(e => (e.type === "outlet" ? [e.position] : [])); this.mix.intakePos = p.intake.position; }
  setMix(s: Partial<MixSettings>) { Object.assign(this.mix, s); this.sendMix(); }
  /** Factors on the sound constants, 1 = starting value. */
  tune(f: Tuning) { this.factors = f; this.setMix({ bass: f.bass ?? 1 }); if (this.ready) this.post({ type: "tune", factors: f }); }
  private sendMix() { this.node?.port.postMessage({ type: "mix", settings: this.mix }); this.player?.mixer.set(structuredClone(this.mix)); }
  /** Hidden tab: stop cleanly, and carry on from the same state later. */
  private async hide(on: boolean) { if (on) { await this.ctx!.suspend(); this.post({ type: "pause", on }); } else { this.post({ type: "pause", on }); await this.ctx!.resume(); } }
  /** Call once per frame, then read values with get(). */
  update() {
    if (this.shared) { const s = this.shared.snap, at = SNAP_SIZE + 3; for (let i = 0; i < 4; i++) { const t = s[at]; this.copy.set(s); if (s[at] === t) break; } this.snap = this.copy; } // copied again if the other thread was just writing
    this.health.load = this.snap[SNAP_SIZE]; this.health.buffer = this.snap[SNAP_SIZE + 1]; this.health.quality = this.snap[SNAP_SIZE + 2]; this.health.level = this.snap[SNAP_SIZE + 6];
  }
  get(k: SnapKey) { return this.snap[SNAP.indexOf(k)]; }
  /** Crank angle in degrees, without limit, that can be heard at this moment. */
  audibleAngle() {
    if (!this.snap[SNAP_SIZE + 3]) return 0; this.clock.latency = this.ctx?.outputLatency || this.ctx?.baseLatency || 0;
    return this.clock.audible({ deg: this.get("deg"), at: this.snap[SNAP_SIZE + 3] - performance.timeOrigin, ahead: this.snap[SNAP_SIZE + 4], rpm: this.get("rpm") }, performance.now());
  }
  get state() { return STATE[this.get("state")] ?? "Off"; }
}
