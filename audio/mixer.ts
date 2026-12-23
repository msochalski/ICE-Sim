// Places the sound layers in space and brings them to a safe listening level. Plain code without browser
// calls, so the AudioWorklet, the offline renderer and the tests all run exactly the same mixer. Spec 7.6, 7.7.
import type { Vec3 } from "../presets/schema.ts";

export type Listener = "behind" | "front" | "side" | "bay" | "cabin" | "roadside";
export type Surroundings = "open" | "street" | "garage";
export interface MixSettings {
  volume: number; exhaust: number; intake: number; mechanical: number; turbo: number; // 0..1.5, 1 = as computed
  listener: Listener; surroundings: Surroundings; smallSpeakers: boolean; bass: number; // factor on everything below BASS_HZ
  exhaustPos: Vec3[]; intakePos: Vec3; blockPos: Vec3;
}
export const DEFAULT_MIX: MixSettings = {
  volume: 0.5, exhaust: 1, intake: 1, mechanical: 1, turbo: 1, listener: "behind", surroundings: "street", smallSpeakers: false, bass: 1,
  exhaustPos: [[0.45, -2.2, 0.3]], intakePos: [0.35, 1.75, 0.7], blockPos: [0, 1.35, 0.6],
};
const SOUND_SPEED = 343;       // m/s
const EAR = 0.09;              // m from the middle of the head
const GROUND = 0.85;           // reflection factor of asphalt at grazing angles
const DC_HZ = 18, DC_HZ_SMALL = 95; // high-pass corner, full range and small speakers
const BASS_HZ = 120;
const FADE_S = 0.02;           // s, fade when the scene changes and on start and stop
const REF_PA = 0.6;            // Pa, level the automatic gain steers towards (about 90 dB)
const AGC_SHARE = 0.5;         // corrects half of the level difference in dB, so loud still feels loud
const AGC_MAX = 3;             // most it may amplify, so silence stays silent
const AGC_S = 1.8;             // s, slow enough not to pump
const OUT_GAIN = 0.42;         // digital level of REF_PA at volume 1 before the limiter
const CEILING = 0.89;          // -1 dBFS
const LOOKAHEAD = 144;         // samples, 3 ms at 48 kHz

/** Position, direction the head faces (unit vector on the ground), and what the car body does to each source on its way: [gain, low-pass Hz]. */
type Place = { pos: Vec3; face: [number, number]; exhaust: [number, number]; intake: [number, number]; block: [number, number] };
const PLACES: Record<Listener, Place> = {
  behind: { pos: [0.7, -4.6, 1.5], face: [0, 1], exhaust: [1, 16000], intake: [0.35, 1100], block: [0.4, 1800] },
  front: { pos: [-0.8, 4.4, 1.5], face: [0, -1], exhaust: [0.5, 1400], intake: [1, 12000], block: [0.9, 7000] },
  side: { pos: [4.2, -0.6, 1.5], face: [-1, 0], exhaust: [0.85, 7000], intake: [0.7, 4000], block: [0.7, 4500] },
  bay: { pos: [0.3, 2.5, 1.35], face: [0, -1], exhaust: [0.45, 1200], intake: [0.8, 16000], block: [1, 16000] },
  roadside: { pos: [5, 0, 1.6], face: [-1, 0], exhaust: [0.85, 7000], intake: [0.7, 4000], block: [0.7, 4500] }, // the car drives along the y axis. What its body does to the sound follows the angle, see Pass
  cabin: { pos: [-0.35, 0.05, 1.05], face: [0, 1], exhaust: [0.28, 650], intake: [0.32, 700], block: [0.3, 1300] },
};
const CABIN_MODES = [[47, 3, 0.9], [78, 4, 0.7], [123, 4, 0.55], [171, 5, 0.4]]; // Hz, Q, gain: body resonances
const ROOMS: Record<Surroundings, { wet: number; seconds: number; damp: number; size: number; early: [number, number][] }> = { // early: ms, gain
  open: { wet: 0.05, seconds: 0.35, damp: 0.5, size: 1, early: [[31, 0.05]] },
  street: { wet: 0.16, seconds: 0.9, damp: 0.42, size: 1.35, early: [[23, 0.16], [41, 0.12], [67, 0.08]] },
  garage: { wet: 0.38, seconds: 1.7, damp: 0.25, size: 1, early: [[9, 0.32], [14, 0.27], [21, 0.22], [33, 0.17]] },
};

