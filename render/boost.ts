// Turbochargers and superchargers: housings, wheels and rotors at their real size, the wastegate flap, the charge cooler and its pipes.
import * as T from "three";
import type { Stage } from "../presets/schema.ts";
const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z), metal = (color: number, roughness = 0.4, metalness = 0.8) => new T.MeshStandardMaterial({ color, roughness, metalness });
const IRON = () => metal(0x8b5a3c, 0.55, 0.7), ALU = () => metal(0xc9cdd0, 0.35), STEEL = () => metal(0x6d6f72, 0.4, 0.9);
/** Something that turns. ratio: turns with the crank, otherwise the caller gives the angle of the shaft. */
export interface Turning { group: T.Group; axis: "x" | "z"; stage: number; ratio: number; dir: number }

/** One turbo with its shaft across the engine: compressor on the outside (side = 1 or -1), turbine towards the engine. Half of both housings is left open. */
export function turbo(at: T.Vector3, s: Stage, stage: number, side: number): { fixed: T.Group; turning: Turning; flap: T.Group; outlet: T.Vector3; top: number; /** the turbine housing, which can glow */ hot: T.MeshStandardMaterial } {
  const rc = s.wheelRadius!, rt = s.turbineRadius ?? rc * 0.9, gap = (rc + rt) * 1.05 * side, fixed = new T.Group(), spin = new T.Group(), alu = ALU(), iron = IRON(), steel = STEEL();
  const scroll = (m: T.Material, x: number, r: number) => { const g = new T.Mesh(new T.TorusGeometry(r * 1.42, r * 0.42, 14, 44, 5.3).rotateY(Math.PI / 2), m); g.position.x = x; const back = new T.Mesh(new T.CylinderGeometry(r * 1.3, r * 1.3, r * 0.12, 32).rotateZ(Math.PI / 2), m); back.position.x = x + Math.sign(-x) * r * 0.5; fixed.add(g, back); };
  scroll(iron, -gap / 2, rt); scroll(alu, gap / 2, rc); fixed.add(new T.Mesh(new T.CylinderGeometry(rt * 0.55, rt * 0.55, Math.abs(gap) * 0.62, 24).rotateZ(Math.PI / 2), STEEL()));
  const wheel = (m: T.Material, x: number, dir: number, r: number, n: number) => { const w = new T.Group(); w.add(new T.Mesh(new T.CylinderGeometry(r * 0.16, r * 0.42, r * 0.8, 20).rotateZ(-dir * Math.PI / 2), m)); // one blade is marked, so the eye can follow the turning
    for (let i = 0; i < n; i++) { const b = new T.Mesh(new T.BoxGeometry(r * 0.66, r * 0.68, r * 0.05), i ? m : metal(0xd8a03c, 0.35)); b.position.y = r * 0.62; b.rotation.y = dir * 0.5; const h = new T.Group(); h.add(b); h.rotation.x = i * 2 * Math.PI / n; w.add(h); } w.position.x = x; spin.add(w); };
  wheel(steel, -gap / 2, -side, rt, 9); wheel(alu, gap / 2, side, rc, 10); spin.add(new T.Mesh(new T.CylinderGeometry(rt * 0.14, rt * 0.14, Math.abs(gap) * 1.2, 12).rotateZ(Math.PI / 2), steel));
  const flap = new T.Group(), arm = new T.Mesh(new T.BoxGeometry(rt * 0.16, rt * 0.95, rt * 0.16), metal(0xd8a03c, 0.35)); arm.position.y = -rt * 0.45; const disc = new T.Mesh(new T.CylinderGeometry(rt * 0.42, rt * 0.42, rt * 0.14, 24).rotateX(Math.PI / 2), arm.material); disc.position.set(0, -rt * 0.95, 0); flap.add(arm, disc); flap.position.set(-gap / 2 - rt * 0.1 * side, -rt * 1.25, -rt * 1.5);
  const seat = new T.Mesh(new T.CylinderGeometry(rt * 0.36, rt * 0.36, rt * 0.7, 24, 1, true).rotateX(Math.PI / 2), iron); seat.position.set(flap.position.x, flap.position.y - rt * 0.95, flap.position.z + rt * 0.42); (iron as T.MeshStandardMaterial).side = T.DoubleSide; fixed.add(flap, seat);
  fixed.position.copy(at); spin.position.copy(at); return { fixed, turning: { group: spin, axis: "x", stage, ratio: 0, dir: 1 }, flap, outlet: at.clone().add(V(gap / 2, 0, rc * 1.45)), top: rc * 1.9, hot: iron as T.MeshStandardMaterial };
}
/** Rotor with n lobes, twisted along its length. Two of them with a centre distance of 1.5 R always touch in the plane between the shafts. */
function rotor(R: number, L: number, n: number, twist: number, phase: number) {
  const seg = n * 16, rows = 24, pos: number[] = [], idx: number[] = []; const r = (a: number) => R * (0.75 + 0.25 * Math.cos(n * a)) * 0.99;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) { const a = i / seg * 2 * Math.PI, t = a + twist * (j / rows - 0.5) + phase; pos.push(r(a) * Math.cos(t), r(a) * Math.sin(t), (j / rows - 0.5) * L); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  for (const j of [0, rows]) { const c = pos.length / 3; pos.push(0, 0, (j / rows - 0.5) * L); for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i; if (j) idx.push(c, a, a + 1); else idx.push(c, a + 1, a); } }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const f = g.toNonIndexed(); g.dispose(); f.computeVertexNormals(); return f;
}
/** Roots blower or screw compressor along the crank axis. Its lid is left off so the rotors can be seen. */
export function blower(at: T.Vector3, s: Stage, stage: number): { fixed: T.Group; turning: Turning[]; R: number; L: number } {
  const n = s.lobes ?? 3, R = Math.cbrt(s.displacement! / (Math.PI * 3.4)), L = 3.4 * R, a = 0.75 * R, twist = s.type === "screw" ? Math.PI * 1.3 : Math.PI * 0.6, fixed = new T.Group(), alu = ALU(); (alu as T.MeshStandardMaterial).side = T.DoubleSide;
  const turning = [-1, 1].map(q => { const g = new T.Group(); g.add(new T.Mesh(rotor(R, L, n, q * twist, q < 0 ? 0 : Math.PI + Math.PI / n), metal(q < 0 ? 0xb9c4cc : 0xd8b06a, 0.3)), new T.Mesh(new T.CylinderGeometry(R * 0.2, R * 0.2, L * 1.12, 16).rotateX(Math.PI / 2), STEEL())); g.position.copy(at).add(V(q * a, 0, 0)); return { group: g, axis: "z" as const, stage, ratio: s.ratio ?? 1, dir: q }; });
  const lower = (q: number) => { const pts: T.Vector2[] = []; for (let i = 0; i <= 20; i++) { const t = Math.PI + (q < 0 ? i / 20 * Math.PI * 0.73 : Math.PI * 0.27 + i / 20 * Math.PI * 0.73); pts.push(new T.Vector2(q * a + R * 1.05 * Math.cos(t), R * 1.05 * Math.sin(t))); } return pts; };
  const line = [...lower(-1), ...lower(1)], sh = new T.Shape(line); for (const p of [...line].reverse()) sh.lineTo(p.x * 1.06, p.y * 1.1 - R * 0.04); sh.closePath(); fixed.add(new T.Mesh(new T.ExtrudeGeometry(sh, { depth: L * 1.04, bevelEnabled: false }).translate(0, 0, -L * 0.52), alu));
  const end = new T.Shape(); end.absarc(-a, 0, R * 1.1, Math.PI / 2, 3 * Math.PI / 2, false); end.absarc(a, 0, R * 1.1, -Math.PI / 2, Math.PI / 2, false); end.closePath(); fixed.add(new T.Mesh(new T.ExtrudeGeometry(end, { depth: R * 0.12, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -L * 0.52 - R * 0.12), alu));
  const gears = new T.Mesh(new T.ExtrudeGeometry(end, { depth: R * 0.4, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, L * 0.52), metal(0x9fa4a7, 0.5, 0.6)); fixed.add(gears); fixed.position.copy(at); return { fixed, turning, R, L };
}
/** Impeller driven by the crank, its shaft along the engine. */
export function impeller(at: T.Vector3, s: Stage, stage: number): { fixed: T.Group; turning: Turning; R: number } {
  const r = s.wheelRadius!, fixed = new T.Group(), spin = new T.Group(), alu = ALU(); fixed.add(new T.Mesh(new T.TorusGeometry(r * 1.42, r * 0.42, 14, 44, 5.3), alu)); const back = new T.Mesh(new T.CylinderGeometry(r * 1.3, r * 1.3, r * 0.14, 32).rotateX(Math.PI / 2), alu); back.position.z = -r * 0.5; fixed.add(back);
  const m = metal(0xb9c4cc, 0.3), hub = new T.Mesh(new T.CylinderGeometry(r * 0.16, r * 0.45, r * 0.8, 20).rotateX(Math.PI / 2), m); spin.add(hub); for (let i = 0; i < 10; i++) { const b = new T.Mesh(new T.BoxGeometry(r * 0.68, r * 0.05, r * 0.66), i ? m : metal(0xd8a03c, 0.35)); b.position.x = r * 0.62; b.rotation.x = 0.5; const h = new T.Group(); h.add(b); h.rotation.z = i * Math.PI / 5; spin.add(h); }
  fixed.position.copy(at); spin.position.copy(at); return { fixed, turning: { group: spin, axis: "z", stage, ratio: s.ratio ?? 1, dir: -1 }, R: r * 1.84 };
}
/** Charge cooler: a block of fins with a tank at both ends, standing across the front. Returns where the pipes join. */
export function cooler(at: T.Vector3, w: number, h: number): { fixed: T.Group; left: T.Vector3; right: T.Vector3 } {
  const g = new T.Group(), d = 0.045, fin = metal(0xaab0b4, 0.6, 0.6); g.add(new T.Mesh(new T.BoxGeometry(w, h, d * 0.5), metal(0x70767a, 0.7, 0.5))); const n = Math.round(h / 0.012); for (let i = 0; i <= n; i++) { const b = new T.Mesh(new T.BoxGeometry(w, 0.003, d), fin); b.position.y = (i / n - 0.5) * h; g.add(b); }
  for (const q of [-1, 1]) { const t = new T.Mesh(new T.CapsuleGeometry(d * 0.62, h - d * 0.6, 6, 16), ALU()); t.position.x = q * (w / 2 + d * 0.3); g.add(t); } g.position.copy(at); return { fixed: g, left: at.clone().add(V(-w / 2 - d * 0.3, 0, -d * 0.5)), right: at.clone().add(V(w / 2 + d * 0.3, 0, -d * 0.5)) };
}
