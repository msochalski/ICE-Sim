// Prints real-time speed and the level of every layer (dBA at 1 m) at idle, mid load and full load.
import { renderLayers, steady, rms, db, aWeight } from "./lib.ts";
import { PRESETS } from "../presets/index.ts";
import { orders } from "./spectrum.ts";
const only = process.argv[2];
for (const p of PRESETS.filter(q => !only || q.id === only)) for (const [rpm, ped] of [[p.limits.idle, 0], [3000, 0.12], [3000, 1], [p.limits.redline, 1]]) {
  const c = await steady(p.id, rpm, ped, { variation: true, warm: 1 }), t0 = performance.now(), x = renderLayers(c, 1.5), rt = 1500 / (performance.now() - t0);
  const hf = (y: Float32Array) => { let a = 0, lp = 0, tot = 0; for (const v of y) { lp += (v - lp) * 0.123; a += (v - lp) ** 2; tot += v * v; } return 100 * a / tot; }; // share above ~1 kHz
  console.log(p.id.padEnd(15), String(rpm).padStart(5), ped.toFixed(2), `rt ${rt.toFixed(1)}x |`, x.slice(0, 5).map((y, i) => `${["exA", "exB", "int", "mec", "cmb"][i]} ${(db(rms(aWeight(y))) + 94).toFixed(0).padStart(4)}`).join("  "),
    `| >1k ${hf(x[0]).toFixed(1)}% | ${orders(x[0], rpm, 48000).slice(0, 5).map(o => o.order).join(" ")} | T ${c.get("torque").toFixed(0)}`);
}
