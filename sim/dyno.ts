// Full load curve on the dyno, computed apart from the running engine (spec 9): each speed is held until steady, then averaged over 8 cycles.
import DynoWorker from "./dyno.worker.ts?worker&inline";
import type { EnginePreset } from "../presets/schema.ts";
import type { DynoPoint } from "./dyno.point.ts";
import type { Settings } from "./core.ts";
export type { DynoPoint };
/** Even steps from just above idle to the redline, plus every speed with a published figure. */
export function sweepSpeeds(p: EnginePreset, n = 13): number[] {
  const a = Math.max(1000, Math.ceil((p.limits.idle * 1.35) / 100) * 100), b = p.limits.redline, out = Array.from({ length: n }, (_, i) => Math.round((a + (b - a) * i / (n - 1)) / 50) * 50), ref = [...p.reference.torque, ...p.reference.power].map(q => q[0]), near = (b - a) / (n - 1) * 0.3;
  return [...new Set([...out.filter((r, i) => i === 0 || i === n - 1 || !ref.some(q => Math.abs(q - r) < near)), ...ref])].sort((x, y) => x - y);
}
/** Runs the speeds on up to `threads` workers. Returns a function that stops it. */
export function sweep(p: EnginePreset, rpms: number[], quality: number, threads: number, onPoint: (q: DynoPoint) => void, onEnd: (error?: string) => void, settings: Settings = {}): () => void {
  const queue = [...rpms].sort((a, b) => b - a), ws: Worker[] = []; let open = queue.length, over = false; const end = (e?: string) => { if (over) return; over = true; for (const w of ws) w.terminate(); onEnd(e); };
  for (let i = 0; i < Math.min(threads, rpms.length); i++) { const w = new DynoWorker(); ws.push(w); const next = () => { const rpm = queue.shift(); if (rpm) w.postMessage({ preset: p, rpm, quality, settings }); }; w.onerror = e => end(e.message || "The dyno thread did not start"); w.onmessage = e => { if (over) return; onPoint(e.data as DynoPoint); if (--open === 0) end(); else next(); }; next(); }
  return () => end();
}
