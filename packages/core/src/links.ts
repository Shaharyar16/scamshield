// Link check: an instant, rules-only read of a web address (docs/features/link-check.md).
// Only the HOST is ever judged or put in a prompt; paths and queries (which can hold phone numbers,
// CNICs and names) are looked at locally for ".apk" only and never returned.

import { SHORTENERS, SUSPICIOUS_TLDS } from "./heuristics.ts";
import { looksMaskedForUpload } from "./redact.ts";

export type LinkRisk = "low" | "check" | "high";
export type LinkReason = "shortener" | "odd_tld" | "ip_host" | "punycode" | "mixed_script" | "lookalike_brand" | "digit_swap"
  | "scam_words" | "text_mismatch" | "at_sign" | "app_download" | "many_subdomains" | "odd_port" | "no_https" | "bad_url";

export interface LinkCheck {
  /** Host only, lowercased, no port. "" when the link couldn't be read. */
  domain: string;
  risk: LinkRisk;
  /** detail fills {tld}/{brand}/{word}/{target}/{sample} in the reason copy. */
  reasons: { id: LinkReason; detail?: string }[];
  /** 0..1 */
  score: number;
  source: "rules" | "on-device" | "cloud";
  /** One sentence from the model, if any. */
  modelReason?: string;
  latencyMs: number;
}

export const LINK_WEIGHTS: Record<LinkReason, number> = {
  bad_url: 1, punycode: 0.5, mixed_script: 0.5, ip_host: 0.5, at_sign: 0.5, text_mismatch: 0.5,
  lookalike_brand: 0.45, digit_swap: 0.45, app_download: 0.45, odd_tld: 0.35, shortener: 0.3,
  scam_words: 0.2, odd_port: 0.15, many_subdomains: 0.15, no_https: 0.1,
};

/** Brand tokens scammers copy. Used only to avoid/raise alarms; copy never claims a domain is official. */
export const BRAND_TOKENS: readonly string[] = ["bisp", "ehsaas", "nadra", "fbr", "pta", "jazzcash", "easypaisa", "hbl", "ubl",
  "meezan", "mcb", "tcs", "leopards", "daraz", "whatsapp", "google", "facebook", "paypal"];
