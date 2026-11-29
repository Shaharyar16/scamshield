import { defineConfig, loadEnv } from "vite";
import { crx, type ManifestV3Export } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

/** Dev builds (`vite build --mode development`) also run the content scripts on the local mock pages and the dev server's practice pages. */
const MOCKS: Record<string, string[]> = {
  "src/content/whatsapp.ts": ["http://localhost:5199/whatsapp-mock.html*", "http://localhost:5173/try/chat.html*"],
  "src/content/gmail.ts": ["http://localhost:5199/gmail-mock.html*", "http://localhost:5173/try/email.html*"],
};

function manifestFor(mode: string): ManifestV3Export {
  if (mode !== "development") return manifest as ManifestV3Export;
  return {
    ...manifest,
    content_scripts: manifest.content_scripts.map((cs) => {
      const mock = cs.js.map((js) => MOCKS[js]).find(Boolean);
      return mock ? { ...cs, matches: [...cs.matches, ...mock] } : cs;
    }),
    web_accessible_resources: manifest.web_accessible_resources.map((r) => ({ ...r, matches: [...r.matches, "http://localhost:5199/*", "http://localhost:5173/*"] })),
  } as ManifestV3Export;
}

/**
 * App Check debug token per build. `--mode release` (pnpm package) uses its own registered token
 * (VITE_APPCHECK_DEBUG_TOKEN_RELEASE in .env.local); without one the release has no cloud features
 * (VITE_CLOUD_BUILD "false", see src/lib/build.ts). The release token never goes into other builds.
 */
function tokenDefines(mode: string): Record<string, string> {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (mode !== "release") return { "import.meta.env.VITE_APPCHECK_DEBUG_TOKEN_RELEASE": '""', "import.meta.env.VITE_CLOUD_BUILD": '"true"' };
  const token = (env.VITE_APPCHECK_DEBUG_TOKEN_RELEASE ?? "").trim();
  return {
    "import.meta.env.VITE_APPCHECK_DEBUG_TOKEN": JSON.stringify(token),
    "import.meta.env.VITE_APPCHECK_DEBUG_TOKEN_RELEASE": '""',
    "import.meta.env.VITE_CLOUD_BUILD": JSON.stringify(token ? "true" : "false"),
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [crx({ manifest: manifestFor(mode) })],
  define: tokenDefines(mode),
  build: { rollupOptions: { input: { offscreen: "src/offscreen/offscreen.html", welcome: "src/welcome/index.html" } } },
}));
