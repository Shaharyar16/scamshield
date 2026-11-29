// @vitest-environment jsdom
// Phase 9.2: "Read this to me" on the warning card, with a stubbed speechSynthesis in the content-script window.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { labelsFor, spokenSummary, type CheckResult } from "@scamshield/core";
import { cardMarkup, cardSpeech, WarningCard, type CardView } from "../src/content/card.ts";
import { categoryLabelFor } from "../src/lib/labels.ts";
import { t } from "../src/i18n/strings.ts";
import { stopReading } from "../src/content/readAloud.ts";

interface U { text: string; voice?: { name: string }; lang?: string; rate?: number; onstart?: () => void; onend?: () => void; onerror?: (e: { error: string }) => void }
class Utterance {
  voice?: { name: string };
  lang?: string;
  rate?: number;
  onstart?: () => void;
  onend?: () => void;
  onerror?: (e: { error: string }) => void;
  constructor(public text: string) {}
}

const voice = (lang: string, localService: boolean, name: string) => ({ lang, localService, name, voiceURI: name, default: false });
let queue: U[];
let spoken: U[];
let cancels: number;
let voices: ReturnType<typeof voice>[];
const w = window as unknown as Record<string, unknown>;

function install() {
  queue = [];
  spoken = [];
  cancels = 0;
  w.SpeechSynthesisUtterance = Utterance;
  w.speechSynthesis = {
    speak: (u: U) => {
      queue.push(u);
      spoken.push(u);
    },
    cancel: () => {
      cancels++;
      const q = queue;
      queue = [];
      q.forEach((u) => u.onerror?.({ error: "interrupted" }));
    },
    getVoices: () => voices,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

const result = (extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict: "scam", confidence: 0.92, category: "fake_prize",
  redFlags: [{ quote: "6-digit code", reason: "Asks for a code, PIN or password." }, { quote: "today", reason: "Nobody real asks for your login code." }],
  advice: "Don't reply.", language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1, ...extra,
});
const view = (extra: Partial<Extract<CardView, { kind: "verdict" }>> = {}): CardView => ({
  kind: "verdict", result: result(), linksOff: true, expanded: true, opinion: { status: "idle" }, askBeforeCloud: true, cloudEnabled: true, ...extra,
});

const flush = () => new Promise((r) => setTimeout(r, 0));
function mount(v: CardView = view(), lang: "en" | "ur" = "en") {
  const card = new WarningCard(document, "m1", () => {});
  document.body.append(card.host);
  card.setLang(lang);
  card.render(v);
  const $ = (sel: string) => card._shadow.querySelector<HTMLElement>(sel);
  return { card, $ };
}

beforeEach(() => {
  voices = [voice("en-US", true, "Local English")];
  install();
});
afterEach(() => {
  stopReading();
  document.body.innerHTML = "";
  delete w.speechSynthesis;
  delete w.SpeechSynthesisUtterance;
});

describe("cardSpeech", () => {
  it("reads what the open card shows: stamp, title, line, warning signs, on-device advice", () => {
    const input = cardSpeech(view(), "en")!;
    const s = spokenSummary(input, "en");
    expect(s.sentences.slice(0, 3)).toEqual(["This looks like a scam.", "Very likely.", `${categoryLabelFor("en", "fake_prize")}.`]);
    expect(s.sentences[3]).toBe(`${t("en", "card.line.fake_prize")} ${t("en", "card.linksOff.one")}`);
    expect(s.sentences).toContain("Don't reply.");
    expect(s.sentences.slice(-3)).toEqual(["Warning signs:", "One: Asks for a code, PIN or password.", "Two: Nobody real asks for your login code."]);
  });

  it("Urdu: core stamp words, Urdu title and rule labels; model reasons as shown", () => {
    const s = spokenSummary(cardSpeech(view(), "ur")!, "ur");
    expect(s.sentences[0]).toBe("یہ فراڈ لگتا ہے۔");
    expect(s.sentences).toContain(`ایک: ${labelsFor("ur").signalLabel("credential_ask")}`);
    expect(s.sentences).toContain("دو: Nobody real asks for your login code.");
  });

  it("a Check first card says Check first", () => {
    const s = spokenSummary(cardSpeech(view({ result: result({ verdict: "suspicious", category: "fake_payment" }) }), "en")!, "en");
    expect(s.sentences.slice(0, 2)).toEqual(["Check first.", "Some warning signs."]);
  });
});

describe("read button on the card", () => {
  it("is in the opened card only, not while Gemini Nano is still checking, not without speechSynthesis", () => {
    expect(mount(view({ expanded: false })).$('[data-action="read"]')).toBeNull();
    expect(mount(view({ pending: true })).$('[data-action="read"]')).toBeNull();
    expect(mount().$('[data-action="read"]')?.textContent).toBe("Read this to me");
    delete w.speechSynthesis;
    expect(mount().$('[data-action="read"]')).toBeNull();
    // Pure markup without read state: no button.
    expect(cardMarkup(view())).not.toContain('data-action="read"');
  });

  it("speaks, toggles to Stop reading, stops, and toggles back at the end", async () => {
    const { $ } = mount();
    $('[data-action="read"]')!.click();
    await flush();
    expect(spoken.map((u) => u.text)).toEqual(spokenSummary(cardSpeech(view(), "en")!, "en").sentences);
    expect(spoken.every((u) => u.voice?.name === "Local English" && u.rate === 0.9 && u.lang === "en-US")).toBe(true);
    expect($('[data-action="read"]')!.textContent).toBe("Stop reading");
    const before = cancels;
    $('[data-action="read"]')!.click();
    await flush();
    expect(cancels).toBeGreaterThan(before);
    expect($('[data-action="read"]')!.textContent).toBe("Read this to me");

    $('[data-action="read"]')!.click();
    await flush();
    expect($('[data-action="read"]')!.textContent).toBe("Stop reading");
    const q = queue;
    q[q.length - 1]!.onend?.();
    expect($('[data-action="read"]')!.textContent).toBe("Read this to me");
  });

  it("keeps keyboard focus on the button when it toggles", async () => {
    const { card, $ } = mount();
    $('[data-action="read"]')!.focus();
    $('[data-action="read"]')!.click();
    await flush();
    expect((card._shadow.activeElement as HTMLElement | null)?.dataset.action).toBe("read");
  });

  it("collapsing the card or a new result stops the reading; a card that left the page stops at the next sentence", async () => {
    const { card, $ } = mount();
    $('[data-action="read"]')!.click();
    await flush();
    const before = cancels;
    card.render(view({ expanded: false }));
    expect(cancels).toBeGreaterThan(before);

    card.render(view());
    $('[data-action="read"]')!.click();
    await flush();
    card.host.remove();
    const c2 = cancels;
    queue[1]!.onstart?.();
    expect(cancels).toBeGreaterThan(c2);
  });

  it("no Urdu voice: calm note, then Read in English instead", async () => {
    const { $ } = mount(view(), "ur");
    expect($('[data-action="read"]')!.textContent).toBe(t("ur", "card.read"));
    $('[data-action="read"]')!.click();
    await flush();
    expect(spoken).toEqual([]);
    expect($(".read-missing")!.textContent).toContain(t("ur", "card.read.noUrdu"));
    $('[data-action="read-en"]')!.click();
    await flush();
    expect(spoken[0]!.text).toBe("This looks like a scam.");
    expect(spoken.map((u) => u.text).join(" ")).not.toMatch(/[؀-ۿ]/);
    expect($(".read-missing")).toBeNull();
    expect($('[data-action="read"]')!.textContent).toBe(t("ur", "card.read.stop"));
  });

  it("an Urdu voice reads Urdu; an online-only voice shows the note and masks numbers", async () => {
    voices = [voice("ur-PK", true, "Local Urdu")];
    const a = mount(view(), "ur");
    a.$('[data-action="read"]')!.click();
    await flush();
    expect(spoken[0]).toMatchObject({ text: "یہ فراڈ لگتا ہے۔", lang: "ur-PK" });
    stopReading();
    document.body.innerHTML = "";

    voices = [voice("en-GB", false, "Online English")];
    spoken = [];
    const b = mount(view({ result: result({ redFlags: [{ quote: "x", reason: "Send Rs 5,000 to 0311 0000482 now." }] }) }));
    expect(b.$(".read-note")!.textContent).toBe(t("en", "card.read.online"));
    b.$('[data-action="read"]')!.click();
    await flush();
    const text = spoken.map((u) => u.text).join(" ");
    expect(text).not.toContain("0311 0000482");
    expect(text).toContain("a number");
  });
});
