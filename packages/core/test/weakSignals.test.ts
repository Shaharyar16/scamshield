// Real WhatsApp false alarm (2026-11-30): "Sir ka abhi reply aya come at 2" (group chat, saved contact) got a
// "Check first" card with "abhi" underlined as urgency. Weak signs (urgency, bank / app words, a bare OTP / PIN
// mention, "contact us at <number>") can never make a warning on their own or together; "Check first" needs a real
// risk signal (RISK_SIGNALS). Red team: 150 more safe group / family / uni chats (rt-n101..rt-n250).
import { analyzeHeuristics, stage0Verdict, RISK_SIGNALS } from "../src/heuristics.ts";
import { checkMessage, calibrateVerdict } from "../src/router.ts";
import { assert, eq, fixtures, recorder, redteam, test } from "./harness.ts";

const REPORTED = "Sir ka abhi reply aya come at 2";
const BISP = "you have won 25 thousand from BISP. Whatsapp us at 0300 0000123";

test("weak signs: the reported WhatsApp message is safe from the rules and from a sure model", async () => {
  const h = analyzeHeuristics(REPORTED);
  assert(h.signals.includes("urgency") && !h.risk, `weak only: ${h.signals.join(",")}`);
  eq(stage0Verdict(REPORTED), "safe", "rules");
  const out = await checkMessage(REPORTED, recorder({ available: true, reply: () => ({ verdict: "suspicious", confidence: 0.95, category: "other", redFlags: [{ quote: "abhi", reason: "Urgency." }], advice: "x", names: [], language: "roman_urdu" }) }).models);
  eq(out.result.verdict, "safe", "model 'Check first' at 0.95 → safe");
  eq(out.result.redFlags.length, 0, "nothing underlined");
});

test("weak signs: 'you have won 25 thousand from BISP … Whatsapp us at <number>' is a scam from the rules", () => {
  for (const t of [BISP, "Aap ne BISP se 25 hazar jeete hain. is number pe rabta karein 0311 0000482", "congratulations you have won 25 hazar from ehsaas program, call 0301 0000447"]) {
    eq(stage0Verdict(t), "scam", t);
  }
  assert(analyzeHeuristics(BISP).signals.includes("contact_number"), "contact_number");
  eq(stage0Verdict("call me at 0311 0000482 when you reach"), "safe", "a number alone is weak");
});

test("weak signs: no weak-only message is ever a warning, from rules or calibration (every fixture and red-team message)", () => {
  let weakOnly = 0;
  for (const f of [...fixtures, ...redteam]) {
    const h = analyzeHeuristics(f.text);
    if (h.risk) continue;
    weakOnly++;
    eq(stage0Verdict(f.text), "safe", `${f.id} rules`);
    for (const verdict of ["suspicious", "scam"] as const) {
      eq(calibrateVerdict({ verdict, confidence: 0.99, category: "other", redFlags: [], advice: "x" }, h).verdict, "safe", `${f.id} model ${verdict}`);
    }
  }
  assert(weakOnly > 150, `weak-only messages checked: ${weakOnly}`);
});

test("weak signs gate: red team after the false-alarm fix (0 safe→scam, 0 scam→safe, new chats all safe)", () => {
  const m = { scam: { scam: 0, suspicious: 0, safe: 0 }, safe: { scam: 0, suspicious: 0, safe: 0 } };
  const tricky: string[] = [];
  for (const f of redteam) {
    const v = stage0Verdict(f.text);
    m[f.label as "scam" | "safe"][v]++;
    if (f.label === "safe" && v !== "safe") tricky.push(f.id);
  }
  console.log(`red team (${redteam.length}): scam->scam ${m.scam.scam}, scam->check first ${m.scam.suspicious}, scam->safe ${m.scam.safe}; safe->safe ${m.safe.safe}, safe->check first ${m.safe.suspicious} (${tricky.join(" ")}), safe->scam ${m.safe.scam}`);
  eq(m.scam.safe, 0, "every red-team scam is at least Check first");
  eq(m.safe.scam, 0, "no red-team safe is a scam");
  const chats = redteam.filter((f) => f.label === "safe" && Number(f.id.slice(4)) >= 101);
  assert(chats.length === 150, `${chats.length} new chats`);
  const flagged = chats.filter((f) => stage0Verdict(f.text) !== "safe").map((f) => f.id);
  eq(flagged.join(" "), "", "new group / family / uni chats are all safe");
  for (const f of tricky) assert(analyzeHeuristics(redteam.find((x) => x.id === f)!.text).risk, `${f} warned without a real risk signal`);
});

test("weak signs: RISK_SIGNALS are all real signals", () => {
  for (const s of RISK_SIGNALS) assert(!["urgency", "impersonate_official", "verify_update", "credential_ask", "has_link", "contact_number"].includes(s), s);
});
