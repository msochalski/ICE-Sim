// Live spectrum of what comes out of the speakers, with the engine orders marked. One series, so no legend.
const F0 = 20, F1 = 12000, TOP = -10, BOTTOM = -100, PAD = { l: 54, r: 8, t: 22, b: 24 };
export class Spectrum {
  private c: HTMLCanvasElement; private g: CanvasRenderingContext2D; private data = new Float32Array(0); private mouse = -1; private read: HTMLElement; private visible = true; private drawn = 0; private night = matchMedia("(prefers-color-scheme: dark)");
  constructor(c: HTMLCanvasElement, read: HTMLElement) {
    this.c = c; this.read = read; this.g = c.getContext("2d")!; new IntersectionObserver(q => { this.visible = q[q.length - 1].isIntersecting; }, { rootMargin: "80px" }).observe(c);
    c.addEventListener("pointermove", e => { this.mouse = e.offsetX; }); c.addEventListener("pointerleave", () => { this.mouse = -1; this.read.textContent = "\u00a0"; });
  }
  /** Thirty times a second, and only while it can be seen. */
  draw(an: AnalyserNode | null, rpm: number, cyl: number, now: number) {
    if (!this.visible || now - this.drawn < 30) return; this.drawn = now;
    const { c, g } = this, dpr = Math.min(2, devicePixelRatio), W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const dark = this.night.matches && document.documentElement.dataset.theme !== "light" || document.documentElement.dataset.theme === "dark";
    const ink = dark ? "#b3a6a2" : "#5d5350", line = dark ? "#3a3230" : "#e3dddb", main = dark ? "#f2ecea" : "#191413", red = dark ? "#ff6a55" : "#b8231a";
    const w = W - PAD.l - PAD.r, h = H - PAD.t - PAD.b, X = (f: number) => PAD.l + w * Math.log(f / F0) / Math.log(F1 / F0), Y = (d: number) => PAD.t + h * Math.min(1, Math.max(0, (TOP - d) / (TOP - BOTTOM)));
    g.font = "13px system-ui, sans-serif"; g.lineWidth = 1; g.fillStyle = ink; g.strokeStyle = line; g.textAlign = "center";
    for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000]) { g.beginPath(); g.moveTo(X(f), PAD.t); g.lineTo(X(f), PAD.t + h); g.stroke(); if (W > 520 || ![50, 200, 2000, 10000].includes(f)) g.fillText(f < 1000 ? `${f}${f === 20 ? " Hz" : ""}` : `${f / 1000}k`, Math.max(X(f), PAD.l + 8), H - 6); }
    g.textAlign = "right"; for (const d of [-20, -50, -80]) { g.beginPath(); g.moveTo(PAD.l, Y(d)); g.lineTo(W - PAD.r, Y(d)); g.stroke(); g.fillText(`${d} dB`.replace("-", "\u2212"), PAD.l - 5, Y(d) + 4); }
    if (rpm > 200) { // half orders, with the main firing orders labelled
      g.strokeStyle = red; g.fillStyle = red; g.textAlign = "center"; let lastX = -99; const main = cyl / 2;
      for (let o = 0.5; o <= main * 4; o += 0.5) { const f = o * rpm / 60; if (f < F0 || f > F1) continue; const x = X(f), m = o % main === 0; g.lineWidth = m ? 2 : 1; g.beginPath(); g.moveTo(x, PAD.t); g.lineTo(x, PAD.t + (m ? 12 : 6)); g.stroke(); if (m && x - lastX > 24) { g.fillText(String(o), x, PAD.t - 6); lastX = x; } }
    }
    if (!an) return;
    if (this.data.length !== an.frequencyBinCount) this.data = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(this.data);
    const df = an.context.sampleRate / an.fftSize, value = (x: number) => { const a = F0 * Math.pow(F1 / F0, (x - PAD.l) / w), b = F0 * Math.pow(F1 / F0, (x + 1 - PAD.l) / w); let m = -200; const i0 = a / df, i1 = b / df;
      if (i1 - i0 < 1) { const i = Math.floor(i0), t = i0 - i; m = this.data[i] * (1 - t) + this.data[i + 1] * t; } else for (let i = Math.ceil(i0); i <= i1; i++) m = Math.max(m, this.data[i]); return Number.isFinite(m) ? m : -200; };
    g.beginPath(); for (let x = PAD.l; x <= PAD.l + w; x++) { const y = Y(value(x)); if (x === PAD.l) g.moveTo(x, y); else g.lineTo(x, y); }
    g.strokeStyle = main; g.lineWidth = 2; g.lineJoin = "round"; g.stroke(); g.lineTo(PAD.l + w, PAD.t + h); g.lineTo(PAD.l, PAD.t + h); g.globalAlpha = 0.08; g.fillStyle = main; g.fill(); g.globalAlpha = 1;
    if (this.mouse >= PAD.l && this.mouse <= PAD.l + w) { const f = F0 * Math.pow(F1 / F0, (this.mouse - PAD.l) / w), d = value(this.mouse); g.strokeStyle = ink; g.lineWidth = 1; g.beginPath(); g.moveTo(this.mouse, PAD.t); g.lineTo(this.mouse, PAD.t + h); g.stroke();
      g.fillStyle = red; g.beginPath(); g.arc(this.mouse, Y(d), 4, 0, 7); g.fill(); this.read.textContent = `${f < 1000 ? f.toFixed(0) + " Hz" : (f / 1000).toFixed(2) + " kHz"}, ${Math.max(-120, d).toFixed(0).replace("-", "\u2212")} dB${rpm > 200 ? `, engine order ${(f * 60 / rpm).toFixed(1)}` : ""}`; }
  }
}
