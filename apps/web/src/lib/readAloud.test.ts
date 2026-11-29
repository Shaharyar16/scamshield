// "Read this to me" speech wrapper with a stubbed speechSynthesis (Phase 9.2).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spokenSummary } from "@scamshield/core";
import { READ_RATE, readerOwner, speechSupported, startReading, stopReading, stopReadingFor, voiceFor, voicesReady } from "./readAloud";

interface FakeUtterance { text: string; voice?: unknown; lang?: string; rate?: number; onend?: () => void; onerror?: (e: { error: string }) => void }

class Utterance implements FakeUtterance {
  voice?: unknown;
  lang?: string;
  rate?: number;
  onend?: () => void;
  onerror?: (e: { error: string }) => void;
  constructor(public text: string) {}
}

const voice = (lang: string, localService: boolean, name = lang) => ({ lang, localService, name, voiceURI: name, default: false }) as unknown as SpeechSynthesisVoice;

let queue: FakeUtterance[];
let cancels: number;
let voices: SpeechSynthesisVoice[];
const g = globalThis as unknown as Record<string, unknown>;

beforeEach(() => {
  queue = [];
  cancels = 0;
  voices = [voice("en-US", true, "David"), voice("en-GB", false, "Google UK")];
  g.window = globalThis;
  g.SpeechSynthesisUtterance = Utterance;
  g.speechSynthesis = {
    speak: (u: FakeUtterance) => queue.push(u),
    cancel: () => {
      cancels++;
      const q = queue;
      queue = [];
      for (const u of q) u.onerror?.({ error: "interrupted" });
    },
    getVoices: () => voices,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
});

afterEach(() => {
  stopReading();
  delete g.speechSynthesis;
  delete g.SpeechSynthesisUtterance;
  delete g.window;
});

const summary = () => spokenSummary({ verdict: "scam", confidence: 0.9, category: "fake_prize", reasons: ["Asks for a code, PIN or password."] }, "en");

describe("readAloud", () => {
  it("is unsupported without speechSynthesis", () => {
    expect(speechSupported()).toBe(true);
    delete g.speechSynthesis;
    expect(speechSupported()).toBe(false);
    expect(startReading("a", summary(), voices[0]!)).toBe(false);
  });

  it("speaks one utterance per sentence with the chosen voice at rate 0.9", () => {
    const s = summary();
    const pick = voiceFor("en")!;
    expect(pick.voice).toBe(voices[0]);
    expect(pick.online).toBe(false);
    expect(startReading("a", s, pick.voice)).toBe(true);
    expect(queue.map((u) => u.text)).toEqual(s.sentences);
    expect(queue.every((u) => u.voice === voices[0] && u.lang === "en-US" && u.rate === READ_RATE)).toBe(true);
    expect(readerOwner()).toBe("a");
    // The last sentence ends the reading.
    queue[queue.length - 1]!.onend?.();
    expect(readerOwner()).toBe(null);
  });

  it("stop cancels; another reader takes over; stopReadingFor only stops its own", () => {
    startReading("a", summary(), voices[0]!);
    startReading("b", summary(), voices[0]!);
    expect(readerOwner()).toBe("b");
    stopReadingFor("a");
    expect(readerOwner()).toBe("b");
    const before = cancels;
    stopReadingFor("b");
    expect(cancels).toBe(before + 1);
    expect(readerOwner()).toBe(null);
    expect(queue).toEqual([]);
  });

  it("an interrupted old utterance does not end the new reading", () => {
    startReading("a", summary(), voices[0]!);
    const old = queue[queue.length - 1]!;
    startReading("b", summary(), voices[0]!);
    old.onend?.();
    expect(readerOwner()).toBe("b");
  });

  it("a real speech error ends the reading", () => {
    startReading("a", summary(), voices[0]!);
    queue[0]!.onerror?.({ error: "synthesis-failed" });
    expect(readerOwner()).toBe(null);
  });

  it("no Urdu voice: voiceFor('ur') is null; an online-only voice is flagged", async () => {
    expect(voiceFor("ur")).toBe(null);
    voices = [voice("ur-PK", false, "Online Urdu")];
    expect(voiceFor("ur")?.online).toBe(true);
    voices = [voice("ur-PK", true, "Uzma"), voice("ur-PK", false, "Online Urdu")];
    expect(voiceFor("ur")?.voice.name).toBe("Uzma");
    expect((await voicesReady(10)).length).toBe(2);
  });
});
