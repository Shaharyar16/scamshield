// Scam-wave banner in the popup (scam-wave.md, 9.4): offscreen read with a fake Firestore, SW pick + 6 h cache,
// Remote Config gates, and the banner markup. Invented reports only.
import { describe, expect, it, vi } from "vitest";
import { SCAM_WAVE_STRINGS, scamWaveDismissKey, type ScamWave } from "@scamshield/core";
import { allowed, handleRequest, RC_KEY, type HandlerDeps } from "../src/background/handler.ts";
import { parseRequest, type OffscreenRequest, type RemoteValues, type WaveRow } from "../src/lib/messages.ts";
import { freshCache, loadScamWave, WAVE_CACHE_KEY, WAVE_TTL_MS } from "../src/lib/scamWave.ts";
import { StatsStore, type KV } from "../src/lib/stats.ts";
import { createWaveReader, reportsFromDocs, waveRowsFromReports, WAVE_READ_LIMIT, WAVE_WINDOW_MS, type ReportDocLike } from "../src/offscreen/community.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import { waveBannerHtml } from "../src/popup/waveBanner.ts";
import { parseRemoteValues, REMOTE_DEFAULTS } from "../src/lib/remoteValues.ts";
import type { FirebaseApp } from "firebase/app";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

function memKV(init: Record<string, unknown> = {}): KV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(init);
  return { data, get: async (k) => (k in data ? { [k]: structuredClone(data[k]) } : {}), set: async (items) => void Object.assign(data, structuredClone(items)) };
}

/** A fake Firestore doc as the query returns it. */
const doc = (fields: Record<string, unknown>, atMs: number | null): ReportDocLike => ({
  get: (f: string) => (f === "createdAt" ? (atMs === null ? null : { toMillis: () => atMs }) : fields[f]),
});
const report = (category: string, daysAgo: number, extra: Record<string, unknown> = {}) =>
  doc({ category, maskedText: `Pay Rs 350 to [PHONE_1] (${category})`, site: "whatsapp", language: "en", ...extra }, NOW - daysAgo * DAY - 3600_000);

const values = (over: Record<string, string> = {}): RemoteValues => parseRemoteValues((k) => over[k] ?? REMOTE_DEFAULTS[k]);

describe("offscreen read (fake Firestore)", () => {
  it("asks for the 14-day window and returns category counts only", async () => {
    const since: number[] = [];
    const docs = [
      report("courier_fee", 0), report("courier_fee", 1), report("courier_fee", 2), report("courier_fee", 3),
      report("courier_fee", 9), report("fake_prize", 1), report("other", 0), report("other", 1), report("other", 2), report("other", 3),
      report("none", 0), doc({ category: "fake_job", maskedText: "x", site: "whatsapp", language: "en" }, null), // dropped
    ];
    const r = createWaveReader({} as FirebaseApp, Promise.resolve(), { now: () => NOW, fetchDocs: async (s) => (since.push(s), docs) });
    const rows = await r.rows();
    expect(since).toEqual([NOW - WAVE_WINDOW_MS]);
    expect(WAVE_READ_LIMIT).toBe(500);
    expect(rows.find((x) => x.category === "courier_fee")).toEqual({ category: "courier_fee", thisWeek: 4, lastWeek: 1 });
    for (const x of rows) expect(Object.keys(x).sort()).toEqual(["category", "lastWeek", "thisWeek"]); // no masked text
    expect(rows.some((x) => (x.category as string) === "none")).toBe(false);
  });

  it("maps the same fields as the web board (seed kept, bad docs dropped)", () => {
    const out = reportsFromDocs([report("courier_fee", 0, { seed: true }), doc({ category: "courier_fee", site: "whatsapp" }, NOW)]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ category: "courier_fee", site: "whatsapp", language: "en", seed: true });
  });

  it("a hung read gives up (offline)", async () => {
    const r = createWaveReader({} as FirebaseApp, Promise.resolve(), { fetchDocs: () => new Promise(() => undefined), timeoutMs: 5 });
    await expect(r.rows()).rejects.toThrow("offline");
  });

  it("offscreen:wave-rows: offline or no reader -> error, no read", async () => {
    const rows = vi.fn(async (): Promise<WaveRow[]> => []);
    const base = { adapters: {} as never, modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }) };
    expect(await createOffscreenHandler({ ...base }).handle({ target: "offscreen", type: "offscreen:wave-rows" })).toEqual({ ok: false, error: "unavailable" });
    expect(await createOffscreenHandler({ ...base, wave: { rows }, online: () => false }).handle({ target: "offscreen", type: "offscreen:wave-rows" })).toEqual({ ok: false, error: "offline" });
    expect(rows).not.toHaveBeenCalled();
    expect(await createOffscreenHandler({ ...base, wave: { rows }, online: () => true }).handle({ target: "offscreen", type: "offscreen:wave-rows" })).toEqual({ ok: true, rows: [] });
  });
});

