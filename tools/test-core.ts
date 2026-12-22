// Runs every native physics test, several at a time (one per core), and prints a summary.
// use: node tools/test-core.ts [filter]     Cases tagged 64 run with double precision pipes.
import { execFile, execFileSync } from "node:child_process";
import { availableParallelism } from "node:os";
execFileSync("sh", ["core/build-native.sh"], { stdio: "inherit" });
const filter = process.argv[2] ?? "";
const list = execFileSync("build/coretest", ["list"], { encoding: "utf8" }).trim().split("\n");
const jobs = list.map(c => ({ bin: c.startsWith("fidelity") ? "build/coretest64" : "build/coretest", c })).filter(j => j.c.includes(filter));
// longest first keeps all cores busy until the end
const cost = (c: string) => (/halving/.test(c) ? 5 : /idle/.test(c) ? 4 : /table|fidelity/.test(c) ? 3 : 1) * (/v12|v10/.test(c) ? 3 : /v8/.test(c) ? 2 : 1);
const queue = [...jobs].sort((a, b) => cost(b.c) - cost(a.c));
const out = new Map<string, string>(); let failed = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: availableParallelism() }, async () => {
  for (let j = queue.shift(); j; j = queue.shift()) await new Promise<void>(res =>
    execFile(j!.bin, j!.c.split(" "), (err, so, se) => { if (err) failed++; out.set(j!.c, so + se); res(); }));
}));
for (const j of jobs) process.stdout.write(out.get(j.c) || `FAIL ${j.c}: no output\n`);
console.log(`\n${jobs.length - failed} of ${jobs.length} cases passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
