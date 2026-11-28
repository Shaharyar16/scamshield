import { defineConfig } from "vite";
import { crx, type ManifestV3Export } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

/** Dev builds (`vite build --mode development`) also run the WhatsApp script on the local mock page. */
const MOCK_ORIGIN = "http://localhost:5199/*";

function manifestFor(mode: string): ManifestV3Export {
  if (mode !== "development") return manifest as ManifestV3Export;
  return {
    ...manifest,
    content_scripts: manifest.content_scripts.map((cs) =>
      cs.js.includes("src/content/whatsapp.ts") ? { ...cs, matches: [...cs.matches, MOCK_ORIGIN] } : cs,
    ),
    web_accessible_resources: manifest.web_accessible_resources.map((r) => ({ ...r, matches: [...r.matches, MOCK_ORIGIN] })),
  } as ManifestV3Export;
}

export default defineConfig(({ mode }) => ({
  plugins: [crx({ manifest: manifestFor(mode) })],
  build: { rollupOptions: { input: { offscreen: "src/offscreen/offscreen.html", welcome: "src/welcome/index.html" } } },
}));