class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0; private z1 = 0; private z2 = 0;
  highpass(f: number, q: number, fs: number) { this.set(f, q, fs, 1); return this; }
  lowpass(f: number, q: number, fs: number) { this.set(f, q, fs, 0); return this; }
  bandpass(f: number, q: number, fs: number) { this.set(f, q, fs, 2); return this; }
  private set(f: number, q: number, fs: number, kind: number) {
    const w = 2 * Math.PI * Math.min(f, fs * 0.45) / fs, c = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 / (1 + a);
    this.a1 = -2 * c * n; this.a2 = (1 - a) * n;
    if (kind === 1) { this.b0 = this.b2 = (1 + c) / 2 * n; this.b1 = -(1 + c) * n; }
    else if (kind === 0) { this.b0 = this.b2 = (1 - c) / 2 * n; this.b1 = (1 - c) * n; }
    else { this.b0 = a * n; this.b1 = 0; this.b2 = -a * n; }
  }
  run(x: number) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}

const DL = 32768; // delay line length, 0.68 s or 234 m at 48 kHz
/** The car on the road past a listener at the roadside. Knows where the car was at every moment of the last 0.68 s, because distant sound left it earlier. */
export const TRACK = { far: 150 /* m, here the car vanishes and comes again from the other side */, start: -25 /* m, where a standing car waits */, dip: 0.25 /* s */ };
const TURN = 16; // samples between two looks at the angle
class Pass {
  y = TRACK.start; gain = 1; /** 1 at 5 m, 2 at 10 m and so on, for the automatic volume */ away = 1; private past = new Float64Array(DL); private fresh = true; private v = 0; private closing = false; private readonly fs: number;
  constructor(fs: number) { this.fs = fs; }
  /** One sample further. v in m/s. */
  step(v: number, w: number) {
    if (this.fresh) { this.fresh = false; this.v = v; if (v > 1) this.y = -TRACK.far; this.rewrite(w, v); } this.v = v;
    this.y += v / this.fs; const st = 1 / (TRACK.dip * this.fs); if (this.y > TRACK.far - v * TRACK.dip) this.closing = true;
    if (this.closing) { this.gain -= st; if (this.gain <= 0) { this.gain = 0; this.closing = false; this.y = -TRACK.far; this.rewrite(w, v); } } else if (this.gain < 1) this.gain = Math.min(1, this.gain + st);
    this.past[w] = this.y; this.away = Math.hypot(5, this.y) / 5;
  }
  private rewrite(w: number, v: number) { for (let k = 0; k < DL; k++) this.past[(w - k) & (DL - 1)] = this.y - v * k / this.fs; }
  /** Position of the car d samples ago. */
  ago(d: number, w: number) { const p = w - d + DL, i = Math.floor(p), f = p - i, a = this.past[i & (DL - 1)]; return f > 0 ? a + (this.past[(i + 1) & (DL - 1)] - a) * f : a; }
}
class Source {
  private from: Vec3 = [0, 0, 0]; private side = 0; private paths: [[number, number], [number, number], [number, number]] | null = null; private p: Place | null = null; private n = 0;
  /** Every sample: how long ago did the sound that arrives now leave the moving source? The answer of the sample before is so close that one more step finds it exactly. */
  move(q: Pass, w: number, fs: number) {
    const p = this.p!, s0 = this.from, turn = this.n++ % TURN === 0;
    for (let k = 0; k < 4; k++) {
      const s = k > 1 ? EAR : -EAR, dx = s0[0] - p.pos[0], dy = s0[1] + q.ago(this.d[k], w) - p.pos[1] - s /* the listener looks across the road, the right ear is further along it */, dz = (k & 1 ? -s0[2] : s0[2]) - p.pos[2], r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      this.d[k] = Math.min(DL - 4, r / SOUND_SPEED * fs + 2); this.g[k] = 0.5 * (k & 1 ? GROUND : 1) / r;
      if (turn && !(k & 1)) { this.far[k >> 1] = 1 - 0.55 * Math.max(0, -(dy / r) * (k ? 1 : -1)); if (!k) this.turn(-dy / r, fs); }
    }
  }
  /** u = 1 with the listener right in front of the car, -1 right behind it. */
  private turn(u: number, fs: number) { const [front, side, back] = this.paths!, a = u > 0 ? front : back, x = Math.abs(u); this.gain = side[0] + (a[0] - side[0]) * x; this.lpK = 1 - Math.exp(-2 * Math.PI * side[1] * (a[1] / side[1]) ** x / fs); }
  /** Prepares for move(). kind picks what the car body does in the three directions. */
  pass(src: Vec3, kind: "exhaust" | "intake" | "block", q: Pass, w: number, fs: number) { this.from = src; this.p = PLACES.roadside; this.paths = [PLACES.front[kind], PLACES.side[kind], PLACES.behind[kind]]; this.d.fill(0); this.n = 0; for (let i = 0; i < 12; i++) this.move(q, w, fs); this.n = 0; }
  private buf = new Float32Array(DL); private lp = 0; private lpK = 1; private gain = 1;
  private d = new Float64Array(4); private g = new Float64Array(4); private far = new Float64Array(2); private shadow = new Float64Array(2);
  place(src: Vec3, p: Place, path: [number, number], fs: number) {
    this.gain = path[0]; this.lpK = 1 - Math.exp(-2 * Math.PI * path[1] / fs);
    const rx = p.face[1], ry = -p.face[0]; // unit vector to the right of the listener
    for (let ear = 0; ear < 2; ear++) {
      const s = ear ? EAR : -EAR, ex = p.pos[0] + rx * s, ey = p.pos[1] + ry * s;
      for (let refl = 0; refl < 2; refl++) {
        const dx = src[0] - ex, dy = src[1] - ey, dz = (refl ? -src[2] : src[2]) - p.pos[2], r = Math.max(0.5, Math.hypot(dx, dy, dz));
        // The core already counts the pressure doubling of hard ground, so direct and reflected sound get half each
        this.d[ear * 2 + refl] = r / SOUND_SPEED * fs + 2; this.g[ear * 2 + refl] = 0.5 * (refl ? GROUND : 1) / r;
        if (!refl) { const side = (dx * rx + dy * ry) / r * (ear ? 1 : -1); this.far[ear] = 1 - 0.55 * Math.max(0, -side); } // head shadow on the far ear
      }
    }
  }
  /** Adds one input sample and returns the sound at one ear. Call push once, then ear(0) and ear(1). */
  push(x: number, w: number) { this.lp += (x * this.gain - this.lp) * this.lpK; this.buf[w] = this.lp; }
  /** The same for a moving source. Four points instead of two, so that the high notes do not flutter while the delay changes. */
  earMoving(e: number, w: number) {
    let y = 0; const b = this.buf, M = DL - 1;
    for (let k = e * 2; k < e * 2 + 2; k++) { const p = w - this.d[k] + DL, i = Math.floor(p), f = p - i, a0 = b[(i - 1) & M], a1 = b[i & M], a2 = b[(i + 1) & M], a3 = b[(i + 2) & M]; y += this.g[k] * (a1 + 0.5 * f * (a2 - a0 + f * (2 * a0 - 5 * a1 + 4 * a2 - a3 + f * (3 * (a1 - a2) + a3 - a0)))); }
    const a = this.far[e]; this.shadow[e] += (y - this.shadow[e]) * (0.12 + 0.88 * a * a); return this.shadow[e] * (0.75 + 0.25 * a);
  }
  ear(e: number, w: number) {
    let y = 0;
    for (let k = e * 2; k < e * 2 + 2; k++) { const p = w - this.d[k] + DL * 2, i = Math.floor(p), f = p - i; y += this.g[k] * (this.buf[i & (DL - 1)] * (1 - f) + this.buf[(i + 1) & (DL - 1)] * f); }
    const a = this.far[e]; this.shadow[e] += (y - this.shadow[e]) * (0.12 + 0.88 * a * a); return this.shadow[e] * (0.75 + 0.25 * a);
  }
}

