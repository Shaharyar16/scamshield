import { PRACTICE_BANK, PRACTICE_SCAM_CATEGORIES, validatePracticeItem, planRound, pickBankItem, generatePracticeItem, practicePrompt, seededRng, summarizeRound, feedbackHeading, updatePracticeStats, isCorrect, type PracticeItem } from "../src/practice.ts";
import type { ModelAdapters } from "../src/types.ts";
import { fixtures } from "./harness.ts";
import { assert, eq, test } from "./harness.ts";

test("practice bank: >= 24 items, every one valid, all 8 scam categories, >= 10 safe, not copied from fixtures", () => {
  assert(PRACTICE_BANK.length >= 24, `bank has ${PRACTICE_BANK.length}`);
  for (const item of PRACTICE_BANK) {
    const v = validatePracticeItem(item, item.kind, item.category, item.id, "bank");
    assert(v !== null, `${item.id} fails its own validator`);
    eq(v!.redFlags.length, item.redFlags.length, `${item.id}: every flag quote is in the text`);
    eq(item.origin, "bank", `${item.id} origin`);
  }
  for (const c of PRACTICE_SCAM_CATEGORIES) assert(PRACTICE_BANK.some((i) => i.kind === "scam" && i.category === c), `no bank item for ${c}`);
  assert(PRACTICE_BANK.filter((i) => i.kind === "scam").length >= 14, "14+ scam");
  assert(PRACTICE_BANK.filter((i) => i.kind === "safe").length >= 10, "10+ safe");
  eq(new Set(PRACTICE_BANK.map((i) => i.id)).size, PRACTICE_BANK.length, "unique ids");
  for (const i of PRACTICE_BANK) assert(!fixtures.some((f) => f.text === i.text), `${i.id} copies a fixture`);
  assert(PRACTICE_BANK.some((i) => /\b(hai|karein|bhej|aap)\b/i.test(i.text)), "has Roman Urdu");
});

test("practice validator rejects the spec's bad cases", () => {
  const ok = { sender: "+92 311 0000482", text: "Send your CNIC now to claim the Rs 5,000 prize today.", redFlags: [{ quote: "Send your CNIC", reason: "Never share it." }], whySafe: [], tip: "Delete it." };
  assert(validatePracticeItem(ok, "scam", "fake_prize") !== null, "baseline valid");
  eq(validatePracticeItem({ ...ok, text: "call 03111234567 now to claim your big prize" }, "scam", "fake_prize"), null, "7+ digits without 0000");
  eq(validatePracticeItem({ ...ok, redFlags: [{ quote: "not in text", reason: "x" }] }, "scam", "fake_prize"), null, "flag quote not in text");
  eq(validatePracticeItem({ ...ok, whySafe: ["fine"] }, "safe", "none"), null, "safe with flags");
  eq(validatePracticeItem({ ...ok, redFlags: [], whySafe: [] }, "safe", "none"), null, "safe without whySafe");
  eq(validatePracticeItem({ ...ok, text: "x".repeat(400) }, "scam", "fake_prize"), null, "400 chars");
  eq(validatePracticeItem({ ...ok, text: "Claim at https://prize.example now, send your CNIC" }, "scam", "fake_prize"), null, "http link");
  eq(validatePracticeItem({ ...ok, text: "Send your CNIC to win@prize.example today please" }, "scam", "fake_prize"), null, "email");
  eq(validatePracticeItem({ ...ok, tip: "word ".repeat(26) }, "scam", "fake_prize"), null, "tip too long");
  eq(validatePracticeItem({ ...ok, sender: "+92 311 1234567" }, "scam", "fake_prize"), null, "real-looking sender number");
  eq(validatePracticeItem("junk", "scam", "fake_prize"), null, "not an object");
  const five = { ...ok, redFlags: Array.from({ length: 5 }, () => ({ quote: "CNIC", reason: "r" })) };
  eq(validatePracticeItem(five, "scam", "fake_prize")!.redFlags.length, 4, "max 4 flags");
});

test("planRound: 100 seeded rngs → 10 slots, 5–7 scam, >= 5 distinct categories", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const r = planRound(seededRng(seed));
    eq(r.length, 10, `seed ${seed} length`);
    const scams = r.filter((s) => s.kind === "scam");
    assert(scams.length >= 5 && scams.length <= 7, `seed ${seed}: ${scams.length} scams`);
    assert(new Set(scams.map((s) => s.category)).size >= 5, `seed ${seed}: categories`);
    assert(r.filter((s) => s.kind === "safe").every((s) => s.category === "none"), "safe slots are none");
  }
});

test("pickBankItem: a whole round from the bank never repeats an item", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const rng = seededRng(seed);
    const used = new Set<string>();
    const items = planRound(rng).map((slot) => {
      const it = pickBankItem(slot, used, rng);
      eq(it.kind, slot.kind, "kind matches");
      if (slot.kind === "scam") eq(it.category, slot.category, "category matches");
      return it;
    });
    eq(new Set(items.map((i) => i.id)).size, 10, `seed ${seed}: no repeats`);
  }
});

