// Renders one engine through the same mixer as the app into a stereo WAV: start, idle, two blips, a pull on the dyno, overrun, switch off.
// node tools/render.ts <preset id> <out.wav> [listener] [surroundings]
import { newCore, preset, writeWav } from "./lib.ts"; import { Mixer, DEFAULT_MIX, type Listener, type Surroundings } from "../audio/mixer.ts";
const [, , id, out, listener = "behind", surroundings = "street"] = process.argv; if (!id || !out) { console.error("node tools/render.ts <preset id> <out.wav> [listener] [surroundings]"); process.exit(1); }
const FS = 48000, B = 128, p = preset(id), c = await newCore(), m = new Mixer(FS), top = p.limits.redline, idle = p.limits.idle;
m.set({ ...DEFAULT_MIX, volume: 0.7, listener: listener as Listener, surroundings: surroundings as Surroundings, exhaustPos: p.exhaust.flatMap(e => (e.type === "outlet" ? [e.position] : [])), intakePos: p.intake.position });
c.load(p, FS); c.fadeTo(1);
const PULL = 11, LEN = 26, L = new Float32Array(LEN * FS), R = new Float32Array(LEN * FS), at: [number, () => void][] = [
  [0.4, () => { c.control("ignition", 1); c.control("starter", 1); }],
  [5, () => c.control("pedal", 0.5)], [5.45, () => c.control("pedal", 0)], [7.5, () => c.control("pedal", 1)], [8.1, () => c.control("pedal", 0)],
  [PULL - 0.8, () => { c.control("mode", 1); c.control("target", idle * 2); c.control("pedal", 0.3); }], [PULL, () => c.control("pedal", 1)],
  [PULL + 8, () => c.control("pedal", 0)], [PULL + 9.5, () => { c.control("mode", 0); }], [LEN - 4, () => c.control("ignition", 0)]];
let peak = 0, sum = 0;
for (let i = 0; i + B <= L.length; i += B) {
  const t = i / FS; while (at.length && at[0][0] <= t) at.shift()![1]();
  if (t > PULL && t < PULL + 9.5) c.control("target", t < PULL + 8 ? idle * 2 + (top * 0.97 - idle * 2) * (t - PULL) / 8 : top * 0.97 - (top * 0.97 - idle * 2) * (t - PULL - 8) / 1.5);
  c.render(B); m.process(c.layers.map(x => x.subarray(0, B)), L.subarray(i, i + B), R.subarray(i, i + B));
}
for (const x of [L, R]) for (const v of x) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
writeWav(out, [L, R]); console.log(`${id}: ${out}, peak ${(20 * Math.log10(peak)).toFixed(1)} dBFS, level ${(10 * Math.log10(sum / (2 * L.length))).toFixed(1)} dBFS`);
