import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

export default defineConfig({
  plugins: [crx({ manifest })],
  build: { rollupOptions: { input: { offscreen: "src/offscreen/offscreen.html", welcome: "src/welcome/index.html" } } },
});
