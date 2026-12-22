// Where the parts of a Wankel engine are, in closed form (spec 5.3). No graphics, so tests can compare it with the physics.
// Seen from the front the shaft turns clockwise. Angles in degrees from straight up towards +x. The waist with the plugs is on the right, the ports are on the left.
import type { EnginePreset } from "../presets/schema.ts";
const RAD = Math.PI / 180, wrap = (a: number, m: number) => ((a % m) + m) % m;
export type P2 = [number, number];
const GAP = 0.0006; // m between rotor flank and housing at the waist
export class RotorKin {
  readonly e: number; readonly R: number; readonly w: number; readonly rho: number /* radius of the rotor flank */; readonly back: number /* its centre behind the rotor centre */; readonly fire: number[]; readonly pitch: number;
  constructor(p: EnginePreset) { const r = p.rotary!; this.e = r.eccentricity; this.R = r.radius; this.w = r.width; this.fire = p.cylinders.map(c => c.firingAngle); this.pitch = r.width + 0.045;
    const mid = this.R - 2 * this.e - GAP, h = mid - this.R / 2, half = this.R * Math.sin(60 * RAD); this.rho = (half * half + h * h) / (2 * h); this.back = this.rho - mid; }
  z(rotor: number) { return ((this.fire.length - 1) / 2 - rotor) * this.pitch; }
  /** Direction of the eccentric of a rotor at shaft angle theta. The rotor itself points to a third of it. */
  eccentric(rotor: number, theta: number) { return theta - this.fire[rotor] + 90; }
  /** Inner wall of the housing, also the path of every rotor tip. */
  wall(b: number, out: P2 = [0, 0]): P2 { out[0] = this.e * Math.sin(3 * b * RAD) + this.R * Math.sin(b * RAD); out[1] = this.e * Math.cos(3 * b * RAD) + this.R * Math.cos(b * RAD); return out; }
  /** Rotor outline at direction a from its own centre, tip at 0, 120 and 240. */
  flank(a: number) { const q = (wrap(a, 120) - 60) * RAD, s = this.back * Math.sin(q); return Math.sqrt(this.rho * this.rho - s * s) - this.back * Math.cos(q); }
  /** Chamber angle 0..720 of the space between tip k and tip k+1. ecc = direction of the eccentric. */
  local(ecc: number, k: number) { return wrap(2 * (ecc / 3 + 60 + 120 * k - 90), 720); }
  /** Which tip pair k encloses chamber c of the core (fires at fire + 360 c). */
  side(c: number) { return wrap(-c, 3); }
  /** The chamber angle seen by a point of the side wall, or null while the rotor covers it. */
  seen(x: number, y: number, ecc: number): number | null {
    const dx = x - this.e * Math.sin(ecc * RAD), dy = y - this.e * Math.cos(ecc * RAD), a = wrap(Math.atan2(dx, dy) / RAD - ecc / 3, 360); return Math.hypot(dx, dy) < this.flank(a) ? null : this.local(ecc, Math.floor(a / 120)); }
  /** Volume of a chamber between tips k and k+1 from the outlines themselves. */
  volume(ecc: number, k: number, n = 1500) { let A = 0; const o: P2[] = []; const f = ecc / 3 + 120 * k, ex = this.e * Math.sin(ecc * RAD), ey = this.e * Math.cos(ecc * RAD);
    for (let i = 0; i <= n; i++) o.push(this.wall(f + 120 * i / n)); for (let i = n; i >= 0; i--) { const a = 120 * i / n, r = this.flank(a), d = (f + a) * RAD; o.push([ex + r * Math.sin(d), ey + r * Math.cos(d)]); }
    for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; A += p[0] * q[1] - q[0] * p[1]; } return Math.abs(A) / 2 * this.w; }
  /** Largest port with this timing: every spot of the side wall that the rotor uncovers no sooner than `open` and covers again no later than `close` (chamber degrees). Returns small quads. */
  port(open: number, close: number): P2[][] {
    const nb = 90, nr = 26, from = close <= 361 ? 180 : 262, to = close <= 361 ? 278 : 372, pt = (i: number, j: number): P2 => { const b = from + (to - from) * i / nb, p = this.wall(b), s = 0.44 + 0.55 * j / nr; return [p[0] * s, p[1] * s]; }, ok: boolean[] = [];
    for (let i = 0; i <= nb; i++) for (let j = 0; j <= nr; j++) { const [x, y] = pt(i, j); let good = false, bad = false; for (let ecc = 0; ecc < 360 && !bad; ecc += 1.5) { const a = this.seen(x, y, ecc); if (a === null) continue; const l = close > 361 ? a : a; if (l < open - 0.5 || l > close + 0.5) bad = true; else good = true; } ok.push(good && !bad); }
    const out: P2[][] = []; for (let i = 0; i < nb; i++) for (let j = 0; j < nr; j++) if ([[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].every(([a, b]) => ok[a * (nr + 1) + b])) out.push([pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)]); return out; }
}