const ROWS: WaveRow[] = [
  { category: "other", thisWeek: 9, lastWeek: 0 },
  { category: "courier_fee", thisWeek: 4, lastWeek: 1 },
  { category: "fake_prize", thisWeek: 1, lastWeek: 0 },
];

describe("loadScamWave: pick + 6 h cache", () => {
  it("auto: the rising category (not 'other') with enough reports; cached, so the next open reads nothing", async () => {
    const local = memKV();
    const fetchRows = vi.fn(async () => ROWS);
    const w = await loadScamWave({ local, now: NOW, values: values(), fetchRows });
    expect(w).toEqual({ category: "courier_fee", thisWeek: 4, lastWeek: 1, reason: "computed" });
    expect(local.data[WAVE_CACHE_KEY]).toEqual({ at: NOW, rows: ROWS });
    expect(await loadScamWave({ local, now: NOW + WAVE_TTL_MS - 1, values: values(), fetchRows })).toEqual(w);
    expect(fetchRows).toHaveBeenCalledTimes(1);
    await loadScamWave({ local, now: NOW + WAVE_TTL_MS, values: values(), fetchRows });
    expect(fetchRows).toHaveBeenCalledTimes(2);
  });

  it("a Remote Config change applies at once to the cached counts (no new read)", async () => {
    const local = memKV({ [WAVE_CACHE_KEY]: { at: NOW, rows: ROWS } });
    const fetchRows = vi.fn(async () => ROWS);
    expect(await loadScamWave({ local, now: NOW, values: values({ scam_wave_min_reports: "5" }), fetchRows })).toBeNull();
    expect(await loadScamWave({ local, now: NOW, values: values({ scam_wave_category: "fake_job" }), fetchRows }))
      .toEqual({ category: "fake_job", thisWeek: 0, lastWeek: 0, reason: "config" });
    expect(fetchRows).not.toHaveBeenCalled();
  });

  it("switched off, or community_enabled false: no banner and no read", async () => {
    const fetchRows = vi.fn(async () => ROWS);
    expect(await loadScamWave({ local: memKV(), now: NOW, values: values({ scam_wave_enabled: "false" }), fetchRows })).toBeNull();
    expect(await loadScamWave({ local: memKV(), now: NOW, values: values({ community_enabled: "false", scam_wave_category: "courier_fee" }), fetchRows })).toBeNull();
    expect(fetchRows).not.toHaveBeenCalled();
  });

  it("dev hook: a forced category shows with no reports, even when the read fails (and a failure is not cached)", async () => {
    const local = memKV();
    const w = await loadScamWave({ local, now: NOW, values: values({ scam_wave_category: "courier_fee" }), fetchRows: async () => { throw new Error("offline"); } });
    expect(w).toEqual({ category: "courier_fee", thisWeek: 0, lastWeek: 0, reason: "config" });
    expect(local.data[WAVE_CACHE_KEY]).toBeUndefined();
    expect(await loadScamWave({ local, now: NOW, values: values(), fetchRows: async () => { throw new Error("offline"); } })).toBeNull();
  });

  it("no stored Remote Config: the built-in defaults (on, 3 reports, auto)", async () => {
    expect(await loadScamWave({ local: memKV(), now: NOW, values: null, fetchRows: async () => ROWS })).toMatchObject({ category: "courier_fee" });
  });

  it("cache entries are validated", () => {
    expect(freshCache({ at: NOW + 1, rows: ROWS }, NOW)).toBeNull(); // from the future
    expect(freshCache({ at: "x", rows: ROWS }, NOW)).toBeNull();
    expect(freshCache({ at: NOW, rows: [{ category: "none", thisWeek: 3 }, { category: "fake_job", thisWeek: -2, lastWeek: "1" }] }, NOW))
      .toEqual({ at: NOW, rows: [{ category: "fake_job", thisWeek: 0, lastWeek: 0 }] });
  });
});

