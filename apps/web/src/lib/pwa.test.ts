// PLAN 9.5: the build helpers, the registration helper, and the real public/sw.js run in a sandbox with fake
// caches and fetch (routing, offline shell fallback, 3 s timeout, cache-first assets, old caches removed).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildId, precacheList, registerServiceWorker, stampServiceWorker } from "./pwa";

const SW_SOURCE = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://scamshield.test";

describe("precacheList / buildId / stampServiceWorker", () => {
  it("keeps the shell and hashed JS, CSS and fonts only", () => {
    const list = precacheList([
      "index.html",
      "assets/index-AbC123.js",
      "assets/index-DG7LdRCm.css",
      "assets/bitter-latin-700-normal-1jQzrEdb.woff2",
      "assets/index-AbC123.js",
      "assets/logo-x1.png",
      "examples/fake-payment-example.png",
      "sw.js",
    ]);
    expect(list).toEqual([
      "/index.html",
      "/favicon.svg",
      "/assets/bitter-latin-700-normal-1jQzrEdb.woff2",
      "/assets/index-AbC123.js",
      "/assets/index-DG7LdRCm.css",
    ]);
  });

  it("gives a stable id that changes with any part", () => {
    expect(buildId(["/a.js", "<html>"])).toBe(buildId(["/a.js", "<html>"]));
    expect(buildId(["/a.js", "<html>"])).not.toBe(buildId(["/b.js", "<html>"]));
    expect(buildId(["ab", "c"])).not.toBe(buildId(["a", "bc"]));
    expect(buildId([])).toMatch(/^[0-9a-f]{8}$/);
  });

  it("stamps the real worker and refuses a worker without placeholders", () => {
    const out = stampServiceWorker(SW_SOURCE, "deadbeef", ["/index.html", "/assets/a-1.js"]);
    expect(out).toContain('const BUILD_ID = "deadbeef";');
    expect(out).toContain('const PRECACHE = ["/index.html","/assets/a-1.js"];');
    expect(out).not.toContain("__SCAMSHIELD_");
    expect(() => stampServiceWorker("self.x = 1;", "deadbeef", [])).toThrow(/placeholders/);
    expect(() => stampServiceWorker(SW_SOURCE, 'x"; evil()', [])).toThrow(/build id/);
  });
});

describe("registerServiceWorker", () => {
  it("registers after load, and never throws", () => {
    const register = vi.fn(() => Promise.resolve());
    let onLoad: (() => void) | undefined;
    const host = {
      navigator: { serviceWorker: { register } },
      document: { readyState: "loading" },
      addEventListener: (_t: "load", fn: () => void) => void (onLoad = fn),
    };
    registerServiceWorker(host);
    expect(register).not.toHaveBeenCalled();
    onLoad!();
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });

    const throwing = { ...host, document: { readyState: "complete" }, navigator: { serviceWorker: { register: () => { throw new Error("no"); } } } };
    expect(() => registerServiceWorker(throwing)).not.toThrow();
    expect(() => registerServiceWorker({ ...host, navigator: {} })).not.toThrow();
  });
});

// ---- the worker itself ----

interface FakeRes { ok: boolean; type: string; redirected: boolean; headers: Headers; body: string; clone(): FakeRes }
const res = (body: string, contentType = "text/html", ok = true): FakeRes => ({
  ok,
  type: "basic",
  redirected: false,
  headers: new Headers({ "content-type": contentType }),
  body,
  clone() {
    return this;
  },
});
interface FakeReq { url: string; method: string; mode: string; destination: string }
const req = (path: string, init: Partial<FakeReq> = {}): FakeReq => ({
  url: new URL(path, ORIGIN).href,
  method: "GET",
  mode: "cors",
  destination: "",
  ...init,
});

function loadWorker(fetchImpl: (r: FakeReq | { url: string }) => Promise<FakeRes>, existing: string[] = []) {
  const stores = new Map<string, Map<string, FakeRes>>(existing.map((k) => [k, new Map()]));
  const key = (r: string | { url: string }) => new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname;
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const s = stores.get(name)!;
      return {
        match: async (r: string | { url: string }) => s.get(key(r)),
        put: async (r: string | { url: string }, v: FakeRes) => void s.set(key(r), v),
        add: async (r: { url: string }) => {
          const v = await fetchImpl(r);
          if (!v.ok) throw new Error("bad");
          s.set(key(r), v);
        },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const listeners: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] = fn),
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };
  class Request {
    url: string;
    constructor(url: string) {
      this.url = new URL(url, ORIGIN).href;
    }
  }
  const fetch = vi.fn(fetchImpl);
  const source = stampServiceWorker(SW_SOURCE, "build2", ["/index.html", "/assets/app-1.js"]);
  runInNewContext(source, { self, caches, fetch, Request, URL, Promise, setTimeout, clearTimeout });

  async function lifecycle(type: "install" | "activate") {
    let p: Promise<unknown> = Promise.resolve();
    listeners[type]!({ waitUntil: (x: Promise<unknown>) => void (p = x) });
    await p;
  }
  /** Dispatch a fetch event; resolves to the response, or "not handled" when the worker stays out of it. */
  function dispatch(r: FakeReq): Promise<FakeRes | "not handled"> {
    let answer: Promise<FakeRes> | undefined;
    listeners.fetch!({ request: r, respondWith: (x: Promise<FakeRes>) => void (answer = x) });
    return answer ?? Promise.resolve("not handled");
  }
  return { stores, self, fetch, lifecycle, dispatch };
}

