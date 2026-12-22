// Writes the recommended octane and the knock resistance (combustion.holdOut) into every petrol preset. Run it after anything that changes timing, boost or compression.
// node tools/fit-knock.ts [id ...]   Runs several engines at a time.
import { execFile } from "node:child_process"; import { availableParallelism } from "node:os"; import { readFileSync, writeFileSync } from "node:fs"; import { fileURLToPath } from "node:url";
import { PRESETS } from "../presets/index.ts"; import { recommended } from "../presets/fuels.ts"; import { matchKnock } from "../sim/match.ts"; import { newCore } from "./lib.ts";
if (process.argv[2] === "--one") {
  const url = new URL(`../presets/${process.argv[3]}.json`, import.meta.url), text = readFileSync(url, "utf8"), p = JSON.parse(text); p.fuel.octane = recommended(p.id); const r = matchKnock(await newCore(), p);
  const put = (s: string, key: string, before: string, v: number) => (s.includes(`"${key}"`) ? s.replace(new RegExp(`"${key}": *[0-9.]+`), `"${key}": ${v}`) : s.replace(`"${before}"`, `"${key}": ${v}, "${before}"`)); // only touches these numbers
  const later = r.preset.combustion.later, clean = text.replace(/"later": \[\[.*?\]\], */, "");
  writeFileSync(url, put(put(clean, "octane", "stoichAFR", p.fuel.octane), "holdOut", "variation", r.preset.combustion.holdOut!).replace('"variation"', `${later ? `"later": ${JSON.stringify(later)}, ` : ""}"variation"`));
  console.log(`${p.id.padEnd(15)} RON ${p.fuel.octane}  knock integral ${r.worst.toFixed(2)} at ${r.rpm.toFixed(0)} rpm  holdOut ${r.preset.combustion.holdOut}  later ${JSON.stringify(later ?? [])}`);
} else { const ids = process.argv.slice(2).length ? process.argv.slice(2) : PRESETS.filter(p => p.ignition === "si").map(p => p.id), queue = [...ids]; await Promise.all(Array.from({ length: availableParallelism() }, async () => { for (let id = queue.shift(); id; id = queue.shift()) await new Promise<void>(res => execFile(process.execPath, [fileURLToPath(import.meta.url), "--one", id!], (e, so, se) => { console.log((so + (e ? se : "")).trimEnd()); res(); })); })); }
