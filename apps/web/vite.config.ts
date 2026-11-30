import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildId, precacheList, stampServiceWorker } from "./src/lib/pwa.ts";

/**
 * PLAN 9.5: stamp the hand-written public/sw.js with this build's id and precache list. Runs after everything is
 * written (closeBundle), so it always overwrites the unstamped copy Vite copies from public/.
 */
function serviceWorkerStamp(): Plugin {
  let outDir = "dist";
  let root = process.cwd();
  let files: string[] = [];
  return {
    name: "scamshield-sw-stamp",
    apply: "build",
    configResolved(c) {
      root = c.root;
      outDir = resolve(c.root, c.build.outDir);
    },
    generateBundle(_opts, bundle) {
      files = Object.keys(bundle);
    },
    closeBundle() {
      if (!files.length) return;
      const precache = precacheList(files);
      const html = readFileSync(resolve(outDir, "index.html"), "utf8");
      const id = buildId([...precache, html]);
      const source = readFileSync(resolve(root, "public/sw.js"), "utf8");
      writeFileSync(resolve(outDir, "sw.js"), stampServiceWorker(source, id, precache));
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorkerStamp()],
  server: { port: 5173 },
});