describe("public/sw.js", () => {
  afterEach(() => vi.useRealTimers());

  it("stays out of other origins, POSTs, Firebase's /__/ paths and unknown files", async () => {
    const w = loadWorker(async () => res("x"));
    for (const r of [
      req("https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel"),
      req("https://firebasevertexai.googleapis.com/v1beta/x:generateContent", { method: "POST" }),
      req("https://www.gstatic.com/recaptcha/x.js"),
      req("https://fonts.gstatic.com/s/x.woff2", { destination: "font" }),
      req("/assets/index-1.js", { method: "POST" }),
      req("/__/auth/handler", { mode: "navigate" }),
      req("/__/firebase/init.json"),
      req("/llms.txt"),
    ]) {
      expect(await w.dispatch(r), r.url).toBe("not handled");
    }
    expect(w.fetch).not.toHaveBeenCalled();
  });

  it("installs the shell and assets, takes over at once, and deletes old caches only", async () => {
    const w = loadWorker(async (r) => res(`file ${r.url}`), ["scamshield-build1", "someone-else"]);
    await w.lifecycle("install");
    expect([...w.stores.get("scamshield-build2")!.keys()].sort()).toEqual(["/assets/app-1.js", "/index.html"]);
    expect(w.self.skipWaiting).toHaveBeenCalled();
    await w.lifecycle("activate");
    expect([...w.stores.keys()].sort()).toEqual(["scamshield-build2", "someone-else"]);
    expect(w.self.clients.claim).toHaveBeenCalled();
  });

  it("serves page loads from the network when online and refreshes the shell", async () => {
    let online = "new shell";
    const w = loadWorker(async () => res(online));
    await w.lifecycle("install");
    online = "newer shell";
    const got = await w.dispatch(req("/check", { mode: "navigate" }));
    expect((got as FakeRes).body).toBe("newer shell");
    await Promise.resolve();
    expect(w.stores.get("scamshield-build2")!.get("/index.html")!.body).toBe("newer shell");
  });

  it("opens /check offline from the cached shell", async () => {
    let offline = false;
    const w = loadWorker(async () => {
      if (offline) throw new TypeError("Failed to fetch");
      return res("shell");
    });
    await w.lifecycle("install");
    offline = true;
    const got = await w.dispatch(req("/check", { mode: "navigate" }));
    expect((got as FakeRes).body).toBe("shell");
  });

  it("falls back to the shell after 3 s on a stalled network", async () => {
    vi.useFakeTimers(); // before loading, so the worker gets the fake timers
    let stall = false;
    const slow = loadWorker(() => (stall ? new Promise<FakeRes>(() => undefined) : Promise.resolve(res("shell"))));
    await slow.lifecycle("install");
    stall = true;
    let done: FakeRes | "not handled" | undefined;
    void slow.dispatch(req("/check", { mode: "navigate" })).then((r) => (done = r));
    await vi.advanceTimersByTimeAsync(2900);
    expect(done).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect((done as FakeRes).body).toBe("shell");
  });

  it("serves hashed assets and fonts cache-first", async () => {
    const w = loadWorker(async (r) => res(`file ${r.url}`, "text/javascript"));
    const a = await w.dispatch(req("/assets/CheckPage-9.js", { destination: "script" }));
    const b = await w.dispatch(req("/assets/CheckPage-9.js", { destination: "script" }));
    expect((a as FakeRes).body).toBe((b as FakeRes).body);
    expect(w.fetch).toHaveBeenCalledTimes(1);
    await w.dispatch(req("/assets/fira-sans-latin-400-normal-a.woff2", { destination: "font" }));
    await w.dispatch(req("/assets/fira-sans-latin-400-normal-a.woff2", { destination: "font" }));
    expect(w.fetch).toHaveBeenCalledTimes(2);
  });
});
