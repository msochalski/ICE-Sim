import { defineConfig } from "vite";
// Shared memory between threads needs a cross-origin isolated page. Any other host must send the same two headers;
// without them the app still runs, but passes sound through messages with a larger buffer.
const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
export default defineConfig({
  base: "./", assetsInclude: ["**/*.wasm"], worker: { format: "es" },
  server: { headers }, preview: { headers }, build: { target: "es2022", modulePreload: false },
});
