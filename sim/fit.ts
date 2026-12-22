// Finds the unknown sizes of an engine from its torque and power, in a thread of its own.
import FitWorker from "./fit.worker.ts?worker&inline"; import type { EnginePreset } from "../presets/schema.ts"; import type { MatchResult } from "./match.ts";
/** Returns a function that stops it. */
export function fit(p: EnginePreset, progress: (x: number) => void, end: (m: MatchResult | null, error?: string) => void): () => void {
  const w = new FitWorker(); let over = false; const done = (m: MatchResult | null, e?: string) => { if (over) return; over = true; w.terminate(); end(m, e); };
  w.onmessage = e => { if (over) return; if (e.data.result) done(e.data.result as MatchResult); else progress(e.data.progress as number); }; w.onerror = e => done(null, e.message || "The search did not start"); w.postMessage(p); return () => done(null);
}
