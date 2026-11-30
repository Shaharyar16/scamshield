// @vitest-environment jsdom
// Phase 9.1: Urdu language mode (strings file, RTL card, live switch, English unchanged by default).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LINK_CARD, labelsFor, linkReasonText, type CheckResult, type LinkReason } from "@scamshield/core";
import { STRINGS, t, UR_NOTES, type StringKey } from "../src/i18n/strings.ts";
import { cardMarkup, WarningCard, type CardView } from "../src/content/card.ts";
import { linkCardMarkup, linkCardCopy, linkReason, type LinkView } from "../src/content/linkCard.ts";
import { WhatsAppController } from "../src/content/whatsappController.ts";
import { settingsFrom } from "../src/lib/stats.ts";
import { emptyLines, modelFooter } from "../src/popup/state.ts";
import { welcomeHtml, type WelcomeState } from "../src/welcome/view.ts";
import { langSwitchHtml } from "../src/i18n/langSwitch.ts";
import type { CheckResponse } from "../src/lib/messages.ts";
import FIXTURE from "./fixtures/whatsapp-mock.html?raw";

const result = (verdict: CheckResult["verdict"], extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict, confidence: 0.92, category: verdict === "scam" ? "fake_prize" : "fake_payment",
  redFlags: [{ quote: "6-digit code", reason: "Nobody real asks for your login code." }],
  advice: "Don't reply.", language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1, ...extra,
});
const scamView = (extra: Partial<Extract<CardView, { kind: "verdict" }>> = {}): CardView => ({
  kind: "verdict", result: result("scam"), linksOff: true, expanded: false, opinion: { status: "idle" }, askBeforeCloud: true, cloudEnabled: true, ...extra,
});
const arabic = /[؀-ۿ]/;

describe("strings file", () => {
  it("ur has every en key, and nothing else", () => {
    const en = Object.keys(STRINGS.en).sort();
    const ur = Object.keys(STRINGS.ur).sort();
    expect(ur).toEqual(en);
    expect(en.length).toBeGreaterThan(200);
  });

  it("every Urdu string is non-empty, written in Urdu script unless it is only brand names, and keeps every {slot}", () => {
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const k of Object.keys(STRINGS.en) as StringKey[]) {
      const ur = STRINGS.ur[k];
      expect(ur.trim(), k).not.toBe("");
      expect(slots(ur), k).toEqual(slots(STRINGS.en[k]));
      expect(arabic.test(ur), `${k} should be in Urdu script: ${ur}`).toBe(true);
    }
  });

  it("notes only refer to real keys; t() falls back to English and fills slots", () => {
    for (const k of Object.keys(UR_NOTES)) expect(k in STRINGS.en, k).toBe(true);
    expect(t("en", "card.region.chat", { label: "Scam" })).toBe("ScamShield warning: Scam");
    expect(t("ur", "card.region.chat", { label: "فراڈ" })).toBe("ScamShield کی وارننگ: فراڈ");
    expect(t("xx" as "en", "card.undo")).toBe("Undo");
  });

  it("English link-check copy matches core's (no drift between the two)", () => {
    for (const risk of ["high", "check", "low"] as const) expect(linkCardCopy(risk)).toEqual(LINK_CARD[risk]);
    const ids: LinkReason[] = ["shortener", "odd_tld", "ip_host", "punycode", "mixed_script", "lookalike_brand", "digit_swap", "scam_words",
      "text_mismatch", "at_sign", "app_download", "many_subdomains", "odd_port", "no_https", "bad_url"];
    for (const id of ids) expect(linkReason({ id, detail: "x.top" })).toBe(linkReasonText({ id, detail: "x.top" }));
  });

  it("the family example headline is core's sentence", () => {
    const en = welcomeHtml({ step: 1, view: "family", family: { stage: "consent", code: "K", label: "", familyName: "Khan family" }, model: "available", downloading: false, downloadError: false, online: true, cloudWhileDownloading: true, sites: { whatsapp: true, gmail: true }, perms: { whatsapp: "granted", gmail: "granted" }, privacyUrl: "" });
    expect(en).toContain("Ammi’s laptop blocked a fake prize message at 10:42");
    const ur = welcomeHtml({ step: 1, lang: "ur", view: "family", family: { stage: "consent", code: "K", label: "", familyName: "Khan family" }, model: "available", downloading: false, downloadError: false, online: true, cloudWhileDownloading: true, sites: { whatsapp: true, gmail: true }, perms: { whatsapp: "granted", gmail: "granted" }, privacyUrl: "" });
    expect(ur).toContain(labelsFor("ur").alertHeadline("امی کا لیپ ٹاپ", "fake_prize", "blocked", "10:42 بجے"));
  });
});

