// The core is embedded as text, so it loads the same way from a dev server, a static host or a single page.
import url from "./core.wasm?inline";
export function wasmBytes(): Uint8Array<ArrayBuffer> {
  const s = atob(url.slice(url.indexOf(",") + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b;
}
