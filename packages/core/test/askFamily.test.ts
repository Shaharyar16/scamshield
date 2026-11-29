import { ASK_FAMILY_SNIPPET_MAX, ASK_FAMILY_STRINGS, askFamilyUrduReview, buildAskFamilyMessage, canAskFamily, whatsappShareUrl } from "../src/askFamily.ts";
import { CATEGORIES } from "../src/schema.ts";
import { assert, eq, fixtures, redteam, test } from "./harness.ts";

const is = <T,>(a: T, b: T) => eq(a, b, `expected ${String(b)}`);
const URDU = /[؀-ۿ]/;

test("ask family: none for safe, offered for scam and check first", () => {
  is(canAskFamily({ verdict: "safe" }), false);
  is(canAskFamily({ verdict: "scam" }), true);
  is(canAskFamily({ verdict: "suspicious" }), true);
  is(buildAskFamilyMessage("ok see you at 5", { verdict: "safe", category: "none" }, [], "en"), null);
});

test("ask family: exact English message, names and numbers hidden, link removed", () => {
  const text = "Dear Ayesha Khan, your parcel is held. Pay Rs 350 to 0311 0000482 at http://tcs-pk-delivery.top/pay today";
  const m = buildAskFamilyMessage(text, { verdict: "scam", category: "courier_fee" }, ["Ayesha Khan"], "en")!;
  const lines = m.text.split("\n");
  is(lines[0], "ScamShield says a message I got is a scam: a fake courier fee message.");
  assert(lines[1].startsWith("It says (names and numbers hidden): “"), lines[1]);
  is(lines[2], "Can you help me check it before I pay or reply?");
  assert(!m.text.includes("Ayesha"), "name leaked");
  assert(!m.text.includes("0000482"), "number leaked");
  assert(!m.text.includes("tcs-pk-delivery"), "link domain should not be shared");
  assert(m.snippet.includes("[link]"), m.snippet);
  assert(m.snippet.includes("[Person 1]"), m.snippet);
  assert(m.snippet.includes("[Phone 1]"), m.snippet);
});

test("ask family: check first wording, plain intro for other/none", () => {
  const a = buildAskFamilyMessage("Send the code please", { verdict: "suspicious", category: "fake_job" }, [], "en")!;
  is(a.text.split("\n")[0], "ScamShield says to check a message I got first. It may be a fake job offer.");
  const b = buildAskFamilyMessage("Send the code please", { verdict: "suspicious", category: "other" }, [], "en")!;
  is(b.text.split("\n")[0], ASK_FAMILY_STRINGS.en.INTRO_SUSPICIOUS_PLAIN);
  const c = buildAskFamilyMessage("Send the code please", { verdict: "scam", category: "none" }, [], "en")!;
  is(c.text.split("\n")[0], ASK_FAMILY_STRINGS.en.INTRO_SCAM_PLAIN);
});

test("ask family: Urdu message is in Urdu with Urdu chips", () => {
  const m = buildAskFamilyMessage("Ali bhai 0300 0000123 pe 5000 bhej do jaldi", { verdict: "scam", category: "family_emergency" }, ["Ali"], "ur")!;
  const lines = m.text.split("\n");
  assert(URDU.test(lines[0]) && URDU.test(lines[2]), m.text);
  assert(!m.text.includes("0000123") && !/\bAli\b/.test(m.text), m.text);
  assert(m.snippet.includes("[شخص 1]") || m.snippet.includes("[فون 1]"), m.snippet);
});

test("ask family: every category and verdict builds in both languages", () => {
  for (const lang of ["en", "ur"] as const) {
    for (const category of CATEGORIES) {
      for (const verdict of ["scam", "suspicious"] as const) {
        const m = buildAskFamilyMessage("Pay now to claim", { verdict, category }, [], lang);
        assert(m && !m.text.includes("{"), `${lang} ${verdict} ${category}: ${m?.text}`);
      }
    }
  }
});

test("ask family: snippet is cut and never leaks fixture PII (tripwire)", () => {
  for (const f of [...fixtures, ...redteam]) {
    for (const lang of ["en", "ur"] as const) {
      const m = buildAskFamilyMessage(f.text, { verdict: "scam", category: f.category ?? "other" }, [], lang)!;
      assert(m.snippet.length <= ASK_FAMILY_SNIPPET_MAX, `${f.id} snippet too long`);
      for (const p of f.pii ?? []) assert(!m.text.includes(p), `${f.id} leaked ${p}`);
      assert(!/https?:\/\//i.test(m.text), `${f.id} kept a link`);
    }
  }
});

test("ask family: WhatsApp share link has no number and encodes the text", () => {
  const u = whatsappShareUrl("a b\nc “d”");
  is(u, "https://wa.me/?text=a%20b%0Ac%20%E2%80%9Cd%E2%80%9D");
});

test("ask family: Urdu review keys match English", () => {
  const r = askFamilyUrduReview();
  is(JSON.stringify(Object.keys(r.ur)), JSON.stringify(Object.keys(r.en)));
  for (const v of Object.values(r.ur)) assert(URDU.test(v) || v.startsWith("["), v);
});