/** Early reflections plus an eight line feedback network for the decaying tail. Generated, no recordings. */
class Room {
  private static LEN = [1117, 1361, 1613, 1889, 2153, 2437, 2719, 3067];
  private lines: Float32Array[]; private pos = new Int32Array(8); private lp = new Float64Array(8); private g = new Float64Array(8);
  private pre = new Float32Array(DL); private early: [number, number][] = []; private damp = 0.4; private t = new Float64Array(8); wet = 0; private open = 0; private step: number;
  l = 0; r = 0;
  constructor(kind: Surroundings, fs: number) {
    this.step = 1 / (FADE_S * fs); const c = ROOMS[kind]; this.wet = c.wet; this.damp = 1 - c.damp;
    this.lines = Room.LEN.map(n => new Float32Array(Math.round(n * c.size * fs / 48000)));
    this.lines.forEach((b, i) => { this.g[i] = Math.pow(10, -3 * b.length / fs / c.seconds) / Math.sqrt(8); });
    this.early = c.early.map(([ms, g]) => [Math.min(DL - 1, Math.round(ms * fs / 1000)), g]);
  }
  run(x: number, w: number) {
    if (this.open < 1) { this.open = Math.min(1, this.open + this.step); x *= this.open * this.open * (3 - 2 * this.open); } // a new room starts empty: without this its first echoes would begin with a click
    this.pre[w] = x; let e0 = 0, e1 = 0; this.early.forEach(([d, g], i) => { const v = this.pre[(w - d) & (DL - 1)] * g; if (i & 1) { e0 += 0.4 * v; e1 += v; } else { e0 += v; e1 += 0.4 * v; } });
    const t = this.t; for (let i = 0; i < 8; i++) { const v = this.lines[i][this.pos[i]]; this.lp[i] += (v - this.lp[i]) * this.damp; t[i] = this.lp[i] * this.g[i]; }
    for (let s = 1; s < 8; s <<= 1) for (let i = 0; i < 8; i += s << 1) for (let j = i; j < i + s; j++) { const a = t[j], b = t[j + s]; t[j] = a + b; t[j + s] = a - b; } // Hadamard
    for (let i = 0; i < 8; i++) { const b = this.lines[i]; b[this.pos[i]] = t[i] + x * 0.35; this.pos[i] = this.pos[i] + 1 >= b.length ? 0 : this.pos[i] + 1; }
    this.l = e0 + this.wet * (this.lp[0] + this.lp[2] - this.lp[4] + this.lp[6]); this.r = e1 + this.wet * (this.lp[1] - this.lp[3] + this.lp[5] + this.lp[7]);
  }
}

