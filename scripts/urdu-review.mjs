// Writes docs/URDU_REVIEW.md: every Urdu string in ScamShield next to its English source, as tables a native
// speaker can review in one go.
//
//   node --experimental-strip-types scripts/urdu-review.mjs          (write the file)
//   node --experimental-strip-types scripts/urdu-review.mjs --check  (exit 1 if the file is out of date)
//
// Adding a surface: append one entry to SOURCES. Supported kinds:
//   "ts"       A TypeScript/JS module. `load(mod)` returns { en, ur, notes? }: two objects with the same keys
//              (nested objects become "a.b" keys; strings only). Imported with --experimental-strip-types, so
//              the module and its imports must be plain-TS (no enums, no path aliases, ".ts" import suffixes).
//              Suggested shape for apps: `export const STRINGS = { en: {...}, ur: {...} }` in one strings file.
//   "json"     A JSON file shaped { "en": {...}, "ur": {...}, "notes"?: {...} }.
//   "chrome"   Chrome extension _locales: `file` is _locales/ur/messages.json, `enFile` _locales/en/messages.json
//              ({ key: { message, description? } }; description becomes the note).
//   "android"  Android resources: `file` is res/values-ur/strings.xml, `enFile` res/values/strings.xml.
//              <string name="..."> and <string-array> items are read; translatable="false" strings are skipped.
// A source whose file does not exist yet is listed under "Not added yet" instead of failing.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = "docs/URDU_REVIEW.md";

/** @type {Array<{surface: string, file: string, kind: "ts"|"json"|"chrome"|"android"|"kotlin", enFile?: string, load?: (mod: any) => {en: object, ur: object, notes?: Record<string,string>}}>} */
const SOURCES = [
  {
    surface: "Shared (core): verdicts, advice, warning signs",
    file: "packages/core/src/i18n.ts",
    kind: "ts",
    load: (m) => ({ en: m.CORE_STRINGS.en, ur: m.CORE_STRINGS.ur, notes: m.UR_NOTES }),
  },
  {
    surface: "Shared (core): Spot the scam practice messages",
    file: "packages/core/src/practice.ur.ts",
    kind: "ts",
    load: (m) => m.practiceUrduReview(),
  },
  // Examples for the other surfaces (uncomment / adjust the path when the file exists):
{ surface: "Web app", file: "apps/web/src/i18n/strings.ts", kind: "ts", load: (m) => ({ en: m.STRINGS.en, ur: m.STRINGS.ur, notes: m.UR_NOTES }) },
  { surface: "Shared (core): Read this to me", file: "packages/core/src/spoken.ts", kind: "ts", load: (m) => m.spokenUrduReview() },
  { surface: "Shared (core): Ask family before you pay", file: "packages/core/src/askFamily.ts", kind: "ts", load: (m) => m.askFamilyUrduReview() },
  { surface: "Shared (core): Scam-wave banner", file: "packages/core/src/scamWave.ts", kind: "ts", load: (m) => m.scamWaveUrduReview() },
  { surface: "Shared (core): Urdu second-opinion fallback", file: "packages/core/src/urduReply.ts", kind: "ts", load: (m) => m.urduReplyUrduReview() },
  { surface: "Chrome extension", file: "apps/extension/src/i18n/strings.ts", kind: "ts", load: (m) => ({ en: m.STRINGS.en, ur: m.STRINGS.ur, notes: m.UR_NOTES }) },
  { surface: "Android app", file: "apps/android/app/src/main/kotlin/com/scamshield/app/i18n/Strings.kt", kind: "kotlin" },
];

// ---------------------------------------------------------------------------------------------

/** { a: { b: "x" } } → [["a.b", "x"]] (strings only, arrays as a.0, a.1). */
function flatten(o, prefix = "", out = new Map()) {
  for (const [k, v] of Object.entries(o ?? {})) {
    if (typeof v === "string") out.set(prefix + k, v);
    else if (v && typeof v === "object") flatten(v, `${prefix}${k}.`, out);
  }
  return out;
}

function decodeXml(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, " ")
    .replace(/^"([\s\S]*)"$/, "$1")
    .trim();
}

