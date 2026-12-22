// The engines a user has built. Each one has its own place in the storage of this browser, so two open tabs do not overwrite each other's engines.
import { check, derive, pack, type OwnEngine } from "../presets/saved.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { PRESETS } from "../presets/index.ts";
const KEY = "ice-sim-engine:", LAST = "ice-sim-last"; export const isOwn = (id: string) => id.startsWith("own_"); export const MAX_OWN = 200;
export class Library {
  readonly engines = new Map<string, OwnEngine>(); /** false: this browser stores nothing, for example in a private window */ stored = true;
  constructor() { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (!k.startsWith(KEY)) continue; let x: unknown; try { x = JSON.parse(localStorage.getItem(k)!); } catch { continue; } const r = check(x); if ("engine" in r && isOwn(r.engine.preset.id)) this.engines.set(r.engine.preset.id, r.engine); } } catch { this.stored = false; } }
  get list() { return [...this.engines.values()].sort((a, b) => a.preset.name.localeCompare(b.preset.name)); }
  find(id: string): EnginePreset | undefined { return this.engines.get(id)?.preset ?? PRESETS.find(p => p.id === id); }
  base(id: string): EnginePreset | undefined { return PRESETS.find(p => p.id === this.engines.get(id)?.base); }
  private free(name: string) { const used = new Set([...PRESETS.map(p => p.name), ...this.list.map(e => e.preset.name)]); let s = name.slice(0, 56); for (let i = 2; used.has(s); i++) s = `${name.slice(0, 54)} ${i}`; return s; }
  /** A new own engine from any other one. */
  add(from: EnginePreset, name: string, base = isOwn(from.id) ? this.engines.get(from.id)?.base ?? "" : from.id): EnginePreset {
    let id = ""; do id = `own_${Math.random().toString(36).slice(2, 10)}`; while (this.engines.has(id)); const p = derive(from, id, this.free(name.trim() || "My engine")); if (isOwn(from.id) || base === "") p.reference = structuredClone(from.reference); this.engines.set(id, pack(p, base)); this.save(p); return p;
  }
  save(p: EnginePreset) { const e = this.engines.get(p.id); if (!e) return; e.preset = p; try { localStorage.setItem(KEY + p.id, JSON.stringify(e)); this.stored = true; } catch { this.stored = false; } }
  remove(id: string) { this.engines.delete(id); try { localStorage.removeItem(KEY + id); } catch { /* nothing was stored */ } }
  /** The engine that was open last, so the page comes back to it. Only for own engines. */
  get last() { try { const id = localStorage.getItem(LAST) ?? ""; return this.engines.has(id) ? id : ""; } catch { return ""; } } set last(id: string) { try { if (isOwn(id)) localStorage.setItem(LAST, id); else localStorage.removeItem(LAST); } catch { /* works without */ } }
}