describe("service worker scam-wave route", () => {
  const sw = (local: KV, off: (r: OffscreenRequest) => unknown): HandlerDeps => ({
    toOffscreen: (async (r: OffscreenRequest) => off(r)) as HandlerDeps["toOffscreen"],
    closeOffscreen: async () => undefined, stats: new StatsStore(memKV()), sites: async () => ({ whatsapp: true, gmail: true }),
    settings: async () => ({}), downloadProgress: async () => undefined, local, now: () => NOW,
  });

  it("popup only; reads Remote Config from storage and the counts from the offscreen document", async () => {
    expect(allowed("scam-wave", "content")).toBe(false);
    expect(allowed("scam-wave", "extension-page")).toBe(true);
    expect(parseRequest({ type: "scam-wave" })).toEqual({ type: "scam-wave" });
    const seen: string[] = [];
    const deps = sw(memKV({ [RC_KEY]: { values: values() } }), (r) => (seen.push(r.type), { ok: true, rows: ROWS }));
    expect(await handleRequest({ type: "scam-wave" }, deps)).toEqual({ ok: true, wave: { category: "courier_fee", thisWeek: 4, lastWeek: 1, reason: "computed" } });
    expect(seen).toEqual(["offscreen:wave-rows"]);
  });

  it("community off: nothing reaches the offscreen document", async () => {
    const off = vi.fn();
    expect(await handleRequest({ type: "scam-wave" }, sw(memKV({ [RC_KEY]: { values: values({ community_enabled: "false" }) } }), off))).toEqual({ ok: true, wave: null });
    expect(off).not.toHaveBeenCalled();
  });
});

describe("popup banner markup", () => {
  const wave: ScamWave = { category: "courier_fee", thisWeek: 4, lastWeek: 1, reason: "computed" };
  const o = { hidden: null, now: NOW, tzOffsetMinutes: 300, boardUrl: "https://scamshield-drgth.web.app/community" };

  it("title, body + next step, the board link and 'Hide this for a week'", () => {
    const html = waveBannerHtml(wave, "en", o);
    expect(html).toContain("Going around this week: ");
    expect(html).toContain("4 masked reports in the last 7 days.");
    expect(html).toContain('href="https://scamshield-drgth.web.app/community" target="_blank" rel="noopener"');
    expect(html).toContain(`>${SCAM_WAVE_STRINGS.en.SEE_BOARD}</a>`);
    expect(html).toContain(`data-act="wave-hide" data-key="${scamWaveDismissKey("courier_fee", NOW, 300)}">${SCAM_WAVE_STRINGS.en.DISMISS}`);
    expect(html).toContain('aria-labelledby="wave-title"');
  });

  it("Urdu copy; forced wave with no reports says so", () => {
    const html = waveBannerHtml({ ...wave, thisWeek: 0, reason: "config" }, "ur", o);
    expect(html).toContain(SCAM_WAVE_STRINGS.ur.BODY_CONFIG);
    expect(html).toContain(SCAM_WAVE_STRINGS.ur.DISMISS);
  });

  it("hidden for this week, or no wave: nothing; a new week shows it again", () => {
    const key = scamWaveDismissKey("courier_fee", NOW, 300);
    expect(waveBannerHtml(wave, "en", { ...o, hidden: key })).toBe("");
    expect(waveBannerHtml(null, "en", o)).toBe("");
    expect(waveBannerHtml(wave, "en", { ...o, hidden: key, now: NOW + 7 * DAY })).not.toBe("");
  });
});

describe("seeded example reports never make a wave (QA10-P1-04)", () => {
  it("counts only real reports", () => {
    const base = { maskedText: "x", site: "whatsapp" as const, language: "en" as const };
    const reports = [0, 1, 2, 3].map((d) => ({ ...base, category: "fake_prize" as const, createdAtMs: NOW - d * DAY, seed: true }));
    reports.push({ ...base, category: "fake_prize" as const, createdAtMs: NOW, seed: false });
    const rows = waveRowsFromReports(reports, NOW, 0);
    expect(rows).toEqual([{ category: "fake_prize", thisWeek: 1, lastWeek: 0 }]);
  });
});