function mockModels(opts: { available: boolean; reply?: () => string; throws?: boolean; hang?: boolean }) {
  const calls = { onDevice: 0, prompts: [] as string[] };
  const models = {
    isOnDeviceAvailable: async () => opts.available,
    runOnDevice: async (p: string) => {
      calls.onDevice++; calls.prompts.push(p);
      if (opts.throws) throw new Error("crashed");
      if (opts.hang) return new Promise<{ text: string }>(() => {});
      return { text: opts.reply ? opts.reply() : "{}" };
    },
    runHybrid: async () => { throw new Error("runHybrid must not be called"); },
    runCloud: async () => { throw new Error("runCloud must not be called"); },
  } satisfies ModelAdapters;
  return { models, calls };
}

test("generatePracticeItem: valid on-device output is used; invalid twice → bank", async () => {
  const good = JSON.stringify({ sender: "+92 300 0000123", text: "Mubarak! You won Rs 10,000. Send the code we sent you to claim it.", redFlags: [{ quote: "Send the code", reason: "Never share codes." }], whySafe: [], tip: "Delete it." });
  const m = mockModels({ available: true, reply: () => good });
  const item = await generatePracticeItem({ kind: "scam", category: "fake_prize" }, m.models, new Set(), seededRng(1), { now: () => 1700000000000 });
  eq(item.origin, "on-device", "generated");
  assert(item.id.startsWith("gen-"), item.id);
  assert(m.calls.prompts[0].includes('"fake_prize"'), "prompt names the category");
  const bad = mockModels({ available: true, reply: () => "not json" });
  const fb = await generatePracticeItem({ kind: "scam", category: "courier_fee" }, bad.models, new Set(), seededRng(2));
  eq(fb.origin, "bank", "fallback"); eq(fb.category, "courier_fee", "same category"); eq(bad.calls.onDevice, 2, "tried twice");
});

test("generatePracticeItem: unavailable, throwing or hanging Nano → bank", async () => {
  for (const o of [{ available: false }, { available: true, throws: true }, { available: true, hang: true }]) {
    const m = mockModels(o);
    const it = await generatePracticeItem({ kind: "safe", category: "none" }, m.models, new Set(), seededRng(3), { timeoutMs: 20 });
    eq(it.origin, "bank", JSON.stringify(o)); eq(it.kind, "safe", "kind");
  }
});

test("practice privacy: 20 items with Nano available and unavailable never call runHybrid/runCloud", async () => {
  const good = JSON.stringify({ sender: "Friend", text: "Are we still meeting at the park at 5 today?", redFlags: [], whySafe: ["A normal plan."], tip: "Normal messages are fine." });
  for (const available of [true, false]) {
    const m = mockModels({ available, reply: () => good });
    const used = new Set<string>();
    for (let i = 0; i < 20; i++) await generatePracticeItem(i % 2 ? { kind: "safe", category: "none" } : { kind: "scam", category: "investment" }, m.models, used, seededRng(i));
  }
});

test("practicePrompt: JSON prompt for both kinds", () => {
  const s = practicePrompt("scam", "fake_prize", "a government payout");
  assert(s.includes("SCAM message") && s.includes("a government payout") && s.includes("0000") && s.includes("Return only JSON."), "scam prompt");
  assert(s.includes('you "won" or were "approved"'), "category description from the guide");
  const n = practicePrompt("safe", "none", "a class group notice");
  assert(n.includes("ordinary, harmless") && n.includes("redFlags: empty list"), "safe prompt");
});

test("scoring: summary lines, headings, best score", () => {
  const scam = PRACTICE_BANK.find((i) => i.kind === "scam")!;
  const safe = PRACTICE_BANK.find((i) => i.kind === "safe")!;
  const answers = (right: number) => Array.from({ length: 10 }, (_, i) => ({ item: scam as PracticeItem, answer: i < right ? "scam" as const : "safe" as const }));
  eq(summarizeRound(answers(9)).encouragement, "Well done. You're hard to fool.", "9");
  eq(summarizeRound(answers(7)).encouragement, "Good work. Look again at the ones you missed.", "7");
  eq(summarizeRound(answers(5)).encouragement, "Scammers are clever. Practising again really helps.", "5");
  const s8 = summarizeRound(answers(8));
  eq(s8.headline, "8 out of 10", "headline"); eq(s8.sentence, "You spotted 8 of 10 messages correctly.", "sentence"); eq(s8.misses.length, 2, "misses");
  eq(feedbackHeading(scam, "scam"), "You got it right.", "right");
  eq(feedbackHeading(scam, "safe"), "Not quite. This one was a scam.", "wrong scam");
  eq(feedbackHeading(safe, "scam"), "Not quite. This one was normal.", "wrong safe");
  assert(isCorrect(safe, "safe"), "isCorrect");
  const st = updatePracticeStats({ bestScore: 8, roundsPlayed: 2 }, 6, 123);
  assert(st.bestScore === 8 && st.roundsPlayed === 3 && st.lastPlayedAt === 123, JSON.stringify(st));
  eq(updatePracticeStats(null, 7, 1).bestScore, 7, "first round");
});