/** Minimal strings.xml reader: <string name>, <string-array name><item>. Returns { strings: Map, notes: Map }. */
function readAndroidXml(path) {
  const xml = readFileSync(path, "utf8");
  const strings = new Map();
  const notes = new Map();
  let lastComment = "";
  const re = /<!--([\s\S]*?)-->|<string\s+([^>]*?)>([\s\S]*?)<\/string>|<string-array\s+([^>]*?)>([\s\S]*?)<\/string-array>/g;
  for (const m of xml.matchAll(re)) {
    if (m[1] !== undefined) { lastComment = m[1].trim(); continue; }
    const attrs = m[2] ?? m[4];
    const name = attrs.match(/name="([^"]+)"/)?.[1];
    if (!name || /translatable="false"/.test(attrs)) { lastComment = ""; continue; }
    if (m[3] !== undefined) strings.set(name, decodeXml(m[3]));
    else [...m[5].matchAll(/<item>([\s\S]*?)<\/item>/g)].forEach((it, i) => strings.set(`${name}.${i}`, decodeXml(it[1])));
    if (lastComment) notes.set(name, lastComment);
    lastComment = "";
  }
  return { strings, notes };
}

async function loadSource(src) {
  const abs = resolve(root, src.file);
  if (!existsSync(abs) || (src.enFile && !existsSync(resolve(root, src.enFile)))) return null;
  if (src.kind === "ts") {
    const r = src.load(await import(pathToFileURL(abs).href));
    return { en: flatten(r.en), ur: flatten(r.ur), notes: new Map(Object.entries(r.notes ?? {})) };
  }
  if (src.kind === "json") {
    const j = JSON.parse(readFileSync(abs, "utf8"));
    return { en: flatten(j.en), ur: flatten(j.ur), notes: new Map(Object.entries(j.notes ?? {})) };
  }
  if (src.kind === "chrome") {
    const ur = JSON.parse(readFileSync(abs, "utf8"));
    const en = JSON.parse(readFileSync(resolve(root, src.enFile), "utf8"));
    const pick = (o) => new Map(Object.entries(o).map(([k, v]) => [k, v.message ?? ""]));
    const notes = new Map(Object.entries(en).filter(([, v]) => v.description).map(([k, v]) => [k, v.description]));
    return { en: pick(en), ur: pick(ur), notes };
  }
  if (src.kind === "kotlin") {
    // apps/android/.../i18n/Strings.kt: `val EN = linkedMapOf(` … `)` blocks, one `"key" to "text",` per line.
    const text = readFileSync(abs, "utf8");
    const block = (name) => {
      const start = text.search(new RegExp(`val ${name}\\b[^=\\n]*=\\s*linkedMapOf\\(`));
      const m = new Map();
      if (start < 0) return m;
      for (const line of text.slice(start).split(/\r?\n/).slice(1)) {
        if (/^\s*\)/.test(line)) break;
        const r = /^\s+"([^"]+)" to "((?:[^"\\]|\\.)*)",?\s*$/.exec(line);
        if (r) m.set(r[1], JSON.parse('"' + r[2].replace(/\\\$/g, "$") + '"'));
      }
      return m;
    };
    return { en: block("EN"), ur: block("UR"), notes: block("UR_NOTES") };
  }
  if (src.kind === "android") {
    const ur = readAndroidXml(abs);
    const en = readAndroidXml(resolve(root, src.enFile));
    return { en: en.strings, ur: ur.strings, notes: en.notes };
  }
  throw new Error(`Unknown source kind ${src.kind} for ${src.file}`);
}

const cell = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();

