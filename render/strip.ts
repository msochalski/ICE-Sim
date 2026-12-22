// The colours of all pipes and volumes: one strip of texture with a pixel per 3 cm of pipe and one per volume, coloured by the pressure at the shown crank angle.
import * as T from "three";
import type { EnginePreset } from "../presets/schema.ts";
import { TAB, type CycleTable } from "../sim/core.ts";
const AMB = 101325;
/** Blue below the pressure outside, grey at it, red above it. Full colour at 0.7 bar difference. Writes sRGB 0..255. */
export function pressureColour(pa: number, out: { [i: number]: number }, at = 0) { const x = Math.max(-1, Math.min(1, (pa - AMB) / 7e4)), t = Math.sqrt(Math.abs(x)) * 0.35 + Math.abs(x) * 0.65, A = x < 0 ? [38, 104, 214] : [214, 38, 26]; out[at] = 188 + (A[0] - 188) * t; out[at + 1] = 188 + (A[1] - 188) * t; out[at + 2] = 186 + (A[2] - 186) * t; }
export interface Slot { first: number; count: number }
export class Strip {
  readonly tex: T.DataTexture; readonly mat: T.MeshStandardMaterial; private data: Uint8Array; private slots = new Map<string, Slot>(); private width = 0; private cells: number[] = []; private vols: string[];
  constructor(p: EnginePreset) {
    const pipes = p.exhaust.filter(e => e.type === "pipe"), vols = p.exhaust.flatMap(e => (e.type === "volume" || e.type === "catalyst" ? [e.id] : [])), n = p.cylinders.length, px = (len: number) => Math.max(4, Math.ceil(len / 0.03)); for (const c of p.cylinders) this.cells.push(px(p.intake.runnerLength), px(c.headerLength)); for (const e of pipes) this.cells.push(px(e.length));
    const slot = (id: string, count: number) => { this.slots.set(id, { first: this.width + 1, count }); this.width += count + 2; };
    for (let i = 0; i < n; i++) { slot(`in${i}`, this.cells[2 * i]); slot(`ex${i}`, this.cells[2 * i + 1]); } pipes.forEach((e, i) => slot(e.id, this.cells[2 * n + i])); this.vols = ["plenum", ...vols]; for (const v of this.vols) slot(v, 1); slot("charge", 1);
    this.data = new Uint8Array(4 * this.width).fill(200); this.tex = new T.DataTexture(this.data, this.width, 1, T.RGBAFormat); this.tex.colorSpace = T.SRGBColorSpace; this.tex.magFilter = this.tex.minFilter = T.LinearFilter; this.tex.needsUpdate = true;
    this.mat = new T.MeshStandardMaterial({ map: this.tex, metalness: 0.35, roughness: 0.42, side: T.DoubleSide });
  }
  has(id: string) { return this.slots.has(id); }
  /** Adds a shape that wears the colours of a pipe or volume. along: uv.x runs from the start of the pipe to its end. */
  add(to: T.Group, g: T.BufferGeometry, id: string, along = false) { if (g.index) g = g.toNonIndexed(); const s = this.slots.get(id)!, uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, (s.first + (along ? 0.5 + uv.getX(i) * (s.count - 1) : 0.5)) / this.width, 0.5); const m = new T.Mesh(g, this.mat); to.add(m); return m; }
  private put(i: number, pa: number) { pressureColour(pa, this.data, 4 * i); this.data[4 * i + 3] = 255; }
  /** row angle in degrees of the cycle table, boost in bar above the pressure outside */
  update(tab: CycleTable, deg: number, boost = 0) {
    const f = (((deg % 720) + 720) % 720) / TAB.pipeDeg, r = Math.floor(f) % TAB.pipeRows, s = (r + 1) % TAB.pipeRows, q = f - Math.floor(f); if (tab.start.length !== this.cells.length) return;
    let w = 0; const strip = (count: number, get: (c: number) => number) => { for (let c = -1; c <= count; c++) this.put(w++, get(Math.max(0, Math.min(count - 1, c)))); }, mix = (a: number) => tab.pipe[r * tab.cells + a] * (1 - q) + tab.pipe[s * tab.cells + a] * q;
    for (let i = 0; i < this.cells.length; i++) { const m = tab.count[i], a = tab.start[i], e = this.cells[i]; strip(e, c => { const x = Math.max(0, Math.min(m - 1, (c + 0.5) / e * m - 0.5)), j = Math.min(m - 2, Math.floor(x)); return m < 2 ? mix(a) : mix(a + j) * (1 - x + j) + mix(a + j + 1) * (x - j); }); } for (let v = 0; v < this.vols.length; v++) strip(1, () => tab.vol[r * tab.nv + v] * (1 - q) + tab.vol[s * tab.nv + v] * q); strip(1, () => AMB + boost * 1e5);
    this.tex.needsUpdate = true;
  }
  neutral() { for (let i = 0; i < this.width; i++) this.put(i, AMB); this.tex.needsUpdate = true; }
}
