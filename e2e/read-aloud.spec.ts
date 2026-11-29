// "Read this to me" (PLAN Phase 9.2) on the web verdict slip, with a stubbed speechSynthesis (nothing is spoken for
// real and no voice service is reached). Cloud model calls are stubbed (no real quota).
// READ_SHOTS=1 also writes docs/screenshots/read-aloud-web.png and read-aloud-no-urdu-voice.png.
import { expect, test, type Page } from "@playwright/test";
import { labelsFor } from "../packages/core/src/i18n.ts";
import { S04, hideNano, runCloudCheck, stubCloud, type CloudCall } from "./helpers";

test.use({ reducedMotion: "reduce" });

const SHOTS = !!process.env.READ_SHOTS;

interface StubVoice { lang: string; localService: boolean; name: string }

/** Replace speechSynthesis before any app script runs. `voices: null` removes it (unsupported browser). */
async function stubSpeech(page: Page, voices: StubVoice[] | null) {
  await page.addInitScript((list) => {
    const w = window as unknown as Record<string, unknown>;
    if (list === null) {
      Object.defineProperty(window, "speechSynthesis", { value: undefined, configurable: true });
      return;
    }
    type U = { text: string; voice?: StubVoice; lang?: string; rate?: number; onend?: () => void; onerror?: (e: { error: string }) => void };
    class Utterance {
      voice?: StubVoice;
      lang?: string;
      rate?: number;
      onend?: () => void;
      onerror?: (e: { error: string }) => void;
      constructor(public text: string) {}
    }
    const log = { spoken: [] as { text: string; voice?: string; lang?: string; rate?: number }[], cancels: 0 };
    let queue: U[] = [];
    w.__speech = log;
    /** Finish everything queued (as if the voice read it all). */
    w.__finishSpeech = () => {
      const q = queue;
      queue = [];
      q.forEach((u) => u.onend?.());
    };
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Utterance, configurable: true, writable: true });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak(u: U) {
          queue.push(u);
          log.spoken.push({ text: u.text, voice: u.voice?.name, lang: u.lang, rate: u.rate });
        },
        cancel() {
          log.cancels++;
          const q = queue;
          queue = [];
          q.forEach((u) => u.onerror?.({ error: "interrupted" }));
        },
        getVoices: () => list.map((v) => ({ ...v, voiceURI: v.name, default: false })),
        addEventListener() {},
        removeEventListener() {},
      },
    });
  }, voices);
}

const speech = (page: Page) => page.evaluate(() => (window as unknown as { __speech: { spoken: { text: string; voice?: string; lang?: string; rate?: number }[]; cancels: number } }).__speech);

const EN_LOCAL: StubVoice = { lang: "en-US", localService: true, name: "Local English" };
const EN_ONLINE: StubVoice = { lang: "en-GB", localService: false, name: "Online English" };
const UR_LOCAL: StubVoice = { lang: "ur-PK", localService: true, name: "Local Urdu" };

async function englishScamResult(page: Page) {
  await page.goto("/check");
  await page.getByRole("textbox", { name: "The message you got" }).fill(S04.text);
  await page.getByRole("button", { name: "Check this message" }).click();
  await runCloudCheck(page);
}

