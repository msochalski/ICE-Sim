// Drives the built app in Chromium: start, rev, hold load, switch presets, stop, and reports sound gaps.
// TABLE=1 also measures the table of spec 11.1 through the page, about a minute more.
// NO3D=1 leaves the picture out, to judge the sound on machines without a graphics chip.
// node tools/browser-check.ts [seconds] [isolated|messages|page] [screenshot.png] [url]     Needs `npm run build` and Playwright.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
const [, , secs = "12", kind = "isolated", shot, given] = process.argv, dir = process.env.DIST ?? "dist";
const { chromium } = createRequire(import.meta.url)("playwright");
const type: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const srv = createServer((q, r) => { try { const p = q.url === "/" ? "/index.html" : q.url!.split("?")[0], b = readFileSync(join(dir, p));
  r.writeHead(200, { "Content-Type": type[extname(p)] ?? "application/octet-stream", ...(kind === "isolated" ? { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } : {}) }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise<void>(res => srv.listen(0, res));
const url = given ?? `http://localhost:${(srv.address() as { port: number }).port}/`;
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] }), page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: shot ? 2 : 1 });
const errors: string[] = []; page.on("pageerror", (e: Error) => errors.push(e.message)); page.on("console", (m: { type(): string; text(): string }) => { if (m.type() === "error" && !m.text().includes("favicon") && !m.text().includes("404")) errors.push(m.text()); });
if (kind === "page") await page.addInitScript(() => { Object.defineProperty(AudioContext.prototype, "audioWorklet", { value: { addModule: () => Promise.reject(new Error("blocked")) } }); });
await page.goto(url); if (process.env.NO3D) await page.evaluate(() => { const v = (globalThis as any).stage.view; if (v) Object.defineProperty(v, "visible", { get: () => false, set: () => {} }); }); // this machine may have no graphics chip, then the picture takes the processor time the sound needs
const read = () => page.evaluate(() => { const s = (globalThis as any).sim; s.update(); return { rpm: s.get("rpm"), state: s.state, torque: s.get("torque"), t: s.get("time"), ...s.health, ctx: s.ctx?.currentTime }; });
const log = async (what: string) => { const r = await read(); console.log(what.padEnd(26), `${r.state.padEnd(13)} ${r.rpm.toFixed(0).padStart(5)} rpm ${r.torque.toFixed(0).padStart(5)} Nm  core ${(r.load * 100).toFixed(0)}%  gaps ${r.underruns}  buffer ${(r.buffer * 1000).toFixed(0)} ms  loud ${r.loudness.toFixed(3)} Pa  limiter ${r.limiter.toFixed(2)}  ${r.mode}`); return r; };
// remember when each gap in the sound happened, and how long the page itself was stuck around that time
await page.evaluate(() => { const s = (globalThis as any).sim, g: string[] = (globalThis as any).gapLog = []; let u = 0, last = performance.now();
  setInterval(() => { const n = performance.now(), x = s.health.underruns; if (x > u) g.push(`${x - u} at ${(n / 1000).toFixed(1)} s (page stuck ${(n - last).toFixed(0)} ms, ${s.get("rpm").toFixed(0)} rpm, clock ${new Date().toISOString().slice(11, 23)})`); u = x; last = n; }, 20); });