const BRAND_OK_SUFFIXES = ["com", "pk", "com.pk", "gov.pk", "org.pk"];
const TWO_LEVEL_SUFFIXES = ["com.pk", "gov.pk", "org.pk", "net.pk", "edu.pk", "co.uk"];
const SCAM_WORDS = ["verify", "secure", "update", "login", "claim", "reward", "bonus", "kyc"];
const LEET: Record<string, string> = { "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "9": "g" };

export const riskFromScore = (score: number): LinkRisk => (score >= 0.5 ? "high" : score >= 0.25 ? "check" : "low");
const RISK_ORDER: Record<LinkRisk, number> = { low: 0, check: 1, high: 2 };

interface Parsed { scheme?: string; userinfo: boolean; host: string; port?: string; path: string }

/** Small URL parser that keeps the raw host (WHATWG URL would punycode it and hide mixed scripts). */
function parseHref(href: string): Parsed | null {
  const s = href.trim();
  const sm = s.match(/^([a-z][a-z0-9+.-]*):/i);
  let rest = s;
  let scheme: string | undefined;
  if (sm && !/^\d+$/.test(s.slice(sm[0].length).split(/[/?#]/)[0])) { // "host:8080" is a port, not a scheme
    scheme = sm[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") return null;
    rest = s.slice(sm[0].length);
    if (!rest.startsWith("//")) return null;
  }
  rest = rest.replace(/^\/\//, "");
  const authEnd = rest.search(/[/?#\\]/);
  const authority = authEnd < 0 ? rest : rest.slice(0, authEnd);
  const path = authEnd < 0 ? "" : rest.slice(authEnd);
  const at = authority.lastIndexOf("@");
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  let host = hostPort;
  let port: string | undefined;
  const pm = hostPort.match(/^(.*?):(\d{1,5})$/);
  if (pm) { host = pm[1]; port = pm[2]; }
  host = host.toLowerCase().replace(/\.$/, "");
  if (!host || /[\s<>"'`{}|^]/.test(host)) return null;
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[[0-9a-f:]+\]$/.test(host);
  if (!isIp && (!host.includes(".") || host.split(".").some((l) => l.length === 0))) return null;
  return { scheme, userinfo: at >= 0, host, port, path };
}

/** Registrable domain: last two labels, or three when the last two are a known 2-level suffix. */
export function registrableDomain(host: string): string {
  const labels = host.split(".");
  const last2 = labels.slice(-2).join(".");
  return TWO_LEVEL_SUFFIXES.includes(last2) && labels.length >= 3 ? labels.slice(-3).join(".") : last2;
}

function brandIn(registrable: string): string | undefined {
  const name = registrable.split(".")[0];
  const parts = name.split(/[-\d]+/).filter(Boolean);
  // 3-letter tokens (pta, hbl, tcs…) must be a whole hyphen part ("dubliner" is not ubl); longer ones may be a substring ("mybisp").
  return BRAND_TOKENS.find((t) => (t.length <= 3 ? parts.includes(t) : name.includes(t)));
}

/** Rules-only read of a link. Never fetches or resolves anything. */
export function analyzeLink(href: string, visibleText?: string, now: () => number = () => performance.now()): LinkCheck {
  const t0 = now();
  const reasons: LinkCheck["reasons"] = [];
  const add = (id: LinkReason, detail?: string) => { if (!reasons.some((r) => r.id === id)) reasons.push(detail ? { id, detail } : { id }); };
  const p = parseHref(href);
  if (!p) {
    add("bad_url");
    return { domain: "", risk: "high", reasons, score: 1, source: "rules", latencyMs: Math.round(now() - t0) };
  }
  const host = p.host;
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[");
  const reg = isIp ? host : registrableDomain(host);

  if (p.userinfo) add("at_sign");
  if (isIp) add("ip_host");
  if (host.split(".").some((l) => l.startsWith("xn--"))) add("punycode");
  if (/[a-z]/.test(host) && /[^\x00-\x7f]/.test(host)) add("mixed_script");
  if (SHORTENERS.includes(host) || SHORTENERS.includes(reg)) add("shortener");
  const tld = SUSPICIOUS_TLDS.find((t) => host.endsWith(t));
  if (tld) add("odd_tld", tld);

  if (!isIp) {
    const name = reg.split(".")[0];
    const suffix = reg.slice(name.length + 1);
    // digit swap: "g00gle", "jazzca5h"
    for (const part of name.split("-")) {
      if (!/\d/.test(part) || !/[a-z]/.test(part)) continue;
      const deleet = part.replace(/\d/g, (d) => LEET[d] ?? d);
      const brand = BRAND_TOKENS.find((b) => deleet === b || (b.length > 4 && deleet.includes(b)));
      if (brand) { add("digit_swap", part); break; }
    }
    const brand = brandIn(reg);
    if (brand && !(name === brand && BRAND_OK_SUFFIXES.includes(suffix)) && !reasons.some((r) => r.id === "digit_swap")) add("lookalike_brand", brand);
    const word = SCAM_WORDS.find((w) => host.includes(w));
    if (word) add("scam_words", word);
    const labels = host.replace(/^www\./, "").split(".");
    if (labels.length >= 4) add("many_subdomains");
  }
  if (p.port && p.port !== "80" && p.port !== "443") add("odd_port");
  if (/\.apk(?:$|[?#])/i.test(p.path)) add("app_download");
  if (p.scheme === "http") add("no_https");

  if (visibleText && visibleText.trim()) {
    const shown = parseHref(visibleText.trim());
    if (shown && /\./.test(shown.host) && registrableDomain(shown.host) !== reg) add("text_mismatch", host);
  }

  const score = Math.min(1, Number(reasons.reduce((s, r) => s + LINK_WEIGHTS[r.id], 0).toFixed(2)));
  return { domain: host, risk: riskFromScore(score), reasons, score, source: "rules", latencyMs: Math.round(now() - t0) };
}

/** On-device prompt: ONLY the domain and the rule ids, never the path, query or message. */
export function linkPrompt(domain: string, reasons: LinkReason[]): string {
  return `You judge web addresses for scam risk for ordinary people in Pakistan. Address: ${domain}. Warning signs already found: ${reasons.length ? reasons.join(", ") : "none"}. Answer risk low, check or high and one plain sentence (max 20 words) a parent understands. Never invent facts about companies.`;
}

export const linkSchema = {
  type: "object",
  properties: { risk: { type: "string", enum: ["low", "check", "high"] }, reason: { type: "string" } },
  required: ["risk", "reason"],
} as const;

/** The model may raise the risk, never lower it. */
export function mergeModelRisk(rules: LinkCheck, model: { risk: LinkRisk | string; reason: string }, source: "on-device" | "cloud" = "on-device"): LinkCheck {
  const modelRisk: LinkRisk = model.risk === "high" || model.risk === "check" || model.risk === "low" ? model.risk : rules.risk;
  const risk = RISK_ORDER[modelRisk] > RISK_ORDER[rules.risk] ? modelRisk : rules.risk;
  const reason = typeof model.reason === "string" ? model.reason.trim().split(/\s+/).slice(0, 25).join(" ") : "";
  return { ...rules, risk, source, ...(reason ? { modelReason: reason } : {}) };
}

/** May the user's "Ask Gemini about this address" send this domain? (no 7+ digit run, no "@", not empty) */
export function canAskCloudAboutDomain(domain: string): boolean {
  return !!domain && !domain.includes("@") && looksMaskedForUpload(domain, 253);
}

/** Card copy for each reason (`{x}` filled from `detail`). */
export function linkReasonText(r: { id: LinkReason; detail?: string }): string {
  const d = r.detail ?? "";
  switch (r.id) {
    case "shortener": return "It's a short link, so you can't see where it really goes.";
    case "odd_tld": return `The address ends in “${d}”, an ending often seen in scam links.`;
    case "ip_host": return "The address is a string of numbers, not a website name.";
    case "punycode": return "It uses look-alike letters that can imitate a real website.";
    case "mixed_script": return "It mixes letters from different alphabets to look like a real name.";
    case "lookalike_brand": return `It uses the name “${d}” with extra words. Scam sites copy real names like this.`;
    case "digit_swap": return `It swaps letters for numbers, like “${d}”, to look like a real name.`;
    case "scam_words": return `The address has words like “${d}” that scam sites use to look official.`;
    case "text_mismatch": return `The link shows one address but opens a different one: ${d}.`;
    case "at_sign": return "The real address is hidden after an “@” sign.";
    case "app_download": return "It downloads an app file. Only install apps from the Play Store.";
    case "many_subdomains": return "The address has many parts, which can hide the real website.";
    case "odd_port": return "The address uses an unusual port number.";
    case "no_https": return "The link isn't secure (it starts with http, not https).";
    case "bad_url": return "This isn't a normal web address.";
  }
}

/** Card title and next step per risk. */
export const LINK_CARD: Record<LinkRisk, { title: string; next: string }> = {
  high: { title: "This link looks dangerous", next: "Don't open it. If it claims to be your bank or wallet, open their app yourself." },
  check: { title: "Check this link first", next: "Only open it if you were expecting it from someone you know." },
  low: { title: "No warning signs in this address", next: "That doesn't prove it's safe. Only open links you were expecting." },
};
