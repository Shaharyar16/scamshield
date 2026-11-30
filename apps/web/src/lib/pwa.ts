// PWA build + registration helpers (PLAN 9.5). Pure functions are used at build time by vite.config.ts to stamp
// public/sw.js with a build id and a precache list; `registerServiceWorker` runs in the browser (production only).

export const BUILD_ID_PLACEHOLDER = "__SCAMSHIELD_BUILD_ID__";
export const PRECACHE_PLACEHOLDER = "/*__SCAMSHIELD_PRECACHE__*/ []";

/** The app's own files to precache: the shell, the favicon, and hashed JS, CSS and fonts. Sorted, unique, root-relative. */
export function precacheList(fileNames: readonly string[]): string[] {
  const keep = fileNames
    .map((f) => f.replace(/\\/g, "/").replace(/^\/+/, ""))
    .filter((f) => f.startsWith("assets/") && /\.(js|css|woff2)$/i.test(f))
    .map((f) => `/${f}`);
  return ["/index.html", "/favicon.svg", ...[...new Set(keep)].sort()];
}

/** A short, stable id for a build: FNV-1a over the parts (asset names carry content hashes; add index.html too). */
export function buildId(parts: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      h ^= part.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= 0x1f; // separator, so ["ab","c"] and ["a","bc"] differ
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Fill the service worker's placeholders. Throws if either is missing, so a broken worker never ships. */
export function stampServiceWorker(source: string, id: string, precache: readonly string[]): string {
  if (!/^[0-9a-z-]+$/i.test(id)) throw new Error(`Bad service worker build id: ${id}`);
  if (!source.includes(`"${BUILD_ID_PLACEHOLDER}"`) || !source.includes(PRECACHE_PLACEHOLDER)) {
    throw new Error("public/sw.js is missing its build placeholders");
  }
  return source.replace(`"${BUILD_ID_PLACEHOLDER}"`, () => JSON.stringify(id)).replace(PRECACHE_PLACEHOLDER, () => JSON.stringify(precache));
}

interface SwHost {
  navigator: { serviceWorker?: { register(url: string, opts?: RegistrationOptions): Promise<unknown> } };
  document: { readyState: string };
  addEventListener(type: "load", fn: () => void, opts?: AddEventListenerOptions): void;
}

/** Register /sw.js after the page has loaded. Never throws and never blocks the app. */
export function registerServiceWorker(host: SwHost = window as unknown as SwHost): void {
  try {
    const sw = host.navigator.serviceWorker;
    if (!sw) return;
    const go = () => {
      try {
        sw.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
      } catch {
        /* ignore: the app works without it */
      }
    };
    if (host.document.readyState === "complete") go();
    else host.addEventListener("load", go, { once: true });
  } catch {
    /* ignore */
  }
}