describe("settings", () => {
  it("English by default; only en / ur are accepted", () => {
    expect(settingsFrom(undefined).uiLang).toBe("en");
    expect(settingsFrom({ uiLang: "ur" }).uiLang).toBe("ur");
    expect(settingsFrom({ uiLang: "fr" }).uiLang).toBe("en");
  });
});

describe("card in Urdu", () => {
  it("default markup is English and LTR (unchanged)", () => {
    const html = cardMarkup(scamView());
    expect(html).toContain('dir="ltr" lang="en"');
    expect(html).toContain('<span class="big">Scam</span>');
    expect(html).toContain("Fake prize message");
    expect(html).toContain("Real prizes never ask you to pay a fee or send a code. Don’t reply or send anything. We’ve turned off the link.");
    expect(html).toContain("Why is this a scam?");
    expect(html).toContain("Checked on this laptop");
    expect(arabic.test(html)).toBe(false);
  });

  it("renders with dir=rtl / lang=ur and the Urdu stamp from labelsFor; model text keeps its own direction", () => {
    document.body.innerHTML = "";
    const card = new WarningCard(document, "x", () => undefined);
    document.body.appendChild(card.host);
    card.setLang("ur");
    card.render(scamView({ expanded: true }));
    expect(card.host.getAttribute("dir")).toBe("rtl");
    expect(card.host.getAttribute("lang")).toBe("ur");
    const root = card._shadow;
    expect(root.querySelector(".wrap")?.getAttribute("dir")).toBe("rtl");
    expect(root.querySelector(".stamp .big")?.textContent).toBe(labelsFor("ur").verdictStamp("scam"));
    expect(root.querySelector("h3")?.textContent).toBe(labelsFor("ur").categoryLabel("fake_prize"));
    expect(root.querySelector('[data-action="explain"]')?.textContent).toBe(STRINGS.ur["card.why.scam"]);
    expect(root.querySelector(".tag.local")?.textContent).toBe(STRINGS.ur["card.tag.local"]);
    // A red-flag reason in Gemini Nano's own words and the quote are shown as returned, in their own direction.
    expect(root.querySelector('.flags [dir="auto"] .reason')?.textContent).toBe("Nobody real asks for your login code.");
    expect(root.querySelector(".flags bdi.quote")?.textContent).toBe("“6-digit code”");
  });

  it("red flags that carry a rule label are shown with core's Urdu warning sign", () => {
    const L = labelsFor("ur");
    const en = labelsFor("en");
    const r = result("scam", {
      redFlags: [
        { quote: "CNIC", reason: en.signalLabel("cnic_ask") },
        { quote: "inaam", reason: en.signalLabel("keyword:inaam") },
        { quote: "x", reason: "Model wording stays." },
      ],
    });
    const html = cardMarkup(scamView({ expanded: true, result: r }), "ur");
    expect(html).toContain(`<span class="reason">${L.signalLabel("cnic_ask")}</span>`);
    expect(html).toContain(`<span class="reason">${L.signalLabel("keyword:inaam")}</span>`);
    expect(html).toContain(`<span class="reason">Model wording stays.</span>`);
    expect(cardMarkup(scamView({ expanded: true, result: r }))).toContain(`<span class="reason">${en.signalLabel("cnic_ask")}</span>`);
  });

  it("masked chips use Urdu labels and are isolated (<bdi>) inside RTL text", () => {
    const html = cardMarkup(scamView({ expanded: true, cloudPreview: "Pay [PHONE_1] now" }), "ur");
    expect(html).toContain(`<bdi class="mask" aria-label="${labelsFor("ur").placeholderLabel("[PHONE_1]")}, ${labelsFor("ur").placeholderAria("PHONE")}">فون 1</bdi>`);
  });

  it("the host's direction follows the setting, not an RTL page", () => {
    document.documentElement.setAttribute("dir", "rtl");
    const card = new WarningCard(document, "y", () => undefined);
    card.render(scamView());
    expect(card.host.getAttribute("dir")).toBe("ltr");
    expect(card._shadow.querySelector(".wrap")?.getAttribute("dir")).toBe("ltr");
    document.documentElement.removeAttribute("dir");
  });

  it("Gmail variant and the link card translate too", () => {
    const html = cardMarkup({ ...scamView(), variant: "email" }, "ur");
    expect(html).toContain(STRINGS.ur["email.title.fake_prize"]);
    expect(html).toContain(STRINGS.ur["email.linksOff"]);
    const v: LinkView = { check: { domain: "x.top", risk: "high", reasons: [{ id: "odd_tld", detail: ".top" }], score: 0.9, source: "rules", latencyMs: 2 }, inScam: false, modelPending: false, cloud: { status: "idle" } };
    const link = linkCardMarkup(v, "guard", "ur");
    expect(link).toContain('dir="rtl" lang="ur"');
    expect(link).toContain(STRINGS.ur["link.high.title"]);
    expect(link).toContain("“.top”");
    expect(link).toContain('<p class="domain" dir="ltr">x.top</p>');
    expect(linkCardMarkup(v, "guard")).toContain(LINK_CARD.high.title);
  });
});