await page.click("#start"); await page.waitForTimeout(3500); const idle = await log("idle");
// spec test 19: crank angle on screen against the angle of the sound that is being played, at 600 rpm
const sync = await page.evaluate(async () => {
  const g = globalThis as any, s = g.sim, X = s.snap.length - 7; if (!s.shared) return null; s.control("target", 600); s.control("mode", 2); await new Promise(r => setTimeout(r, 1500));
  const pairs: [number, number][] = [], seen: { read: number; shown: number; lat: number }[] = [], fs = s.ctx.sampleRate, until: number = performance.now() + 4000;
  while (performance.now() < until) { await new Promise(r => requestAnimationFrame(r)); await new Promise(r => setTimeout(r, 0)); s.update(); pairs.push([s.snap[X + 5], s.get("deg")]); seen.push({ read: Number(Atomics.load(s.shared.head, 1)), shown: s.audibleAngle(), lat: s.clock.latency }); }
  s.control("mode", 0); const err: number[] = []; for (const q of seen) { const f = q.read - q.lat * (fs as number), i: number = pairs.findIndex(p => p[0] >= f); if (i < 1) continue; const [a, b] = [pairs[i - 1], pairs[i]]; if (b[0] === a[0]) continue; const deg = a[1] + (b[1] - a[1]) * (f - a[0]) / (b[0] - a[0]); err.push((q.shown - deg) / 3.6); }
  err.sort((x, y) => x - y); return { n: err.length, median: err[Math.floor(err.length / 2)], low: err[Math.floor(err.length * 0.02)], high: err[Math.floor(err.length * 0.98)] };
});
if (sync) console.log(`test 19, picture minus sound at 600 rpm: median ${sync.median.toFixed(1)} ms, 96% between ${sync.low.toFixed(1)} and ${sync.high.toFixed(1)} ms (${sync.n} pictures)`); await page.waitForTimeout(1500);
await page.keyboard.down("Space"); await page.waitForTimeout(1500); const rev = await log("full throttle"); if (shot) await page.screenshot({ path: shot }); await page.keyboard.up("Space"); await page.waitForTimeout(3000); await log("back to idle");
await page.click("input[name=mode][value='1']"); await page.fill("#target", "4600"); await page.fill("#pedal", "100"); await page.waitForTimeout(2500); const dyno = await log("dyno 4600 rpm");
await page.selectOption("#engine", "v8_cross_ls3"); await page.waitForTimeout(400); await log("preset changed"); await page.click("#start"); await page.fill("#pedal", "100"); await page.waitForTimeout(4000); const v8 = await log("V8 on the dyno");
const end = Date.now() + +secs * 1000; let n = 0;
while (Date.now() < end) { await page.fill("#pedal", String([15, 60, 100, 5, 30][n++ % 5])); await page.fill("#target", String([2000, 6000, 3500, 1500, 5000][n % 5])); await page.waitForTimeout(Math.min(4000, Math.max(100, end - Date.now()))); if (n % 15 === 0) await log(`after ${(+secs - (end - Date.now()) / 1000).toFixed(0)} s`); }
const last = await log(`long run ${secs} s`); await page.click("#stop"); await page.waitForTimeout(3500); const off = await log("switched off"), gaps: string[] = await page.evaluate(() => (globalThis as any).gapLog); if (gaps.length) console.log("gaps: " + gaps.join("; ")); 
// spec milestone 7: the table of spec 11.1 measured through the page itself, within 3% of the reference kernel
const TABLE: [string, number, number, "torque" | "power"][] = [["i4_f20c", 7500, 202.6, "torque"], ["i4_f20c", 8300, 166.3, "power"], ["v8_cross_ls3", 4600, 578.5, "torque"], ["v8_cross_ls3", 5900, 322.2, "power"], ["v8_flat_voodoo", 4750, 547.6, "torque"], ["v8_flat_voodoo", 7500, 375.7, "power"], ["i6_turbo_2jz", 4000, 440.4, "torque"], ["i6_turbo_2jz", 5600, 244.3, "power"], ["i4_diesel", 1750, 348.4, "torque"], ["i4_diesel", 3500, 116.5, "power"]];
const table: string[] = []; if (process.env.TABLE) { await page.selectOption("#sweepDetail", "1");
  for (const id of new Set(TABLE.map(r => r[0]))) { await page.selectOption("#engine", id); await page.click("#sweep"); await page.waitForFunction("dyno.busy === false", null, { timeout: 120000 });
    const pts: { rpm: number; torque: number; power: number }[] = await page.evaluate("dyno.runs[dyno.runs.length - 1].points"); for (const [i, rpm, want, k] of TABLE) if (i === id) { const q = pts.find(o => o.rpm === rpm), got = q ? (k === "power" ? q.power / 1000 : q.torque) : NaN, e = (got / want - 1) * 100; console.log(`11.1  ${i.padEnd(15)} ${rpm} rpm  reference ${want}  from the page ${got.toFixed(1)}  ${e.toFixed(1)}%`); if (!(Math.abs(e) < 3)) table.push(`${i} ${rpm} rpm off by ${e.toFixed(1)}%`); } }
}
await browser.close(); srv.close();
const bad: string[] = [...errors, ...table]; const need = (ok: boolean, m: string) => { if (!ok) bad.push(m); };
need(idle.state === "Running" && idle.rpm > 600 && idle.rpm < 1100, "does not idle"); if (sync) need(sync.n > 20 && Math.max(Math.abs(sync.low), Math.abs(sync.high)) < 30, "picture and sound are more than 30 ms apart"); need(rev.rpm > 6000, "does not rev"); need(Math.abs(dyno.rpm - 4600) < 100, "dyno does not hold the speed"); need(v8.torque > 520, "V8 torque too low");
need(off.rpm === 0 || off.rpm < 5, "does not stop"); need(last.underruns === idle.underruns, `${last.underruns - idle.underruns} gaps after the first start`);
console.log(bad.length ? "FAIL " + bad.join("; ") : "ok   browser check passed"); process.exit(bad.length ? 1 : 0);
