// Drives the built app in Chromium: start, rev, hold load, switch presets, stop, and reports sound gaps.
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
await page.goto(url);
const read = () => page.evaluate(() => { const s = (globalThis as any).sim; s.update(); return { rpm: s.get("rpm"), state: s.state, torque: s.get("torque"), t: s.get("time"), ...s.health, ctx: s.ctx?.currentTime }; });
const log = async (what: string) => { const r = await read(); console.log(what.padEnd(26), `${r.state.padEnd(13)} ${r.rpm.toFixed(0).padStart(5)} rpm ${r.torque.toFixed(0).padStart(5)} Nm  core ${(r.load * 100).toFixed(0)}%  gaps ${r.underruns}  buffer ${(r.buffer * 1000).toFixed(0)} ms  loud ${r.loudness.toFixed(3)} Pa  limiter ${r.limiter.toFixed(2)}  ${r.mode}`); return r; };
// remember when each gap in the sound happened, and how long the page itself was stuck around that time
await page.evaluate(() => { const s = (globalThis as any).sim, g: string[] = (globalThis as any).gapLog = []; let u = 0, last = performance.now();
  setInterval(() => { const n = performance.now(), x = s.health.underruns; if (x > u) g.push(`${x - u} at ${(n / 1000).toFixed(1)} s (page stuck ${(n - last).toFixed(0)} ms, ${s.get("rpm").toFixed(0)} rpm)`); u = x; last = n; }, 20); });
await page.click("#start"); await page.waitForTimeout(3500); const idle = await log("idle");
await page.keyboard.down("Space"); await page.waitForTimeout(1500); const rev = await log("full throttle"); if (shot) await page.screenshot({ path: shot }); await page.keyboard.up("Space"); await page.waitForTimeout(3000); await log("back to idle");
await page.click("input[name=mode][value='1']"); await page.fill("#target", "4600"); await page.fill("#pedal", "100"); await page.waitForTimeout(2500); const dyno = await log("dyno 4600 rpm");
await page.selectOption("#engine", "v8_cross_ls3"); await page.waitForTimeout(400); await log("preset changed"); await page.click("#start"); await page.fill("#pedal", "100"); await page.waitForTimeout(4000); const v8 = await log("V8 on the dyno");
const end = Date.now() + +secs * 1000; let n = 0;
while (Date.now() < end) { await page.fill("#pedal", String([15, 60, 100, 5, 30][n++ % 5])); await page.fill("#target", String([2000, 6000, 3500, 1500, 5000][n % 5])); await page.waitForTimeout(Math.min(4000, Math.max(100, end - Date.now()))); if (n % 15 === 0) await log(`after ${(+secs - (end - Date.now()) / 1000).toFixed(0)} s`); }
const last = await log(`long run ${secs} s`); await page.click("#stop"); await page.waitForTimeout(3500); const off = await log("switched off"), gaps: string[] = await page.evaluate(() => (globalThis as any).gapLog); if (gaps.length) console.log("gaps: " + gaps.join("; ")); await browser.close(); srv.close();
const bad: string[] = [...errors]; const need = (ok: boolean, m: string) => { if (!ok) bad.push(m); };
need(idle.state === "Running" && idle.rpm > 600 && idle.rpm < 1100, "does not idle"); need(rev.rpm > 6000, "does not rev"); need(Math.abs(dyno.rpm - 4600) < 100, "dyno does not hold the speed"); need(v8.torque > 520, "V8 torque too low");
need(off.rpm === 0 || off.rpm < 5, "does not stop"); need(last.underruns === idle.underruns, `${last.underruns - idle.underruns} gaps after the first start`);
console.log(bad.length ? "FAIL " + bad.join("; ") : "ok   browser check passed"); process.exit(bad.length ? 1 : 0);
