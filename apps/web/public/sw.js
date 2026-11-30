/* ScamShield service worker (PLAN 9.5). Hand-written, no dependencies, safe for frequent deploys.
 *
 * - Page loads (navigations) are network-first with a 3 s timeout, then the cached app shell (/index.html), so
 *   /check still opens offline. Every good network answer refreshes the cached shell.
 * - Hashed /assets/* (JS, CSS, self-hosted fonts) are cache-first: their names change whenever their content does.
 * - Everything else goes straight to the network, untouched: other origins (Firebase, Firestore, googleapis,
 *   gstatic, reCAPTCHA), non-GET requests, Firebase Hosting's reserved /__/ paths, and any other same-origin file.
 *   No message text is ever cached here; only the app's own files.
 *
 * The build (vite.config.ts, src/lib/pwa.ts) replaces the two placeholders below with a build id and the list of
 * files to precache. A new deploy means a new build id, so a new worker installs, takes over at once
 * (skipWaiting + clients.claim) and deletes the old caches.
 */
const BUILD_ID = "__SCAMSHIELD_BUILD_ID__";
const PRECACHE = /*__SCAMSHIELD_PRECACHE__*/ [];

const PREFIX = "scamshield-";
const CACHE = PREFIX + BUILD_ID;
const SHELL = "/index.html";
// Matching ignores Vary: these are our own files, and the preview server (and some CDNs) add "Vary: Origin",
// which would make a module script request (it carries Origin) miss the precached copy.
const NAV_TIMEOUT_MS = 3000;

/** "page" (network-first, shell fallback), "asset" (cache-first) or "network" (not handled by this worker). */
function strategy(request) {
  if (request.method !== "GET") return "network";
  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return "network";
  }
  if (url.origin !== self.location.origin) return "network";
  if (url.pathname.startsWith("/__/")) return "network";
  // Only the app's own routes (/check, /history, ...) use the app shell. Static pages such as the practice chat
  // (/try/chat.html) or any other file with an extension go to the network, so they can never replace the shell.
  if (request.mode === "navigate") return /\.[a-z0-9]+$/i.test(url.pathname) && url.pathname !== SHELL ? "network" : "page";
  if (url.pathname.startsWith("/assets/") || url.pathname === "/favicon.svg") return "asset";
  if (request.destination === "font" || /\.(woff2?|ttf|otf)$/i.test(url.pathname)) return "asset";
  return "network";
}

function isGoodHtml(res) {
  return !!res && res.ok && res.type === "basic" && !res.redirected && (res.headers.get("content-type") || "").includes("text/html");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // The shell must be cached, or the worker doesn't install. The rest is best effort (filled on use anyway).
      await cache.add(new Request(SHELL, { cache: "reload" }));
      await Promise.allSettled(PRECACHE.filter((u) => u !== SHELL).map((u) => cache.add(new Request(u, { cache: "reload" }))));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function page(event) {
  const cache = await caches.open(CACHE);
  const network = fetch(event.request).then((res) => {
    if (isGoodHtml(res)) cache.put(SHELL, res.clone()).catch(() => undefined);
    return res;
  });
  network.catch(() => undefined); // handled below; avoid an unhandled rejection when the cache answers first
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), NAV_TIMEOUT_MS);
  });
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
  } catch (e) {
    /* offline or network error: use the cached shell */
  } finally {
    clearTimeout(timer);
  }
  const cached = await cache.match(SHELL, { ignoreVary: true });
  return cached || network;
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === "basic") cache.put(request, res.clone()).catch(() => undefined);
  return res;
}

self.addEventListener("fetch", (event) => {
  const kind = strategy(event.request);
  if (kind === "page") event.respondWith(page(event));
  else if (kind === "asset") event.respondWith(asset(event.request));
  // "network": no respondWith, the browser handles the request as if there were no service worker.
});
