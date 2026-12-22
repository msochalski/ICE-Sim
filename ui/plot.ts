// A small line chart on a canvas: one pair of axes, thin lines, crosshair with a tooltip that also works with the arrow keys.
export interface Axis { min: number; max: number; ticks: number[]; log?: boolean; label: string; fmt?: (v: number) => string }
export interface Series { name: string; color: string /* CSS variable name */; x: ArrayLike<number>; y: ArrayLike<number>; fill?: boolean; mark?: "ring" | "dot" | "diamond" /* points instead of a line */; quiet?: boolean /* no tooltip */ }
/** Curves are read between their points at the exact place of the crosshair, marks only close by. */
export interface Hit { s: Series; i: number; x: number; y: number }
export interface View { x: Axis; y: Axis; series: Series[]; cursor?: { x: number; y?: number } | null; bands?: { from: number; to: number; name: string }[]; empty?: string; loop?: boolean; tip?: (hit: { x: number; rows: Hit[] }) => string[] }
const css = (el: Element, n: string) => getComputedStyle(el).getPropertyValue(n).trim() || "#888", minus = (s: string) => s.replace(/(^|\s)-(?=[\d.])/, "$1\u2212"), PAD = { l: 50, r: 14, t: 26, b: 42 };
/** Round steps that cover 0 to at least max. */
export function upTo(max: number, n = 4): { max: number; ticks: number[] } { const raw = Math.max(max, 1e-6) / n, e = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(q => q * e >= raw * 0.999)! * e, k = Math.max(1, Math.ceil(max / step - 1e-9)); return { max: k * step, ticks: Array.from({ length: k + 1 }, (_, i) => +(i * step).toPrecision(6)) }; }
/** An axis end that follows the data up at once and down only when the curve has become small, so the scale does not jump. */
export class Scale { private top = 0; to(v: number, n = 4) { if (v > this.top || v < this.top * 0.42) this.top = upTo(v * 1.04, n).max; return upTo(this.top, n); } }
export class Plot {
  readonly canvas: HTMLCanvasElement; visible = true; private tipBox: HTMLElement; private at: { x: number; y: number } | null = null; private view: View | null = null; private color = new Map<string, string>(); private theme = "";
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas; const wrap = document.createElement("div"); wrap.className = "plot"; canvas.replaceWith(wrap); this.tipBox = document.createElement("div"); this.tipBox.className = "tip"; this.tipBox.hidden = true; wrap.append(canvas, this.tipBox); canvas.tabIndex = 0;
    const move = (p: { x: number; y: number } | null) => { this.at = p; this.paint(); };
    canvas.addEventListener("pointermove", e => move({ x: e.offsetX, y: e.offsetY })); canvas.addEventListener("pointerleave", () => move(null)); canvas.addEventListener("blur", () => move(null));
    canvas.addEventListener("keydown", e => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!d) return; e.preventDefault(); const w = canvas.clientWidth; move({ x: Math.min(w - PAD.r, Math.max(PAD.l, (this.at?.x ?? w / 2) + d * (e.shiftKey ? 20 : 4))), y: this.at?.y ?? canvas.clientHeight / 2 }); });
    new IntersectionObserver(q => { this.visible = q[q.length - 1].isIntersecting; if (this.visible) this.paint(); }, { rootMargin: "80px" }).observe(canvas); new ResizeObserver(() => this.paint()).observe(canvas);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.paint());
  }
  draw(v: View) { this.view = v; if (this.visible) this.paint(); }
  private c(n: string) { let v = this.color.get(n); if (!v) this.color.set(n, v = css(this.canvas, n)); return v; }
  private paint() {
    const v = this.view, c = this.canvas; if (!v) return; const W = c.clientWidth, H = c.clientHeight, dpr = Math.min(2, devicePixelRatio), g = c.getContext("2d")!; if (!W || !H) return;
    const theme = getComputedStyle(c).color + document.documentElement.dataset.theme; if (theme !== this.theme) { this.theme = theme; this.color.clear(); } // colours are read again only when light and dark change
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.font = `13px ${getComputedStyle(c).fontFamily}`; g.lineWidth = 1;
    const ink = this.c("--soft"), line = this.c("--line"), strong = this.c("--ink"), ground = this.c("--bg"), w = W - PAD.l - PAD.r, h = H - PAD.t - PAD.b;
    const pos = (a: Axis, q: number) => (a.log ? Math.log(Math.max(q, a.min * 0.5) / a.min) / Math.log(a.max / a.min) : (q - a.min) / (a.max - a.min)), X = (q: number) => PAD.l + w * pos(v.x, q), Y = (q: number) => PAD.t + h * (1 - pos(v.y, q));
    g.strokeStyle = line; g.fillStyle = ink; g.textAlign = "right"; g.textBaseline = "middle"; for (const t of v.y.ticks) { const y = Math.round(Y(t)) + 0.5; g.beginPath(); g.moveTo(PAD.l, y); g.lineTo(W - PAD.r, y); g.stroke(); g.fillText(minus(v.y.fmt?.(t) ?? String(t)), PAD.l - 7, y); }
    g.textBaseline = "alphabetic"; g.textAlign = "center"; let last = -99; for (const t of v.x.ticks) { const x = X(t), s = minus(v.x.fmt?.(t) ?? String(t)), half = g.measureText(s).width / 2; g.beginPath(); g.moveTo(Math.round(x) + 0.5, PAD.t + h); g.lineTo(Math.round(x) + 0.5, PAD.t + h + 4); g.stroke(); if (x - half > last + 6) { g.fillText(s, Math.min(x, W - half), PAD.t + h + 17); last = x + half; } }
    g.textAlign = "right"; g.fillText(v.x.label, W - PAD.r, H - 6); g.textAlign = "left"; g.fillText(v.y.label, 4, 12);
    if (v.bands) { g.textAlign = "center"; for (const b of v.bands) { const a = X(b.from), z = X(b.to); if (b.from > v.x.min) { g.beginPath(); g.moveTo(Math.round(a) + 0.5, PAD.t); g.lineTo(Math.round(a) + 0.5, PAD.t + h); g.stroke(); } if (z - a > g.measureText(b.name).width + 6) g.fillText(b.name, (a + z) / 2, PAD.t + 14); } }
    if (v.empty) { g.textAlign = "center"; g.fillStyle = ink; g.fillText(v.empty, PAD.l + w / 2, PAD.t + h / 2); this.tipBox.hidden = true; return; }
    g.save(); g.beginPath(); g.rect(PAD.l - 6, PAD.t - 6, w + 12, h + 12); g.clip(); g.lineJoin = "round";
    for (const s of v.series) { const n = Math.min(s.x.length, s.y.length), col = this.c(s.color); if (!n) continue; g.strokeStyle = col; g.fillStyle = col;
      if (s.mark) { for (let i = 0; i < n; i++) { const x = X(s.x[i]), y = Y(s.y[i]); g.beginPath(); if (s.mark === "diamond") { g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.closePath(); } else g.arc(x, y, s.mark === "ring" ? 6 : 4, 0, 7); if (s.mark === "ring") { g.fillStyle = ground; g.fill(); g.lineWidth = 2.5; g.stroke(); } else { g.fill(); g.lineWidth = 2; g.strokeStyle = ground; g.stroke(); g.strokeStyle = col; } } continue; }
      g.beginPath(); for (let i = 0; i < n; i++) { const x = X(s.x[i]), y = Y(s.y[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.lineWidth = 2; g.stroke();
      if (s.fill) { g.lineTo(X(s.x[n - 1]), PAD.t + h); g.lineTo(X(s.x[0]), PAD.t + h); g.globalAlpha = 0.1; g.fill(); g.globalAlpha = 1; } }
    if (v.cursor) { g.strokeStyle = this.c("--accent"); g.fillStyle = this.c("--accent"); g.lineWidth = 2; const x = X(v.cursor.x); if (v.cursor.y === undefined) { g.beginPath(); g.moveTo(x, PAD.t); g.lineTo(x, PAD.t + h); g.stroke(); } else { g.beginPath(); g.arc(x, Y(v.cursor.y), 6, 0, 7); g.fill(); g.strokeStyle = ground; g.stroke(); } }
    g.restore(); this.hover(v, g, X, Y, W, h, strong, ground);
  }
  private hover(v: View, g: CanvasRenderingContext2D, X: (q: number) => number, Y: (q: number) => number, W: number, h: number, ink: string, ground: string) {
    const at = this.at; this.tipBox.hidden = true; if (!at || !v.tip || at.x < PAD.l - 8 || at.x > W - PAD.r + 8) return; const rows: Hit[] = []; let bx = NaN;
    const loop = !!v.loop; // a closed curve: nearest point in both directions
    for (const s of v.series) { if (s.quiet) continue; let k = -1, d0 = 1e9; for (let i = 0; i < s.x.length; i++) { const dx = X(s.x[i]) - at.x, d = loop ? Math.hypot(dx, Y(s.y[i]) - at.y) : Math.abs(dx); if (d < d0) { d0 = d; k = i; } } if (k < 0 || (s.mark && d0 > 14)) continue; let x = s.x[k], y = s.y[k];
      if (!loop && !s.mark) { const f = Math.min(1, Math.max(0, (at.x - PAD.l) / (W - PAD.l - PAD.r))); x = v.x.min + f * (v.x.max - v.x.min); const n = s.x.length, a = s.x[0], z = s.x[n - 1]; if (x < a || x > z) { if (Math.min(Math.abs(X(a) - at.x), Math.abs(X(z) - at.x)) > 14) continue; x = s.x[k]; } else { let j = Math.min(n - 1, Math.max(1, x > s.x[k] ? k + 1 : k)); const t = (x - s.x[j - 1]) / (s.x[j] - s.x[j - 1] || 1); y = s.y[j - 1] + (s.y[j] - s.y[j - 1]) * t; } }
      rows.push({ s, i: k, x, y }); if (Number.isNaN(bx) || !s.mark) bx = x; }
    if (!rows.length) return; const x = X(bx); g.lineWidth = 1; g.strokeStyle = ink; if (!loop) { g.beginPath(); g.moveTo(x, PAD.t); g.lineTo(x, PAD.t + h); g.stroke(); }
    for (const r of rows) { g.beginPath(); g.arc(X(r.x), Y(r.y), 5, 0, 7); g.fillStyle = this.c(r.s.color); g.fill(); g.strokeStyle = ground; g.lineWidth = 2; g.stroke(); }
    const lines = v.tip({ x: bx, rows }), b = this.tipBox; b.replaceChildren(...lines.map((t, i) => { const p = document.createElement(i ? "span" : "b"); p.textContent = minus(t); return p; })); b.hidden = false; const tw = b.offsetWidth; b.style.left = `${Math.max(0, x + 14 + tw > W ? x - tw - 14 : x + 14)}px`; b.style.top = `${PAD.t + 4}px`;
  }
}
/** Legend with a swatch per series. */
export function legend(el: HTMLElement, items: { name: string; color: string; kind?: "line" | "ring" | "diamond" | "block" }[]) { el.replaceChildren(...items.map(i => { const li = document.createElement("li"), s = document.createElement("i"); s.className = `sw ${i.kind ?? "line"}`; s.style.setProperty("--c", `var(${i.color})`); li.append(s, i.name); return li; })); }