// PRIORITY: the strings people actually see in the main flow and the demo video, reviewed first.
// Each entry picks keys from one source file by pattern; `max` caps a group.
const CORE = "packages/core/src/i18n.ts";
const SPOKEN = "packages/core/src/spoken.ts";
const ASKFAM = "packages/core/src/askFamily.ts";
const WAVE = "packages/core/src/scamWave.ts";
const WEB = "apps/web/src/i18n/strings.ts";
const EXT = "apps/extension/src/i18n/strings.ts";
const AND = "apps/android/app/src/main/kotlin/com/scamshield/app/i18n/Strings.kt";
const PRIORITY = [
  { screen: "Verdict stamp and its small line (all three apps)", file: CORE, match: /^(VERDICT_STAMP|STAMP_SMALL|CONFIDENCE)\./ },
  { screen: "Kind of scam, under the stamp (all three apps)", file: CORE, match: /^CATEGORY_LABEL\./ },
  { screen: "The one next step (all three apps)", file: CORE, match: /^(DEFAULT_NEXT_STEP|NEXT_STEP_BY_CATEGORY|NEXT_STEP)\./ },
  { screen: "Warning signs, numbered under the message (all three apps)", file: CORE, match: /^SIGNAL_LABEL\./ },
  { screen: "Read this to me: what is spoken", file: SPOKEN, match: /./, max: 12 },
  { screen: "Ask family before you pay (all three apps)", file: ASKFAM, match: /./ },
  { screen: "Scam-wave banner (all three apps)", file: WAVE, match: /^(TITLE|BODY_COUNT|BODY_CONFIG)$/ },
  { screen: "Web: Check a message (buttons, tags, result)", file: WEB, match: /^(check\.(h1|submit|askCloud|another)|result\.(explain|isScam|notScam)|read\.(button|stop|noUrdu|inEnglish)|source\.(onDevice|cloud|rules)|slip\.(warningSigns|whatToDo)|quick\.(scam|suspicious|safe))$/ },
  { screen: "Web: Send a masked copy? (consent) and the privacy promise", file: WEB, match: /^(confirm\.(title|body|wouldBeSent|send|dontSend)|pcol\.(stayTitle|askTitle|neverTitle)|explain\.(stayed|sent))$/ },
  { screen: "Web: landing page first screen", file: WEB, match: /^landing\.(h1|lede|ctaExtension|androidButton)$/ },
  { screen: "Chrome extension: warning card in WhatsApp Web / Gmail", file: EXT, match: /^card\.(line\.|why\.|notScamBtn\.|tag\.(local|cloud|rules)|ask\.yes|read$|read\.stop|flagsHeading)/ },
  { screen: "Chrome extension: popup", file: EXT, match: /^popup\./, max: 8 },
  { screen: "Android: scam warning notifications", file: AND, match: /^(warn\.(publicTitle|tap|[a-z_]+\.(scam|text)|default\.(scam|scamText))$|sample\.(titlePrefix|label|button))/ },
  { screen: "Android: Check screen and consent", file: AND, match: /^(consent\.|stamp\.|tag\.)/, max: 12 },
];

function renderPriority(loaded) {
  const byFile = new Map(loaded.map((l) => [l.src.file, l]));
  const out = [
    "## PRIORITY — review these first",
    "",
    "These are the strings people see in the main flow and in the demo video: the verdict stamp and its small line, the kind of scam, the one next step, the warning signs, the main buttons (Check, Explain in detail, Read this to me), the consent and privacy one-liners, the Android notifications, and the extension popup and chat card.",
    "",
    "- **Please prefer everyday spoken Urdu** over formal or bookish words, e.g. \"میسج\" where people say that rather than \"پیغام\".",
    "- **Keep the words people already say in English:** WhatsApp, link, OTP, CNIC, JazzCash, SMS, PIN, app.",
    "- Write corrections in the notes column, or as `key: better Urdu` at the end of the file.",
    "",
  ];
  let n = 0;
  for (const g of PRIORITY) {
    const l = byFile.get(g.file);
    if (!l) continue;
    let rows = l.rows.filter((r) => g.match.test(r.key));
    if (g.max) rows = rows.slice(0, g.max);
    if (!rows.length) continue;
    n += rows.length;
    out.push(`### ${g.screen}`, "", `Source: \`${g.file}\``, "", "| English | اردو | screen | key | notes |", "|---|---|---|---|---|");
    for (const r of rows) out.push(`| ${cell(r.en)} | ${r.ur ? cell(r.ur) : "**MISSING**"} | ${cell(g.screen.replace(/\s*\(.*\)$/, "").split(": ")[0])} | \`${cell(r.key)}\` | ${cell(r.note)} |`);
    out.push("");
  }
  out.splice(2, 0, `**${n} priority strings.** Everything after this section is secondary.`, "");
  out.push("---", "", "# Secondary (everything else)", "");
  return { lines: out, count: n };
}