export class Mixer {
  private s: MixSettings = DEFAULT_MIX; private next: MixSettings | null = null; private fade = 0; private w = 0;
  private src = [new Source(), new Source(), new Source(), new Source()]; private room: Room;
  private dc: Biquad[] = []; private cab: Biquad[] = []; private hpL = new Biquad(); private hpR = new Biquad(); private inCabin = false; private road: Pass | null = null;
  private g = new Float64Array(6).fill(0); private lowL = 0; private lowR = 0; private side = 0; private sideLp = 0; private level: number; private agc = 1;
  private dl = new Float32Array(LOOKAHEAD); private dr = new Float32Array(LOOKAHEAD); private peak = new Float32Array(LOOKAHEAD); private lw = 0; private lim = 1;
  private hold = 1; private holdN = 0; private bassL = 0; private bassR = 0; private readonly fs: number;
  /** Largest limiter reduction since it was last read, for the level display. */
  reduction = 1; loudness = 0;
  constructor(fs = 48000) { this.fs = fs; this.level = REF_PA * 0.05; this.room = new Room("street", fs); this.apply(DEFAULT_MIX); }
  /** Changes of place or room fade out and in, plain level changes glide. */
  set(s: MixSettings) {
    const o = this.next ?? this.s, same = o.listener === s.listener && o.surroundings === s.surroundings && o.smallSpeakers === s.smallSpeakers &&
      JSON.stringify([o.exhaustPos, o.intakePos, o.blockPos]) === JSON.stringify([s.exhaustPos, s.intakePos, s.blockPos]);
    if (same) { if (this.next) this.next = s; else this.s = s; } else this.next = s;
  }
  private apply(s: MixSettings) {
    const p = PLACES[s.listener], fs = this.fs, ex = s.exhaustPos;
    this.src[0].place(ex[0], p, p.exhaust, fs); this.src[1].place(ex[1] ?? ex[0], p, p.exhaust, fs);
    this.src[2].place(s.intakePos, p, p.intake, fs); this.src[3].place(s.blockPos, p, p.block, fs);
    this.road = null; if (s.listener === "roadside") { const q = this.road = new Pass(fs); q.step(this.speed, this.w); this.src[0].pass(ex[0], "exhaust", q, this.w, fs); this.src[1].pass(ex[1] ?? ex[0], "exhaust", q, this.w, fs); this.src[2].pass(s.intakePos, "intake", q, this.w, fs); this.src[3].pass(s.blockPos, "block", q, this.w, fs); }
    this.room = new Room(s.listener === "cabin" ? "open" : s.surroundings, fs);
    this.dc = [0, 1, 2, 3].map(() => new Biquad().highpass(DC_HZ, 0.707, fs));
    const hz = s.smallSpeakers ? DC_HZ_SMALL : 28; this.hpL.highpass(hz, 0.707, fs); this.hpR.highpass(hz, 0.707, fs);
    this.inCabin = s.listener === "cabin"; this.cab = CABIN_MODES.map(([f, q]) => new Biquad().bandpass(f, q, fs)); this.s = s;
  }
  private speed = 0; /** where the car is on the road, m past the listener */ get track() { return this.road?.y ?? 0; }
  /** layers: exhaust A, exhaust B, intake, mechanical, combustion, turbo in Pa at 1 m, then the speed of the car in m/s, which only the place at the roadside needs. */
  process(layers: Float32Array[], L: Float32Array, R: Float32Array, n = L.length) {
    const { src, g, fs } = this, step = 1 / (FADE_S * fs), gk = 1 / (0.03 * fs), ak = 1 / (AGC_S * fs), rel = 1 / (0.12 * fs), sk = 2 * Math.PI * 250 / fs, bk = 2 * Math.PI * BASS_HZ / fs;
    for (let i = 0; i < n; i++) {
      if (this.next) { this.fade -= step; if (this.fade <= 0) { this.fade = 0; this.apply(this.next); this.next = null; } } else if (this.fade < 1) this.fade = Math.min(1, this.fade + step);
      const s = this.s, w = this.w = (this.w + 1) & (DL - 1);
      g[0] += (s.exhaust - g[0]) * gk; g[1] += (s.intake - g[1]) * gk; g[2] += (s.mechanical - g[2]) * gk; g[3] += (s.turbo - g[3]) * gk; g[4] += (s.volume * s.volume - g[4]) * gk; g[5] += (s.bass - 1 - g[5]) * gk; // g[5] is the change of the bass
      const z = i & 1 ? 1e-15 : -1e-15; // inaudible, keeps the filters out of the slow denormal range during silence
      src[0].push(this.dc[0].run(layers[0][i] + z) * g[0] + z, w); src[1].push(this.dc[1].run(layers[1][i] + z) * g[0] + z, w);
      src[2].push(this.dc[2].run(layers[2][i] + z) * g[1] + z, w); src[3].push(this.dc[3].run((layers[3][i] + layers[4][i]) * g[2] + layers[5][i] * g[3] + z) + z, w);
      let l = 0, r = 0, away = 1; this.speed = layers[6] ? layers[6][i] : 0; const road = this.road;
      if (road) { road.step(this.speed, w); away = road.away; for (let k = 0; k < 4; k++) { src[k].move(road, w, fs); l += src[k].earMoving(0, w); r += src[k].earMoving(1, w); } l *= road.gain; r *= road.gain; }
      else for (let k = 0; k < 4; k++) { l += src[k].ear(0, w); r += src[k].ear(1, w); }
      if (this.inCabin) { const m = (l + r) * 0.5; let b = 0; for (let k = 0; k < this.cab.length; k++) b += this.cab[k].run(m) * CABIN_MODES[k][2]; l += b; r += b; }
      this.room.run((l + r) * 0.5, w); l += this.room.l; r += this.room.r;
      if (s.smallSpeakers) { // tiny speakers cannot move at 30 to 90 Hz. Rectified bass adds its harmonics, and the ear fills in the rest
        this.bassL += (l - this.bassL) * 0.014; this.bassR += (r - this.bassR) * 0.014; l += 1.2 * Math.abs(this.bassL); r += 1.2 * Math.abs(this.bassR); }
      this.lowL += (l - this.lowL) * bk; this.lowR += (r - this.lowR) * bk; l += this.lowL * g[5]; r += this.lowR * g[5];
      l = this.hpL.run(l); r = this.hpR.run(r);
      // automatic gain listens above 250 Hz, roughly like the ear does, so deep idle pulses do not turn everything down
      const m = (l + r) * 0.5; this.sideLp += (m - this.sideLp) * sk; const a = (m - this.sideLp) * away; /* a car that drives past is meant to get louder and quieter, so its distance does not count */ this.side += (a * a * 6 - this.side) * ak * 6;
      const lv = Math.sqrt(this.side) + 1e-4; this.level += (lv - this.level) * ak; this.loudness = lv;
      const want = Math.min(AGC_MAX, Math.pow(REF_PA / Math.max(this.level, 1e-4), AGC_SHARE)); this.agc += (want - this.agc) * ak * 4;
      const f = this.fade * this.fade * (3 - 2 * this.fade), out = this.agc * g[4] * OUT_GAIN / REF_PA;
      l *= out; r *= out;
      // limiter: looks 3 ms ahead, reaches the needed gain just before the peak arrives
      const pk = Math.max(Math.abs(l), Math.abs(r)); this.dl[this.lw] = l; this.dr[this.lw] = r; this.peak[this.lw] = pk; this.lw = (this.lw + 1) % LOOKAHEAD;
      const need = pk > CEILING ? CEILING / pk : 1; if (need < this.hold) { this.hold = need; this.holdN = LOOKAHEAD; } else if (this.holdN > 0) this.holdN--; else this.hold = Math.min(1, this.hold + (1 - this.hold) * rel + 1e-7);
      this.lim += (this.hold - this.lim) * (this.hold < this.lim ? 5 / LOOKAHEAD : rel * 2); if (this.lim < this.reduction) this.reduction = this.lim;
      const ol = this.dl[this.lw] * this.lim * f, or = this.dr[this.lw] * this.lim * f;
      L[i] = ol > 1 ? 1 : ol < -1 ? -1 : ol; R[i] = or > 1 ? 1 : or < -1 ? -1 : or;
    }
  }
}
