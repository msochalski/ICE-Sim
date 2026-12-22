// Saving a file from the page. Inside a Claude page a plain download is blocked, there the page asks Claude to save it. That way knows no .wav files, so sound goes into a .zip.
interface Downloads { save(q: { filename: string; data: Blob | string }): Promise<unknown> }
type Claude = { use(name: "downloads"): Promise<Downloads | null> };
const claude = () => (globalThis as { claude?: Claude }).claude;
let door: Promise<Downloads | null> | null = null;
/** Ask early: it can take a while, and a save has to follow the click quickly. */
export const prepare = () => { const c = claude(); if (c && !door) door = c.use("downloads").catch(() => null); };
export const insideClaude = () => !!claude();
const WHY: Record<string, string> = { declined: "Not saved, because the question was answered with no.", rate_limited: "Too many saves in a short time. Wait a moment and try again.", too_large: "The file is too large to be saved here.", host_unavailable: "This app cannot save files. Open the page in a browser to save." };
/** Returns null when the file was saved, otherwise the reason in words. */
export async function saveFile(filename: string, data: Blob): Promise<string | null> {
  if (!insideClaude()) { const a = document.createElement("a"), url = URL.createObjectURL(data); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); return null; }
  prepare(); const d = await door; if (!d) return "This page is not allowed to save files here."; try { await d.save({ filename, data }); return null; } catch (e) { return WHY[(e as { code?: string })?.code ?? ""] ?? "Saving did not work here."; }
}
export const fileName = (s: string) => s.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).toLowerCase() || "engine";
