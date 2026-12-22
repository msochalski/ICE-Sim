// Rev counter with a white face. The needle shows the speed the physics reports, nothing is smoothed here.
const A0 = -225, SPAN = 270, NS = "http://www.w3.org/2000/svg";
const at = (deg: number, r: number) => { const a = deg * Math.PI / 180; return [200 + r * Math.cos(a), 200 + r * Math.sin(a)].map(v => v.toFixed(1)).join(" "); };
export class Dial {
  private svg: SVGSVGElement; private max = 9000; private needle!: SVGElement; private num!: SVGElement; private state!: SVGElement;
  constructor(svg: SVGSVGElement) { this.svg = svg; }
  private add(tag: string, attrs: Record<string, string | number>, text = "") { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, String(attrs[k])); e.textContent = text; this.svg.append(e); return e; }
  scale(redline: number, limiter: number) {
    this.svg.replaceChildren(); this.max = Math.ceil((limiter + 300) / 1000) * 1000; const ang = (rpm: number) => A0 + SPAN * rpm / this.max;
    this.add("circle", { cx: 200, cy: 200, r: 194, fill: "#1b1615" }); this.add("circle", { cx: 200, cy: 200, r: 183, fill: "var(--face)" });
    const a = ang(redline), b = ang(this.max); this.add("path", { d: `M${at(a, 171)}A171 171 0 ${b - a > 180 ? 1 : 0} 1 ${at(b, 171)}`, stroke: "#c4261c", "stroke-width": 13, fill: "none" });
    for (let r = 0; r <= this.max; r += 250) { const big = r % 1000 === 0; this.add("path", { d: `M${at(ang(r), 177)}L${at(ang(r), big ? 152 : r % 500 ? 168 : 162)}`, stroke: "#191413", "stroke-width": big ? 4 : 1.6 });
      if (big) { const [x, y] = at(ang(r), 128).split(" "); this.add("text", { x, y: +y + 11, "text-anchor": "middle", "font-size": 32, "font-weight": 700, fill: "#191413" }, String(r / 1000)); } }
    this.add("text", { x: 200, y: 142, "text-anchor": "middle", "font-size": 14, fill: "#5d5350" }, "x1000 rpm");
    this.num = this.add("text", { x: 200, y: 304, "text-anchor": "middle", "font-size": 44, "font-weight": 700, fill: "#191413", style: "font-variant-numeric:tabular-nums" }, "0");
    this.state = this.add("text", { x: 200, y: 330, "text-anchor": "middle", "font-size": 17, fill: "#5d5350" }, "Off");
    this.needle = this.add("path", { d: "M170 196.5L352 199L352 201L170 203.5Z", fill: "#c4261c" }); this.add("circle", { cx: 200, cy: 200, r: 17, fill: "#1b1615" });
  }
  set(rpm: number, shown: number, state: string) {
    this.needle.setAttribute("transform", `rotate(${(A0 + SPAN * Math.min(1.02, Math.max(-0.02, rpm / this.max))).toFixed(2)} 200 200)`);
    const t = String(shown); if (this.num.textContent !== t) this.num.textContent = t; if (this.state.textContent !== state) this.state.textContent = state;
  }
}
