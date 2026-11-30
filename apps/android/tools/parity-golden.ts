// Writes the Kotlin parity golden: for EVERY fixture in packages/core/test/fixtures/messages.json, what the
// TypeScript core says (stage 0, masking, link checks, prompts, and three router scenarios with fixed mock
// replies), plus stage 0, names and masking for every red-team message in packages/core/test/fixtures/redteam.json.
// The Kotlin JUnit test (ParityTest.kt) replays the same inputs and must get identical results.
//
//   node --experimental-strip-types apps/android/tools/parity-golden.ts           (rewrite the golden)
//   node --experimental-strip-types apps/android/tools/parity-golden.ts --check   (exit 1 if it is stale)
//   node apps/android/tools/check-parity.mjs                                       (same as --check)
//
// Imports packages/core/src directly (no build step). Keep this file free of TS-only runtime syntax.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeHeuristics, rulesVerdict, stage0Verdict, findLinks, domainOf, analyzeLink, detectNames, maskText, redact,
  residualNameRisk, looksMaskedForUpload, truncateMasked, containsPii, unmask,
  guardUrduReply, isUrduField, CATEGORIES,
  checkMessage, secondOpinion, shouldEscalate, rulesOnlyVerdict, stripUnverifiedContacts, tidySentence, PROMPT_VERSION, secondOpinionPrompt,
} from "../../../packages/core/src/index.ts";
import type { CheckResult, ModelAdapters } from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const fixturesPath = resolve(repo, "packages/core/test/fixtures/messages.json");
const outPath = resolve(here, "../core/src/test/resources/parity/golden.json");

interface Fixture { id: string; label: "scam" | "suspicious" | "safe"; category?: string; lang?: string; text: string; pii?: string[] }
const fixtures: Fixture[] = JSON.parse(readFileSync(fixturesPath, "utf8"));
/** RT1 red team: stage 0 and masking only (the router scenarios stay on the 120 originals). */
const redteam: Fixture[] = JSON.parse(readFileSync(resolve(repo, "packages/core/test/fixtures/redteam.json"), "utf8"));

/** Remote Config-style extra keywords, to exercise the keyword path. */
const KEYWORDS = ["lucky", "Khidmat", "parcel"];
const ZERO = () => 0;

const piiNames = (f: Fixture) => (f.pii ?? []).filter((p) => !/\d|[۰-۹]|@/.test(p));
const entries = <V>(o: Record<string, V>) => Object.entries(o);

function heur(text: string, kw: string[] = []) {
  const h = analyzeHeuristics(text, kw);
  return {
    score: h.score, signals: h.signals, needsModel: h.needsModel, risk: h.risk, script: h.script, language: h.language,
    matches: h.matches,
    candidates: (h.candidates ?? []).map((c) => ({ signal: c.signal, quote: c.quote, index: c.index, span: c.span ?? null })),
  };
}

function redaction(r: { masked: string; map: Record<string, string>; counts: Record<string, number | undefined> }) {
  return { masked: r.masked, map: entries(r.map), counts: entries(r.counts) };
}

function resultView(r: CheckResult) {
  return {
    verdict: r.verdict, confidence: r.confidence, category: r.category, redFlags: r.redFlags, advice: r.advice,
    language: r.language, source: r.source, signals: r.signals, stage: r.stage,
    sentToCloud: r.sentToCloud ?? null, reason: r.reason ?? null, calibrated: r.calibrated ?? null,
  };
}

/** A hidden word taken from the text itself (first letters-only word of 4+ characters), to exercise [HIDDEN_n]. */
function hiddenWordOf(text: string): string[] {
  const w = text.match(/\p{L}{4,}/u);
  return w ? [w[0]] : [];
}

/** Masked-path reply: quotes use placeholders, advice has an invented phone number. */
function hybridReply(f: Fixture, i: number, masked: string) {
  return {
    verdict: f.label, confidence: [0.55, 0.65, 0.75, 0.85, 0.95][i % 5], category: f.category ?? "other",
    redFlags: [
      { quote: masked.slice(0, 14).trim(), reason: "it rushes you; be careful" },
      { quote: "[PERSON_1]", reason: "Uses a name: [PERSON_1]" },
      { quote: "[PHONE_1]", reason: "" },
    ],
    advice: "Call [PERSON_1] on 0300 0000999 first; do not pay", names: [], language: f.lang ?? "en",
  };
}

