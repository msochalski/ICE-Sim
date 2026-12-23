// How sound and data travel between the threads.
// 1. Shared memory: a lock-free ring buffer. Needs a cross-origin isolated page (see vite.config.ts).
// 2. Messages: used where the page cannot be isolated. Slower, so it keeps a larger reserve.
import { NLAY, SNAP_SIZE } from "../sim/core.ts";
/** The sound layers and the speed of the car. */
export const RLAY = NLAY + 1;
export const RING = 8192;           // frames, power of two
export const H = { Write: 0, Read: 1, Underruns: 2, Command: 3, Size: 8 } as const; // Int32 slots. Command counts the messages sent to the worker
export interface Shared { head: Int32Array; data: Float32Array; snap: Float64Array; ctrl: Float64Array }
export type SharedBuffers = { head: SharedArrayBuffer; data: SharedArrayBuffer; snap: SharedArrayBuffer; ctrl: SharedArrayBuffer };
export const CTRL_SIZE = 16, SNAP_EXTRA = 7; // extra snapshot numbers: load of the physics thread, target fill, quality, then for the picture: time written in ms, sound buffered then in s, frames written
export function makeShared(): SharedBuffers {
  return { head: new SharedArrayBuffer(4 * H.Size), data: new SharedArrayBuffer(4 * RING * RLAY), snap: new SharedArrayBuffer(8 * (SNAP_SIZE + SNAP_EXTRA)), ctrl: new SharedArrayBuffer(8 * CTRL_SIZE) };
}
export const openShared = (b: SharedBuffers): Shared => ({ head: new Int32Array(b.head), data: new Float32Array(b.data), snap: new Float64Array(b.snap), ctrl: new Float64Array(b.ctrl) });
/** Copies n frames of every layer to frame position w. Layers are stored one after another, not interleaved. */
export function ringWrite(data: Float32Array, w: number, layers: Float32Array[], n: number) {
  const p = w & (RING - 1), a = Math.min(n, RING - p);
  for (let l = 0; l < RLAY; l++) { data.set(layers[l].subarray(0, a), l * RING + p); if (a < n) data.set(layers[l].subarray(a, n), l * RING); }
}
export function ringRead(data: Float32Array, r: number, layers: Float32Array[], n: number) {
  const p = r & (RING - 1), a = Math.min(n, RING - p);
  for (let l = 0; l < RLAY; l++) { layers[l].set(data.subarray(l * RING + p, l * RING + p + a)); if (a < n) layers[l].set(data.subarray(l * RING, l * RING + n - a), a); }
}