function render(loaded, missing) {
  const total = loaded.reduce((n, l) => n + l.rows.length, 0);
  const lines = [
    "# Urdu strings for review",
    "",
    "_Generated by `node --experimental-strip-types scripts/urdu-review.mjs`. Do not edit the tables by hand: they are rebuilt from the source files._",
    "",
    "## How to review",
    "",
    "Every Urdu text ScamShield shows is below, next to the English it translates, grouped by surface and file.",
    "",
    "- **Quick way:** write your correction or comment in the **notes** column of any row (or just list `key: better Urdu` at the end of this file) and hand the file back. A developer copies the fixes into the source files.",
    "- **Direct way:** edit the Urdu in the source file named above each table (find the row's key there), then run the command above to rebuild this file.",
    "- What we are aiming for: everyday Pakistani Urdu an older relative understands at a glance; calm, plain, not literal machine translation. Brand and official names stay in Latin script (ScamShield, Gemini, Gemini Nano, WhatsApp, Gmail, BISP, CNIC, PTA, PIN, SMS, IBAN). Digits stay 0-9.",
    "- Please do not add facts that are not in the English (helpline numbers, statistics).",
    "- `{word}`, `{time}`, `{label}` and similar are slots the app fills in; keep them, but move them wherever Urdu word order needs them. Mask tokens like `[PERSON_1]` never change; only their display label (شخص 1) does.",
    "- Right-to-left layout and the Urdu font are handled separately in each app; this file is only about the words. Tables here may show the Urdu column left-aligned; that is normal.",
    "- Model prompts and the AI's own answers are not translated, so they are not listed.",
    "",
    `**${total} Urdu strings** across ${loaded.length} file${loaded.length === 1 ? "" : "s"}.`,
    "",
  ];
  lines.push(...renderPriority(loaded).lines);
  let surface = "";
  for (const l of loaded) {
    if (l.src.surface !== surface) {
      surface = l.src.surface;
      lines.push(`## ${surface}`, "");
    }
    lines.push(`### \`${l.src.file}\``, "");
    if (l.src.enFile) lines.push(`English source: \`${l.src.enFile}\``, "");
    const problems = l.rows.filter((r) => !r.ur).length + l.extra.length;
    if (problems) lines.push(`**${l.rows.filter((r) => !r.ur).length} missing Urdu, ${l.extra.length} Urdu keys with no English.**`, "");
    let group = null;
    for (const r of l.rows) {
      const g = r.key.includes(".") ? r.key.slice(0, r.key.indexOf(".")) : "";
      if (g !== group) {
        if (group !== null) lines.push("");
        group = g;
        if (g) lines.push(`#### ${g}`, "");
        lines.push("| key | English | اردو | notes |", "|---|---|---|---|");
      }
      lines.push(`| \`${cell(r.key)}\` | ${cell(r.en)} | ${r.ur ? cell(r.ur) : "**MISSING**"} | ${cell(r.note)} |`);
    }
    if (l.extra.length) lines.push("", `Urdu keys with no English (probably stale): ${l.extra.map((k) => `\`${k}\``).join(", ")}`);
    lines.push("");
  }
  if (missing.length) {
    lines.push("## Not added yet", "", ...missing.map((s) => `- ${s.surface}: \`${s.file}\``), "");
  }
  return lines.join("\n");
}

const loaded = [];
const missing = [];
for (const src of SOURCES) {
  const data = await loadSource(src);
  if (!data) { missing.push(src); continue; }
  const rows = [...data.en].map(([key, en]) => ({ key, en, ur: data.ur.get(key) ?? "", note: data.notes.get(key) ?? "" }));
  const extra = [...data.ur.keys()].filter((k) => !data.en.has(k));
  loaded.push({ src, rows, extra });
}

const md = render(loaded, missing);
const outPath = resolve(root, OUT);
if (process.argv.includes("--check")) {
  const current = existsSync(outPath) ? readFileSync(outPath, "utf8") : "";
  if (current !== md) {
    console.error(`${OUT} is out of date. Run: node --experimental-strip-types scripts/urdu-review.mjs`);
    process.exit(1);
  }
  console.log(`${OUT} is up to date.`);
} else {
  writeFileSync(outPath, md, "utf8");
  const total = loaded.reduce((n, l) => n + l.rows.length, 0);
  const holes = loaded.reduce((n, l) => n + l.rows.filter((r) => !r.ur).length, 0);
  console.log(`Wrote ${OUT}: ${total} strings from ${loaded.length} file(s)${holes ? `, ${holes} missing Urdu` : ""}${missing.length ? `; ${missing.length} source(s) not added yet` : ""}.`);
}
