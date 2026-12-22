// The 2JZ and the diesel come from the specification with a fixed boost curve and one fixed nozzle for turbine and wastegate (test table 11.1).
// This adds real turbos next to those numbers. The boost curve stays, so the reference bench does not change. node tools/fit-spec-turbos.ts
import { readFileSync, writeFileSync } from "node:fs"; import { airPerKW, impellerRadius, turbineArea, turboSet } from "../presets/boost.ts"; import type { EnginePreset } from "../presets/schema.ts";
import { torqueAt } from "../sim/match.ts"; import { newCore } from "./lib.ts";
const file = (id: string) => new URL(`../presets/${id}.json`, import.meta.url), read = (id: string) => JSON.parse(readFileSync(file(id), "utf8")) as EnginePreset, c = await newCore(), r = (x: number) => +x.toPrecision(4);
const show = (p: EnginePreset, rpms: number[]) => { for (const n of rpms) { const t = torqueAt(c, p, n); console.log(`  ${n} rpm ${t.toFixed(0)} Nm ${(t * n / 9549).toFixed(0)} kW  boost ${c.get("boost").toFixed(2)} of ${c.get("boostTarget").toFixed(2)}  gate ${c.get("gate").toFixed(2)}  shafts ${(c.get("shaft") / 1000).toFixed(0)} ${(c.get("shaft2") / 1000).toFixed(0)} krpm  eta ${c.get("compEff").toFixed(2)} pumping ${c.get("pmep").toFixed(2)}`); } console.log("  published", JSON.stringify(p.reference.torque), JSON.stringify(p.reference.power)); };
if (!process.argv[2] || process.argv[2] === "2jz") { // two equal turbos: one alone at low speed, the second joins at 3700 rpm
  const p = read("i6_turbo_2jz"), a = airPerKW(p.fuel.stoichAFR * p.fuel.lambdaFull), low = 380 * 2600 / 9549 * a, set = turboSet({ kW: 239, litres: 3, airPerKW: a, full: [4000, 427, 0.75], boostAtMax: 0.75, collectors: 1, turbos: 2 }), rc = r(impellerRadius(0.85 * 239 * a, 0.75)), area = r(turbineArea(low, 0.75, 1050) * 1.15);
  set.induction.stages!.forEach((s, i) => { s.wheelRadius = rc; s.turbineRadius = r(rc * 0.9); s.inertia = +(2.6e-5 * (rc / 0.028) ** 4.5).toPrecision(3); s.intercooler!.effectiveness = 0.5 /* one small cooler in front of the wheel */; if (i) s.onRpm = 3700; });
  p.induction = { type: "turbo", chargeTemp: p.induction.chargeTemp, boostCurve: p.induction.boostCurve, ...set.induction };
  const i = p.exhaust.findIndex(e => e.type === "turbine"), old = p.exhaust[i]; p.exhaust = p.exhaust.filter(e => e.type !== "turbine"); if (old.type !== "turbine") throw new Error("no turbine");
  p.exhaust.splice(i, 0, ...[0, 1].map(k => ({ id: `turbine${k}`, type: "turbine" as const, from: old.from, to: old.to, effectiveArea: 0.00105 / 2, tempRatio: 0.93, stage: `turbo${k}`, area, wastegateArea: r(area * 1.5) })));
  writeFileSync(file(p.id), JSON.stringify(p, null, 1) + "\n"); console.log(p.id, "area", area, "wheel", rc); show(p, [2000, 2500, 3000, 3500, 4000, 4800, 5600, 6500]);
}
if (!process.argv[2] || process.argv[2] === "diesel") { // one turbo with adjustable vanes instead of a wastegate
  const p = read("i4_diesel"), a = airPerKW(p.fuel.stoichAFR * p.fuel.lambdaFull, 215), set = turboSet({ kW: 110, litres: 2, airPerKW: a, full: [1750, 340, 1.2], boostAtMax: 1.2, collectors: 1, turbos: 1, gasTemp: 900, vgt: true }); delete set.induction.relief;  // no throttle plate, no need for one
  const lo = turbineArea(340 * 1500 / 9549 * a, 1.2, 880) * 0.85; Object.assign(p.exhaust.find(e => e.type === "turbine")!, { stage: "turbo0", area: r(lo * 4.2), minArea: r(lo), wastegateArea: undefined });
  p.induction = { type: "turbo", chargeTemp: p.induction.chargeTemp, boostCurve: p.induction.boostCurve, ...set.induction }; writeFileSync(file(p.id), JSON.stringify(p, null, 1) + "\n"); console.log(p.id, "area", lo * 4.2, lo, "wheel", set.induction.stages![0].wheelRadius); show(p, [1250, 1500, 1750, 2500, 3000, 3500, 4200]);
}