async function urduScamResult(page: Page) {
  await page.goto("/check?lang=ur");
  await page.getByRole("textbox", { name: "آپ کو آیا ہوا پیغام" }).fill(S04.text);
  await page.getByRole("button", { name: "یہ پیغام چیک کریں" }).click();
  await page.getByRole("button", { name: "کلاؤڈ میں Gemini سے چیک کروائیں (چھپا کر)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "چھپائی ہوئی کاپی بھیجیں" }).click();
  await expect(page.locator(".slip .tag.cloud").filter({ hasText: "کلاؤڈ، چھپا کر" })).toBeVisible({ timeout: 30_000 });
}

test.describe("Read this to me", () => {
  test.beforeEach(async ({ page }) => {
    await hideNano(page);
    await stubCloud(page, [] as CloudCall[], 200);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("English: the button reads the slip, toggles to Stop reading, and stops", async ({ page }) => {
    await stubSpeech(page, [EN_ONLINE, EN_LOCAL]);
    await englishScamResult(page);
    const slip = page.locator(".slip").filter({ has: page.locator(".stamp") }).last();
    const read = slip.getByRole("button", { name: "Read this to me" });
    await expect(read).toBeVisible();
    // A voice on this device exists: no "online voice" note.
    await expect(slip.locator(".read-note")).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: "docs/screenshots/read-aloud-web.png" });

    await read.click();
    await expect(slip.getByRole("button", { name: "Stop reading" })).toBeVisible();
    const s = await speech(page);
    const texts = s.spoken.map((x) => x.text);
    const heading = (await slip.locator("h2").innerText()).trim();
    const flags = (await slip.locator(".flags li > span").allInnerTexts()).map((x) => x.replace(/^Warning sign \d+:\s*/, "").trim());
    expect(texts.slice(0, 4)).toEqual([
      "This looks like a scam.",
      "Very likely.",
      `${labelsFor("en").categoryLabel("family_emergency")}.`,
      heading,
    ]);
    expect(texts[4]).toBe("Warning signs:");
    expect(flags.length).toBeGreaterThan(0);
    expect(texts.slice(5)).toEqual(flags.map((f, i) => `${["One", "Two", "Three", "Four", "Five", "Six"][i]}: ${f}`));
    // Local voice, slower rate; nothing in brackets; no personal data from the message read out.
    expect(s.spoken.every((x) => x.voice === "Local English" && x.rate === 0.9)).toBe(true);
    for (const t of texts) expect(t).not.toMatch(/[[\]]/);
    for (const p of S04.pii ?? []) expect(texts.join(" ")).not.toContain(p);

    const cancels = s.cancels;
    await slip.getByRole("button", { name: "Stop reading" }).click();
    await expect(read).toBeVisible();
    expect((await speech(page)).cancels).toBeGreaterThan(cancels);

    // Reading to the end toggles back by itself.
    await read.click();
    await expect(slip.getByRole("button", { name: "Stop reading" })).toBeVisible();
    await page.evaluate(() => (window as unknown as { __finishSpeech: () => void }).__finishSpeech());
    await expect(read).toBeVisible();

    // Leaving the page stops the reading.
    await read.click();
    await expect(slip.getByRole("button", { name: "Stop reading" })).toBeVisible();
    const before = (await speech(page)).cancels;
    await page.getByRole("link", { name: "History" }).first().click();
    await expect(page).toHaveURL(/\/history/);
    await expect.poll(async () => (await speech(page)).cancels).toBeGreaterThan(before);
  });

  test("only an online voice: a small note says so", async ({ page }) => {
    await stubSpeech(page, [EN_ONLINE]);
    await englishScamResult(page);
    const slip = page.locator(".slip").filter({ has: page.locator(".stamp") }).last();
    await expect(slip.locator(".read-note")).toHaveText("Uses your browser’s online voice. Names and numbers are hidden first.");
    await slip.getByRole("button", { name: "Read this to me" }).click();
    const s = await speech(page);
    expect(s.spoken[0]!.voice).toBe("Online English");
    for (const p of S04.pii ?? []) expect(s.spoken.map((x) => x.text).join(" ")).not.toContain(p);
  });

  test("Urdu with no Urdu voice: calm note, then Read in English instead", async ({ page }) => {
    await stubSpeech(page, [EN_LOCAL]);
    await urduScamResult(page);
    const slip = page.locator(".slip").filter({ has: page.locator(".stamp") }).last();
    await slip.getByRole("button", { name: "یہ مجھے پڑھ کر سنائیں" }).click();
    const note = slip.locator(".read-missing");
    await expect(note).toContainText("اس ڈیوائس پر اردو کی کوئی آواز انسٹال نہیں ہے۔");
    expect((await speech(page)).spoken).toEqual([]);
    if (SHOTS) {
      await note.scrollIntoViewIfNeeded();
      await page.screenshot({ path: "docs/screenshots/read-aloud-no-urdu-voice.png" });
    }
    await note.getByRole("button", { name: "اس کے بجائے انگریزی میں سنائیں" }).click();
    const s = await speech(page);
    expect(s.spoken[0]).toMatchObject({ text: "This looks like a scam.", voice: "Local English", lang: "en-US" });
    expect(s.spoken.map((x) => x.text)).toContain("Warning signs:");
    expect(s.spoken.map((x) => x.text).join(" ")).not.toMatch(/[؀-ۿ]/);
    await expect(slip.getByRole("button", { name: "سنانا بند کریں" })).toBeVisible();
  });

  test("Urdu with an Urdu voice: reads Urdu", async ({ page }) => {
    await stubSpeech(page, [EN_LOCAL, UR_LOCAL]);
    await urduScamResult(page);
    const slip = page.locator(".slip").filter({ has: page.locator(".stamp") }).last();
    await slip.getByRole("button", { name: "یہ مجھے پڑھ کر سنائیں" }).click();
    const s = await speech(page);
    const UR = labelsFor("ur");
    expect(s.spoken.slice(0, 2).map((x) => x.text)).toEqual(["یہ فراڈ لگتا ہے۔", `${UR.stampFor("scam", 0.93).small}۔`]);
    expect(s.spoken.map((x) => x.text)).toContain("خطرے کی نشانیاں:");
    expect(s.spoken.every((x) => x.voice === "Local Urdu" && x.lang === "ur-PK")).toBe(true);
    await expect(slip.locator(".read-missing")).toHaveCount(0);
  });

  test("no speechSynthesis: no button", async ({ page }) => {
    await stubSpeech(page, null);
    await englishScamResult(page);
    const slip = page.locator(".slip").filter({ has: page.locator(".stamp") }).last();
    await expect(slip.locator(".stamp").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Read this to me" })).toHaveCount(0);
  });
});
