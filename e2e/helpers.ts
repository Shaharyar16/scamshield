// Shared e2e helpers: hide Gemini Nano, stub every cloud model call (never spend real quota), fixture data.
import { expect, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface Fixture { id: string; text: string; pii?: string[] }
export const fixtures: Fixture[] = JSON.parse(readFileSync(resolve(process.cwd(), "packages/core/test/fixtures/messages.json"), "utf8"));
/** "Ammi, it's me Bilal… new number 0321 0000917… send Rs 35,000 to 0110 0000 4455…" */
export const S04 = fixtures.find((f) => f.id === "s04")!;
export const ALL_PII = fixtures.flatMap((f) => f.pii ?? []);
export const norm = (s: string) => s.replace(/[\s.\-]/g, "").toLowerCase();

/** Canned stage-1 verdict. Quotes are real substrings of s04 so the UI can underline them. */
export const VERDICT = {
  verdict: "scam",
  confidence: 0.93,
  category: "family_emergency",
  redFlags: [
    { quote: "this is my new number", reason: "A new number asking for money is a common trick." },
    { quote: "Don't call", reason: "They don't want you to check with the real person." },
  ],
  advice: "Call your family member on the number you already have before you send anything.",
  names: [],
  language: "en",
};

/** Canned second opinion. [PERSON_1] must be swapped back to the real name on the client only. */
export const OPINION = {
  verdict: "scam",
  confidence: 0.95,
  category: "family_emergency",
  title: "Someone is pretending to be [PERSON_1]",
  explanation: "A new number, an urgent money request and a request not to call are the usual signs of this scam.",
  steps: ["Don't send money.", "Call [PERSON_1] on the old number you already have.", "Block the new number."],
  reportTo: ["Report the number to PTA."],
};

const geminiResponse = (obj: unknown) => ({
  candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(obj) }] }, finishReason: "STOP", index: 0 }],
  usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 },
});

export interface CloudCall { url: string; body: string; kind: "verdict" | "opinion" }

/** Answer every Firebase AI / Gemini call with canned JSON, after `delayMs`. Records each request body. */
export async function stubCloud(page: Page, calls: CloudCall[], delayMs = 1500) {
  const handler = async (route: Route) => {
    const req = route.request();
    const body = req.postData() ?? "";
    if (!/:generateContent|:streamGenerateContent/.test(req.url())) return route.fulfill({ status: 404, body: "{}" });
    // Second opinions carry the second-opinion schema ("explanation", "reportTo"); stage 1 carries the verdict schema.
    const kind: CloudCall["kind"] = /"explanation"/.test(body) && /"reportTo"/.test(body) ? "opinion" : "verdict";
    calls.push({ url: req.url(), body, kind });
    await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(geminiResponse(kind === "opinion" ? OPINION : VERDICT)) });
  };
  await page.route(/firebasevertexai\.googleapis\.com/, handler);
  // The Gemini Developer API host must never be reached for real either.
  await page.route(/generativelanguage\.googleapis\.com/, handler);
}

/** Remove the Prompt API before any app script runs, so checks take the (stubbed) masked cloud path. */
export async function hideNano(page: Page) {
  await page.addInitScript(() => {
    try {
      Object.defineProperty(window, "LanguageModel", { value: undefined, configurable: true, writable: true });
    } catch {
      /* ignore */
    }
  });
}

/** From /check with s04 already checked by the quick look: ask for and confirm the masked cloud check. */
export async function runCloudCheck(page: Page) {
  await page.getByRole("button", { name: "Check with Gemini in the cloud" }).click();
  const send = page.getByRole("button", { name: /Send the masked copy|Send it/ });
  await expect(send).toBeVisible();
  await send.click();
  await expect(page.locator(".tag.cloud").filter({ hasText: /Cloud, masked/ }).first()).toBeVisible({ timeout: 30_000 });
}

/** Landing → try box with s04 → /check quick look. */
export async function startS04FromLanding(page: Page) {
  await page.goto("/");
  const tryBox = page.getByLabel("The message you got");
  await tryBox.scrollIntoViewIfNeeded();
  await tryBox.fill(S04.text);
  await page.getByRole("button", { name: "Check this message" }).click();
  await expect(page).toHaveURL(/\/check$/);
  await expect(page.getByRole("img", { name: /Verdict: Scam\. Quick check/ })).toBeVisible();
}

/**
 * A fake Gemini Nano (Prompt API) that is "available" and answers every prompt with `answer`. It records what each
 * prompt received, including whether image parts arrived decoded: the Firebase AI Logic SDK turns inlineData into an
 * ImageBitmap via fetch("data:…"), which the production CSP must allow (QA4-P0-01). Never talks to any network.
 */
export async function fakeNano(page: Page, answer: unknown) {
  await page.addInitScript((text: string) => {
    const w = window as unknown as { __nano: { prompts: number; images: number }; LanguageModel: unknown };
    w.__nano = { prompts: 0, images: 0 };
    const session = {
      async prompt(messages: Array<{ content: Array<{ type: string; value: unknown }> }>) {
        w.__nano.prompts++;
        for (const m of Array.isArray(messages) ? messages : []) {
          for (const c of Array.isArray(m?.content) ? m.content : []) if (c?.type === "image" && (c.value instanceof ImageBitmap || c.value instanceof Blob)) w.__nano.images++;
        }
        return text;
      },
      promptStreaming() {
        return new ReadableStream({ start: (c) => (c.enqueue(text), c.close()) });
      },
      append: async () => undefined,
      destroy() {},
    };
    const LanguageModel = {
      availability: async () => "available",
      create: async () => session,
      params: async () => ({ defaultTopK: 3, maxTopK: 8, defaultTemperature: 1, maxTemperature: 2 }),
    };
    Object.defineProperty(window, "LanguageModel", { value: LanguageModel, configurable: true, writable: true });
  }, JSON.stringify(answer));
}

/** The production Content-Security-Policy, read from firebase.json (so a CSP change is tested as it ships). */
export function productionCsp(): string {
  const cfg = JSON.parse(readFileSync(resolve(process.cwd(), "firebase.json"), "utf8")) as {
    hosting: { headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
  };
  const all = cfg.hosting.headers.find((h) => h.source === "**")?.headers ?? [];
  const csp = all.find((h) => h.key.toLowerCase() === "content-security-policy")?.value;
  if (!csp) throw new Error("No Content-Security-Policy in firebase.json");
  return csp;
}

/** Serve every HTML document with the production CSP header, and collect CSP violations reported by the page. */
export async function enforceProductionCsp(page: Page): Promise<string[]> {
  const csp = productionCsp();
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|violates the following/i.test(m.text())) violations.push(m.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => console.error(`Content Security Policy violation: ${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": csp } });
  });
  return violations;
}
