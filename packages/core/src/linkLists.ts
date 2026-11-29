// Link lists shared by heuristics.ts (stage 0) and links.ts (link check). Kept apart so the two can import
// each other's helpers without a cycle. Re-exported from heuristics.ts.

/** Top-level domains often used by scam sites. */
export const SUSPICIOUS_TLDS: readonly string[] = [".top", ".xyz", ".site", ".click", ".info", ".live", ".buzz", ".online", ".shop", ".icu", ".cyou", ".rest", ".monster"];
/** URL shorteners (hide the real destination). */
export const SHORTENERS: readonly string[] = ["bit.ly", "tinyurl.com", "t.ly", "cutt.ly", "is.gd", "rb.gy", "shorturl.at", "tiny.cc", "s.id"];
