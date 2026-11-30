import { verdictPrompt, secondOpinionPrompt, warmupPrompt, CATEGORY_GUIDE, PROMPT_VERSION } from "../src/prompts.ts";
import { CATEGORIES } from "../src/schema.ts";
import { assert, eq, test } from "./harness.ts";

test("prompts: verdict prompt is short (Nano re-reads it every call)", () => {
  const p = verdictPrompt("", []);
  assert(p.length < 1300, `verdict prompt template is ${p.length} chars`);
  assert(PROMPT_VERSION === "v7", "bump PROMPT_VERSION when prompts change");
});

test("prompts: every category has a one-line definition; prize comes before account_blocked", () => {
  const lines = CATEGORY_GUIDE.split("\n");
  for (const c of CATEGORIES) assert(lines.some((l) => l.startsWith(`${c}:`)), `no definition for ${c}`);
  assert(lines.findIndex((l) => l.startsWith("fake_prize:")) < lines.findIndex((l) => l.startsWith("account_blocked:")), "order");
  assert(/approved/.test(lines.find((l) => l.startsWith("fake_prize:"))!), "BISP 'approved, pay a fee' is a prize scam");
  assert(verdictPrompt("x", []).includes(CATEGORY_GUIDE), "verdict prompt includes the guide");
  assert(secondOpinionPrompt("x", "scam", "other").includes(CATEGORY_GUIDE), "second opinion includes the guide");
});

test("prompts: message and signals are embedded; warmup prompt is tiny and has no user data", () => {
  const p = verdictPrompt("hello [PHONE_1]", ["urgency", "prize"]);
  assert(p.includes('"""\nhello [PHONE_1]\n"""'), "message block");
  assert(p.includes("urgency, prize"), "signals");
  assert(warmupPrompt.length < 60, "warmup is tiny");
});

test("second opinion: replies in the UI language (QA8B-P2-09)", () => {
  const en = secondOpinionPrompt("Pay [PHONE_1] now", "scam", "courier_fee");
  const ur = secondOpinionPrompt("Pay [PHONE_1] now", "scam", "courier_fee", "ur");
  assert(en.includes("Then explain in plain English, for an older parent:"), "en default");
  assert(ur.includes("simple everyday Urdu") && !ur.includes("in plain English"), "ur");
  eq(en, secondOpinionPrompt("Pay [PHONE_1] now", "scam", "courier_fee", "en"), "explicit en is the default");
});