/** On-device reply: verdict, confidence, category and language vary so calibration and reconciliation get exercised. */
function onDeviceReply(f: Fixture, i: number) {
  const h = analyzeHeuristics(f.text);
  const words = f.text.split(/\s+/).filter(Boolean);
  return {
    verdict: i % 3 === 0 ? "scam" : i % 3 === 1 ? "suspicious" : f.label,
    confidence: [0.5, 0.75, 0.8, 0.9, 1.5, 85][i % 6],
    category: i % 7 === 0 ? "bogus" : f.category ?? "none",
    redFlags: [
      { quote: (h.candidates?.[0]?.quote ?? "xyz").toLowerCase(), reason: "reason one; extra words" },
      { quote: words.slice(2, 4).join(" "), reason: "looks odd -" },
      { quote: "not in the message at all", reason: "x" },
      { quote: 42, reason: "bad type" },
    ],
    advice: i % 2 ? "dial *786# now or visit help-desk.example.com" : "",
    names: [...piiNames(f), "Zzyzx", "[PERSON_1]"],
    language: i % 4 === 0 ? "other" : f.lang ?? "en",
  };
}

function cloudReply(f: Fixture) {
  return {
    verdict: "scam", confidence: 95, category: f.category ?? "other",
    title: "This is a scam about [PERSON_1]",
    explanation: "They want money. Call 0311 0000123 or visit fake-help.site to (claim) it.",
    steps: ["Do not reply to [PERSON_1] ever", "Block the number 0300 0000777 today", "ok", 7],
    reportTo: i2s(f.id) % 2 ? ["Call 1234 now", "Report it at pta.gov.pk"] : ["Report the number to PTA"],
  };
}
function i2s(id: string): number { return Number(id.replace(/\D/g, "")) || 0; }

interface Rec { hybrid: string[]; cloud: string[]; onDevice: string[] }
function adapters(available: boolean, reply: string, cloud: string, rec: Rec): ModelAdapters {
  return {
    isOnDeviceAvailable: async () => available,
    runOnDevice: async (p) => { rec.onDevice.push(p); return { text: reply }; },
    runHybrid: async (p) => { rec.hybrid.push(p); return { text: reply, ranOnDevice: false }; },
    runCloud: async (p) => { rec.cloud.push(p); return { text: cloud }; },
  };
}

