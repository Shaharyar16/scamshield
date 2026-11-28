import { defineConfig } from "vite";
import { crx, type ManifestV3Export } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

/** Dev builds (`vite build --mode development`) also run the content scripts on the local mock pages. */
const MOCKS: Record<string, string> = {
  "src/content/whatsapp.ts": "http://localhost:5199/whatsapp-mock.html*",
  "src/content/gmail.ts": "http://localhost:5199/gmail-mock.html*",
};

function manifestFor(mode: string): ManifestV3Export {
  if (mode !== "development") return manifest as ManifestV3Export;
  return {
    ...manifest,
    content_scripts: manifest.content_scripts.map((cs) => {
      const mock = cs.js.map((js) => MOCKS[js]).find(Boolean);
      return mock ? { ...cs, matches: [...cs.matches, mock] } : cs;
    }),
    web_accessible_resources: manifest.web_accessible_resources.map((r) => ({ ...r, matches: [...r.matches, "http://localhost:5199/*"] })),
  } as ManifestV3Export;
}

export default defineConfig(({ mode }) => ({
  plugins: [crx({ manifest: manifestFor(mode) })],
  build: { rollupOptions: { input: { offscreen: "src/offscreen/offscreen.html", welcome: "src/welcome/index.html" } } },
}));