describe("live language switch", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
  });

  it("setting change re-renders an open card in place (no new check)", async () => {
    const check = vi.fn(async (): Promise<CheckResponse> => ({ ok: true, result: result("scam") }));
    const c = new WhatsAppController({
      doc: document, check, explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => true, debounceMs: 1, checkingDelayMs: 0,
      now: () => new Date(2026, 10, 29, 10, 45).getTime(), // the fixture chat's messages are from 10:41-10:42
      // The fixture chat is ordinary; a Remote Config keyword makes one message risky so the mocked verdict gets a card
      // (cards need a real risk signal, gateVerdict).
      extraKeywords: () => ["plan for eid"],
    });
    c.start();
    for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 2));
    const host = document.querySelector("scamshield-card") as HTMLElement;
    expect(host).toBeTruthy();
    const card = c._entry(host.getAttribute("data-ss-for")!)!.card!;
    expect(card._shadow.querySelector(".stamp .big")?.textContent).toBe("Scam");
    const calls = check.mock.calls.length;
    c.setLang("ur");
    expect(host.getAttribute("dir")).toBe("rtl");
    expect(card._shadow.querySelector(".stamp .big")?.textContent).toBe("فراڈ");
    expect(card._shadow.querySelector("h3")?.textContent).toBe(labelsFor("ur").categoryLabel("fake_prize"));
    c.setLang("en");
    expect(host.getAttribute("dir")).toBe("ltr");
    expect(card._shadow.querySelector(".stamp .big")?.textContent).toBe("Scam");
    expect(check.mock.calls.length).toBe(calls);
    c.stop();
  });
});

describe("popup and welcome", () => {
  it("English by default; Urdu when asked", () => {
    expect(modelFooter("available")).toBe("Gemini Nano ready");
    expect(modelFooter("downloading", 0.4, "ur")).toBe("Gemini Nano ڈاؤن لوڈ ہو رہا ہے، 40%");
    expect(emptyLines("u")).toContain("Try it on the practice chat");
    expect(emptyLines("u", "ur")).toContain(STRINGS.ur["popup.tryPractice"]);
    const base: WelcomeState = { step: 1, model: "available", downloading: false, downloadError: false, online: true, cloudWhileDownloading: true, sites: { whatsapp: true, gmail: true }, perms: { whatsapp: "granted", gmail: "granted" }, privacyUrl: "" };
    expect(welcomeHtml(base)).toContain("ScamShield checks your messages for scams, right on this laptop.");
    const ur = welcomeHtml({ ...base, lang: "ur" });
    expect(ur).toContain(STRINGS.ur["welcome.h1"]);
    expect(ur).toContain(`<span class="big">${labelsFor("ur").verdictStamp("scam")}</span>`);
  });

  it("the switch names each language in its own script and marks the current one", () => {
    const html = langSwitchHtml("ur");
    expect(html).toContain('aria-label="Language / زبان"');
    expect(html).toContain('data-lang="en" lang="en" dir="ltr" aria-pressed="false">English</button>');
    expect(html).toContain('data-lang="ur" lang="ur" dir="rtl" aria-pressed="true">اردو</button>');
  });
});
