// AudioWorklet: reads the ring, mixes, outputs. No physics and no allocation per block here.
import { Player } from "./player.ts";
import { NLAY } from "../sim/core.ts";
import { H, RING, openShared, ringWrite, type Shared, type SharedBuffers } from "./ring.ts";
import type { MixSettings } from "./mixer.ts";
declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare function registerProcessor(name: string, c: unknown): void;

export type ToWorklet = { type: "shared"; buffers: SharedBuffers } | { type: "port"; port: MessagePort } | { type: "mix"; settings: MixSettings };
class Out extends AudioWorkletProcessor {
  private player = new Player(sampleRate); private sh: Shared | null = null; private link: MessagePort | null = null;
  private data = new Float32Array(0); private write = 0; private read = 0; private blocks = 0; private told = 0;
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => {
      const m = e.data;
      if (m.type === "mix") this.player.mixer.set(m.settings);
      else if (m.type === "shared") this.sh = openShared(m.buffers);
      else {
        this.link = m.port; this.data = new Float32Array(RING * NLAY);
        this.link.onmessage = (q: MessageEvent<Float32Array>) => { const x = q.data, n = x.length / NLAY; ringWrite(this.data, this.write, Array.from({ length: NLAY }, (_, l) => x.subarray(l * n, (l + 1) * n)), n); this.write += n; };
        this.link.postMessage(0);
      }
    };
  }
  process(_i: Float32Array[][], out: Float32Array[][]) {
    const L = out[0][0], R = out[0][1] ?? out[0][0], sh = this.sh;
    if (sh) {
      const r = Atomics.load(sh.head, H.Read), k = this.player.play(sh.data, r, (Atomics.load(sh.head, H.Write) - r) | 0, L, R);
      if (k) { Atomics.add(sh.head, H.Read, k); Atomics.notify(sh.head, H.Read); }
      Atomics.store(sh.head, H.Underruns, this.player.underruns);
    } else if (this.link) {
      this.read += this.player.play(this.data, this.read, this.write - this.read, L, R);
      if (this.read - this.told >= 512) { this.told = this.read; this.link.postMessage(this.read); }
    }
    if (++this.blocks % 24 === 0) { this.port.postMessage({ under: this.player.underruns, loud: this.player.mixer.loudness, lim: this.player.mixer.reduction, fill: sh ? 0 : this.write - this.read }); this.player.mixer.reduction = 1; }
    return true;
  }
}
registerProcessor("ice-out", Out);
