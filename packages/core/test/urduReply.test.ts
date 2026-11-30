// Real-world QA 2026-11-30: an Urdu-mode "Explain in detail" came back in Roman Urdu with an internal id.
import { checkMessage, secondOpinion } from "../src/router.ts";
import { secondOpinionPrompt } from "../src/prompts.ts";
import { guardUrduReply, isUrduField, URDU_REPLY_STRINGS, urduReplyUrduReview } from "../src/urduReply.ts";
import { labelsFor } from "../src/i18n.ts";
import { assert, eq, fixture, recorder, test } from "./harness.ts";

const is = <T,>(a: T, b: T) => eq(a, b, `expected ${String(b)}`);
const UR = labelsFor("ur");

test("urdu reply: the Urdu prompt asks for Urdu script only, no Roman Urdu, no ids", () => {
  const p = secondOpinionPrompt("Pay [PHONE_1] now", "scam", "account_blocked", "ur");
  assert(p.includes("ONLY in Urdu script") && p.includes("Never write Roman Urdu") && p.includes("word_with_underscores"), p);
  assert(!secondOpinionPrompt("x", "scam", "other", "en").includes("Roman Urdu"), "English prompt unchanged");
});

test("urdu reply: field check — Urdu script passes, Roman Urdu / English / ids fail", () => {
  assert(isUrduField("یہ جعلی پیغام ہے۔ اپنا PIN اور OTP کسی کو نہ بتائیں، WhatsApp پر بھی نہیں۔"), "Urdu with brand words");
  assert(isUrduField("[PERSON_1] کے نام سے آیا یہ پیغام جعلی ہے۔"), "placeholder ignored");
  assert(isUrduField("Ahmed Raza کے نام سے آیا یہ پیغام جعلی ہے۔", ["Ahmed Raza"]), "user's own name ignored");
  assert(!isUrduField("Yeh aik account_blocked scam hai. Scam karne wale bank ya mobile wallet ka naam lekar"), "Roman Urdu + id");
  assert(!isUrduField("This is a fake account blocked message."), "English");
  assert(!isUrduField("یہ fake_prize ہے"), "leftover id");
  assert(!isUrduField("   "), "empty");
});

test("urdu reply: guard replaces the bad fields with fixed Urdu, keeps the good ones", () => {
  const g = guardUrduReply({
    verdict: "scam", category: "account_blocked",
    title: "Yeh aik account_blocked scam hai.",
    explanation: "Scam karne wale bank ya mobile wallet ka naam lekar aap ko darate hain.",
    steps: ["اپنا PIN کسی کو نہ بتائیں۔", "Message delete kar dein."],
    reportTo: ["Report the number to PTA"],
  });
  is(g.title, UR.categoryLabel("account_blocked"));
  is(g.explanation, UR.nextStepFor({ verdict: "scam", category: "account_blocked" })!);
  is(g.steps.join("|"), "اپنا PIN کسی کو نہ بتائیں۔");
  is(g.reportTo.join("|"), [URDU_REPLY_STRINGS.ur.REPORT_PTA, URDU_REPLY_STRINGS.ur.REPORT_BANK].join("|"));
  is(g.replaced.join(","), "title,explanation,steps,reportTo");
  const good = guardUrduReply({ verdict: "scam", category: "fake_prize", title: "یہ جعلی انعام والا فراڈ ہے۔", explanation: "اصلی انعام کے لیے فیس نہیں مانگی جاتی۔", steps: [], reportTo: [] });
  is(good.replaced.length, 0);
  is(good.title, "یہ جعلی انعام والا فراڈ ہے۔");
  const id = guardUrduReply({ verdict: "scam", category: "fake_prize", title: "یہ fake_prize والا فراڈ ہے۔", explanation: "اصلی انعام کے لیے فیس نہیں مانگی جاتی۔", steps: [], reportTo: [] });
  is(id.title, UR.categoryLabel("fake_prize"));
  const allRoman = guardUrduReply({ verdict: "suspicious", category: "other", title: "", explanation: "x", steps: ["Pehle tasdeeq karein."], reportTo: [] });
  is(allRoman.steps.length, 0); // the fixed next step is already the explanation
  assert(isUrduField(allRoman.title) && isUrduField(allRoman.explanation), "all fixed text is Urdu");
  const safe = guardUrduReply({ verdict: "safe", category: "none", title: "Yeh normal message hai", explanation: "Koi khatra nahi", steps: ["Reply kar dein"], reportTo: [] });
  is(safe.title, UR.categoryLabel("none"));
  is(safe.explanation, URDU_REPLY_STRINGS.ur.SAFE_EXPLANATION);
  is(safe.steps.length, 0);
});

test("urdu reply: secondOpinion in Urdu mode never shows Roman Urdu or ids; English mode untouched", async () => {
  const f = fixture("s03");
  const reply = {
    verdict: "scam", confidence: 0.92, category: "account_blocked",
    title: "Yeh aik account_blocked scam hai.",
    explanation: "Scam karne wale bank ya mobile wallet ka naam lekar aap ko darate hain.",
    steps: ["PIN kisi ko na batayein.", "Bank ki app khud kholein."],
    reportTo: ["PTA ko report karein"],
  };
  const rec = recorder({ available: true, cloudReply: () => reply });
  const first = (await checkMessage(f.text, rec.models)).result;
  const ur = await secondOpinion(f.text, first, [], rec.models, { replyLang: "ur" });
  for (const s of [ur.title, ur.explanation, ...ur.steps, ...ur.reportTo]) {
    assert(isUrduField(s), `not Urdu: ${s}`);
    assert(!/[a-z]+_[a-z]+/.test(s), `id leaked: ${s}`);
  }
  const en = await secondOpinion(f.text, first, [], rec.models);
  is(en.title, reply.title);
});

test("urdu reply: Urdu review keys match English", () => {
  const r = urduReplyUrduReview();
  is(JSON.stringify(Object.keys(r.ur)), JSON.stringify(Object.keys(r.en)));
});
