// Report flow (docs/features/report-flow.md): build the masked report the user previews, and the exact
// Firestore document shape firestore.rules accepts. Pure: the app adds createdAt (serverTimestamp()) and uid.

import type { CheckResult, Language, ScamCategory } from "./types.ts";
import { maskText, containsPii, looksMaskedForUpload, truncateMasked } from "./redact.ts";
import { PrivacyViolation } from "./errors.ts";
import { residualNameRisk } from "./names.ts";
import { CATEGORIES } from "./schema.ts";
import type { ReportSite } from "./labels.ts";

export type ReportCategory = Exclude<ScamCategory, "none">;

export const REPORT_MAX = 500;
export const REPORT_SITES: readonly ReportSite[] = ["whatsapp", "gmail", "sms", "web", "other"];
export const REPORT_LANGUAGES: readonly Language[] = ["en", "roman_urdu", "urdu", "other"];
/** Exactly the keys firestore.rules accepts on reports/{id} (hasOnly). */
export const REPORT_DOC_KEYS = ["category", "maskedText", "site", "language", "createdAt", "uid"] as const;

export interface ReportDraft {
  /** What the user previews: byte-for-byte what will be written. */
  maskedText: string;
  truncated: boolean;
  /** True when Firestore would reject it (7+ digits after removing spaces/dots/dashes, or an email). Disable "Share". */
  hasLongNumber: boolean;
  /** Capitalised words left that may be names the detector missed (residualNameRisk). Show them in the preview. */
  residualNames: string[];
  /** placeholder → original. Client only; never written. */
  map: Record<string, string>;
  category: ReportCategory;
  language: Language;
}

/** The report fields core builds. The app adds `createdAt: serverTimestamp()` and `uid`. */
export interface ReportFields { category: ReportCategory; maskedText: string; site: ReportSite; language: Language }

/**
 * Mask a message for sharing. `names` = CheckOutput.names plus any words the user chose to hide.
 * Throws PrivacyViolation if a known PII value survives masking.
 */
export function buildReport(text: string, names: readonly string[], result: Pick<CheckResult, "category" | "language">, hiddenWords: readonly string[] = []): ReportDraft {
  const r = maskText(text, names, hiddenWords);
  const cut = truncateMasked(r.masked, REPORT_MAX);
  if (containsPii(cut.text, r.map)) throw new PrivacyViolation("Report still contains private details; refusing to share.");
  return {
    maskedText: cut.text,
    truncated: cut.truncated,
    hasLongNumber: !looksMaskedForUpload(cut.text || "x", REPORT_MAX),
    residualNames: residualNameRisk(cut.text),
    map: r.map,
    category: result.category === "none" ? "other" : result.category,
    language: REPORT_LANGUAGES.includes(result.language) ? result.language : "other",
  };
}

export type ReportRefusal = "empty" | "has_long_number" | "too_long" | "bad_site" | "bad_category" | "bad_language";

/** Fields ready for addDoc, or why they can't be written (the same checks as the rules). */
export function toReportFields(draft: Pick<ReportDraft, "maskedText" | "category" | "language">, site: string):
  { ok: true; fields: ReportFields } | { ok: false; reason: ReportRefusal } {
  const reason = reportProblem({ ...draft, site });
  if (reason) return { ok: false, reason };
  return { ok: true, fields: { category: draft.category, maskedText: draft.maskedText, site: site as ReportSite, language: draft.language } };
}

/** First rule a report's fields break, or null. Mirrors isValidReport in firestore.rules (minus createdAt/uid). */
export function reportProblem(f: { category: unknown; maskedText: unknown; site: unknown; language: unknown }): ReportRefusal | null {
  if (typeof f.maskedText !== "string" || f.maskedText.length === 0) return "empty";
  if (f.maskedText.length > REPORT_MAX) return "too_long";
  if (!looksMaskedForUpload(f.maskedText, REPORT_MAX)) return "has_long_number";
  if (typeof f.category !== "string" || f.category === "none" || !(CATEGORIES as readonly string[]).includes(f.category)) return "bad_category";
  if (!REPORT_SITES.includes(f.site as ReportSite)) return "bad_site";
  if (!REPORT_LANGUAGES.includes(f.language as Language)) return "bad_language";
  return null;
}

/**
 * Validate a seed/report document like the rules do, plus a list of PII strings that must not appear
 * (used by the seed script with the fixtures' pii). Returns a list of problems (empty = OK).
 * `extraKeys` are allowed on top of the six rule keys (seeds carry `seed`).
 */
export function validateReportDoc(doc: Record<string, unknown>, opts: { forbidden?: readonly string[]; extraKeys?: readonly string[] } = {}): string[] {
  const problems: string[] = [];
  const allowed = new Set<string>([...REPORT_DOC_KEYS, ...(opts.extraKeys ?? [])]);
  for (const k of Object.keys(doc)) if (!allowed.has(k)) problems.push(`unexpected key ${k}`);
  for (const k of REPORT_DOC_KEYS) if (!(k in doc)) problems.push(`missing key ${k}`);
  const p = reportProblem(doc as { category: unknown; maskedText: unknown; site: unknown; language: unknown });
  if (p) problems.push(p);
  const norm = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();
  const text = typeof doc.maskedText === "string" ? norm(doc.maskedText) : "";
  for (const f of opts.forbidden ?? []) if (f && norm(f).length >= 3 && text.includes(norm(f))) problems.push(`contains forbidden "${f}"`);
  return problems;
}
