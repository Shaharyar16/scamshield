import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings, readSettings, writeSettings } from "./settings";
import { buildCheckOptions } from "./checkOptions";
import { DEFAULT_CONFIG } from "./config";

describe("settings", () => {
  it("falls back to defaults on corrupt JSON and ignores unknown keys / wrong types", () => {
    expect(parseSettings("{not json")).toEqual(DEFAULT_SETTINGS);
    const s = parseSettings(JSON.stringify({ askBeforeCloud: true, evil: 1, largeText: "yes" }));
    expect(s.askBeforeCloud).toBe(true);
    expect(s.largeText).toBe(false);
    expect("evil" in s).toBe(false);
  });

  it("keeps choices in memory when storage is unavailable (node has no localStorage)", () => {
    const r = writeSettings({ askBeforeCloud: true });
    expect(r.persisted).toBe(false);
    expect(readSettings().askBeforeCloud).toBe(true);
    expect(typeof readSettings().updatedAt).toBe("number");
    writeSettings({ askBeforeCloud: false });
  });

  it("maps cloudWhileDownloading to ask-first only while Nano isn't ready", () => {
    const off = { ...DEFAULT_SETTINGS, askBeforeCloud: false, cloudWhileDownloading: false };
    expect(buildCheckOptions(DEFAULT_CONFIG, off, "downloading", true).opts.askBeforeCloud).toBe(true);
    expect(buildCheckOptions(DEFAULT_CONFIG, off, "available", true).opts.askBeforeCloud).toBe(false);
  });
});

describe("privacy default (QA1-P0-01)", () => {
  it("asks before using the cloud by default", () => {
    expect(DEFAULT_SETTINGS.askBeforeCloud).toBe(true);
  });
});

describe("large text (large-text.md)", () => {
  it("reads ?text= from the URL", async () => {
    const { textParamFromUrl } = await import("./settings");
    expect(textParamFromUrl("?text=large")).toBe(true);
    expect(textParamFromUrl("?text=normal")).toBe(false);
    expect(textParamFromUrl("?text=huge")).toBeUndefined();
    expect(textParamFromUrl("")).toBeUndefined();
  });
  it("keeps other keys when large text changes, and survives bad storage", () => {
    expect(parseSettings("{bad")).toEqual(DEFAULT_SETTINGS);
    const before = readSettings();
    const after = writeSettings({ largeText: true });
    expect(after.askBeforeCloud).toBe(before.askBeforeCloud);
    expect(after.largeText).toBe(true);
    writeSettings({ largeText: false });
  });
});
