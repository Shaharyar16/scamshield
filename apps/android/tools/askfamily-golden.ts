// Writes the Kotlin parity golden for "Ask family before you pay" (packages/core/src/askFamily.ts). AskFamilyParityTest.kt
// replays every case through the Kotlin port (core AskFamily.kt) and requires a byte-identical message, so a relative
// gets the same masked summary from the Android app as from the web app and the extension, in English and in Urdu.
//
//   node --experimental-strip-types apps/android/tools/askfamily-golden.ts           (rewrite)
//   node --experimental-strip-types apps/android/tools/askfamily-golden.ts --check   (exit 1 if stale)

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ASK_FAMILY_STRINGS, ASK_FAMILY_UR_NOTES, CATEGORIES, buildAskFamilyMessage, whatsappShareUrl } from "../../../packages/core/src/index.ts";
import type { ScamCategory, UiLang, Verdict } from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../core/src/test/resources/parity/askfamily-golden.json");
const read = (f: string) => JSON.parse(readFileSync(resolve(here, "../../../packages/core/test/fixtures/", f), "utf8")) as { id: string; text: string; category?: ScamCategory }[];
const messages = [...read("messages.json"), ...read("redteam.json")];

const LANGS: UiLang[] = ["en", "ur"];
type Case = { lang: UiLang; verdict: Verdict; category: ScamCategory; text: string; names: string[]; hidden: string[]; out: { text: string; snippet: string } | null };
const cases: Case[] = [];
const add = (text: string, verdict: Verdict, category: ScamCategory, lang: UiLang, names: string[] = [], hidden: string[] = []) => {
  cases.push({ lang, verdict, category, text, names, hidden, out: buildAskFamilyMessage(text, { verdict, category }, names, lang, hidden) });
};

// 1. Every fixture and red-team message as a scam, in both languages.
for (const lang of LANGS) for (const m of messages) add(m.text, "scam", m.category ?? "other", lang);
// 2. Every verdict x category on one message with a name, a number and a link.
const sample = "Dear Ayesha Khan, your parcel is held. Pay Rs 350 to 0311 0000482 at http://tcs-pk-delivery.top/pay today";
for (const lang of LANGS) for (const verdict of ["scam", "suspicious", "safe"] as Verdict[]) for (const category of CATEGORIES) add(sample, verdict, category, lang, ["Ayesha Khan"]);
// 3. Hidden words, empty and long input.
for (const lang of LANGS) {
  add("Uncle Bashir says send the money to Meezan now", "scam", "family_emergency", lang, [], ["Meezan"]);
  add("", "suspicious", "other", lang);
  add("   ", "scam", "none", lang);
  add("word ".repeat(80), "suspicious", "fake_job", lang);
}

const shareUrls = ["a b\nc “d”", "اردو میسج", ""].map((t) => [t, whatsappShareUrl(t)]);
const golden = { strings: ASK_FAMILY_STRINGS, notes: ASK_FAMILY_UR_NOTES, cases, shareUrls };
const json = `${JSON.stringify(golden, null, 1)}\n`;
if (process.argv.includes("--check")) {
  const same = existsSync(outPath) && readFileSync(outPath, "utf8") === json;
  if (!same) {
    console.error("askfamily-golden.json is stale: node --experimental-strip-types apps/android/tools/askfamily-golden.ts");
    process.exit(1);
  }
  console.log(`askfamily-golden.json is up to date (${cases.length} cases)`);
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json);
  console.log(`wrote ${outPath} (${cases.length} cases, ${(json.length / 1024).toFixed(0)} KB)`);
}