async function build() {
  const out: unknown[] = [];
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    const h = analyzeHeuristics(f.text);
    const mask = maskText(f.text);
    const names = piiNames(f);
    const hidden = hiddenWordOf(f.text);
    const maskNamed = maskText(f.text, names, hidden);

    // Scenario A: Nano unavailable -> masked hybrid.
    const recA: Rec = { hybrid: [], cloud: [], onDevice: [] };
    const replyA = JSON.stringify(hybridReply(f, i, mask.masked));
    // A hidden word that also sits in a link domain stays visible there (domains are kept), so the guard throws.
    const outA = await checkMessage(f.text, adapters(false, replyA, "{}", recA), { now: ZERO, extraNames: hidden }).catch((e: Error) => e);

    // Scenario B: Nano available -> on-device verdict (calibration, reconciliation, names).
    const recB: Rec = { hybrid: [], cloud: [], onDevice: [] };
    const replyB = (i % 9 === 8 ? "```json\n" : "") + JSON.stringify(onDeviceReply(f, i)) + (i % 9 === 8 ? "\n```" : "");
    const outB = await checkMessage(f.text, adapters(true, replyB, "{}", recB), { now: ZERO });

    // Scenario C: second opinion on B (masked, unmasked locally, unverified contacts stripped).
    const recC: Rec = { hybrid: [], cloud: [], onDevice: [] };
    const replyC = JSON.stringify(cloudReply(f));
    const op = await secondOpinion(f.text, outB.result, outB.names, adapters(true, "{}", replyC, recC), { now: ZERO, extraNames: hidden }).catch((e: Error) => e);

    out.push({
      id: f.id,
      text: f.text,
      heuristics: heur(f.text),
      heuristicsKw: heur(f.text, KEYWORDS),
      rules: rulesVerdict(h),
      stage0: stage0Verdict(f.text),
      rulesOnly: resultView(rulesOnlyVerdict(h, 0)),
      names: detectNames(f.text),
      mask: redaction(mask),
      maskNamed: { names, hidden, ...redaction(maskNamed) },
      redactPlain: redaction(redact(f.text)),
      residual: residualNameRisk(mask.masked),
      looksMasked: looksMaskedForUpload(mask.masked),
      containsPiiRaw: containsPii(f.text, maskNamed.map),
      containsPiiMasked: containsPii(maskNamed.masked, maskNamed.map),
      unmasked: unmask(maskNamed.masked, maskNamed.map),
      truncated: truncateMasked(mask.masked, 80),
      links: findLinks(f.text).map((l) => {
        const c = analyzeLink(l, undefined, ZERO);
        return { link: l, domain: domainOf(l), check: { domain: c.domain, risk: c.risk, reasons: c.reasons.map((r) => ({ id: r.id, detail: r.detail ?? null })), score: c.score } };
      }),
      sanitized: stripUnverifiedContacts("Call 0300 0000111 or *786# or visit help.example.com, send Rs 5,000 by 2026.", f.text),
      tidy: tidySentence(f.text.slice(0, 60)),
      scenarioHybrid: outA instanceof Error
        ? { reply: replyA, extraNames: hidden, prompts: recA.hybrid, onDeviceCalls: recA.onDevice.length, error: outA.constructor.name }
        : { reply: replyA, extraNames: hidden, prompts: recA.hybrid, onDeviceCalls: recA.onDevice.length, result: resultView(outA.result), names: outA.names },
      scenarioOnDevice: {
        reply: replyB, prompts: recB.onDevice, hybridCalls: recB.hybrid.length, result: resultView(outB.result), names: outB.names,
        escalate: shouldEscalate(outB.result), escalateLow: shouldEscalate(outB.result, { escalationThreshold: 0.95 }),
      },
      scenarioSecond: op instanceof Error ? { reply: replyC, extraNames: hidden, prompts: recC.cloud, error: op.constructor.name } : {
        reply: replyC, extraNames: hidden, prompts: recC.cloud,
        result: { verdict: op.verdict, confidence: op.confidence, category: op.category, title: op.title, explanation: op.explanation, steps: op.steps, reportTo: op.reportTo, maskedPayload: op.maskedPayload, stage: op.stage },
      },
    });
  }
  // Red team (RT1): stage 0 (with and without Remote Config keywords), the rules verdict, names and masking.
  const rt = redteam.map((f) => {
    const h = analyzeHeuristics(f.text);
    return {
      id: f.id, label: f.label, text: f.text,
      heuristics: heur(f.text), heuristicsKw: heur(f.text, KEYWORDS),
      rules: rulesVerdict(h), stage0: stage0Verdict(f.text), rulesOnly: resultView(rulesOnlyVerdict(h, 0)),
      names: detectNames(f.text), mask: redaction(maskText(f.text)),
    };
  });
  const urduPrompt = secondOpinionPrompt("Pay [PHONE_1] to [PERSON_1] now", "scam", "courier_fee", "ur");
  // Urdu reply guard (real-world QA 2026-11-30): every category x verdict x a few answer shapes.
  const SAMPLES = [
    { title: "Yeh aik account_blocked scam hai.", explanation: "Scam karne wale bank ya mobile wallet ka naam lekar darate hain.", steps: ["PIN kisi ko na batayein.", "اپنا PIN کسی کو نہ بتائیں۔"], reportTo: ["Report the number to PTA"], ignore: [] as string[] },
    { title: "یہ جعلی پیغام ہے۔", explanation: "Ahmed Raza کے نام سے آیا یہ پیغام جعلی ہے، WhatsApp پر OTP نہ بتائیں۔", steps: ["[PERSON_1] کو اُس نمبر پر فون کریں جو آپ کے پاس ہے۔"], reportTo: ["اس نمبر کی شکایت PTA کو کریں۔"], ignore: ["Ahmed Raza"] },
    { title: "", explanation: "یہ fake_prize ہے", steps: [], reportTo: [], ignore: [] as string[] },
    { title: "This is a fake message.", explanation: "Do not share your PIN.", steps: ["Delete it.", "Call your bank."], reportTo: ["Complain to FIA", "Tell your bank"], ignore: [] as string[] },
  ];
  const urduReply: object[] = [];
  for (const category of CATEGORIES) for (const verdict of ["scam", "suspicious", "safe"] as const) for (const [i, smp] of SAMPLES.entries()) {
    const { ignore, ...fields } = smp;
    urduReply.push({ sample: i, verdict, category, ignore, out: guardUrduReply({ ...fields, verdict, category }, ignore) });
  }
  const urduField = [...SAMPLES.flatMap((x) => [x.title, x.explanation, ...x.steps, ...x.reportTo]), "WhatsApp JazzCash PIN", "یہ ATM والا", "a_b ہے"].map((t) => ({ t, ok: isUrduField(t) }));
  return `{"promptVersion":${JSON.stringify(PROMPT_VERSION)},"secondOpinionPromptUr":${JSON.stringify(urduPrompt)},"urduReply":${JSON.stringify(urduReply)},"urduField":${JSON.stringify(urduField)},"keywords":${JSON.stringify(KEYWORDS)},"fixtures":[\n${out.map((e) => JSON.stringify(e)).join(",\n")}\n],"redteam":[\n${rt.map((e) => JSON.stringify(e)).join(",\n")}\n]}\n`;
}

const text = await build();
if (process.argv.includes("--check")) {
  let current = "";
  try { current = readFileSync(outPath, "utf8"); } catch { /* missing */ }
  if (current !== text) {
    console.error(`Parity golden is stale: ${outPath}\nRegenerate: node --experimental-strip-types apps/android/tools/parity-golden.ts`);
    process.exit(1);
  }
  console.log(`Parity golden is current (${fixtures.length} fixtures, ${redteam.length} red-team messages).`);
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, text);
  console.log(`Wrote ${outPath} (${fixtures.length} fixtures, ${redteam.length} red-team messages).`);
}
