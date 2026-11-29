// The warning card (design: .guard in docs/design/04-chat.html; copy: docs/features/whatsapp-warning.md §2).
// `cardMarkup(view)` is pure (unit-tested); `WarningCard` owns a closed shadow root and wires the buttons.

import { ASK_FAMILY_STRINGS, canAskFamily, labelsFor, spokenSummary, UI_LANG_META, type CheckResult, type SecondOpinion, type SpokenInput, type UiLang } from "@scamshield/core";
import type { ErrorCode, ReportPreview } from "../lib/messages.ts";
import { CLOUD_BUILD } from "../lib/build.ts";
import { categoryLabelFor, flagReasonFor, verdictTitleFor } from "../lib/labels.ts";
import { t, tr, type StringKey } from "../i18n/strings.ts";
import { CARD_CSS } from "./cardStyles.ts";
import { isReading, onReaderChange, speechSupported, startReading, stopReading, stopReadingFor, voiceFor, voicesReady } from "./readAloud.ts";

export type OpinionState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; opinion: SecondOpinion }
  | { status: "error"; code: ErrorCode };

/** Why a share failed (report-flow.md section 2). */
export type ReportError = "offline" | "permission-denied" | "unauthenticated" | "error";

/** The inline report flow inside the card (report-flow.md: "inline expansion of the card in the extension"). */
export type ReportState =
  | { status: "closed" }
  | { status: "loading" }
  /** The user turned "Share masked reports" off. */
  | { status: "off" }
  /** Core could not make a safe copy (PrivacyViolation). */
  | { status: "refused" }
  /** The preview could not be built (e.g. the offscreen document was restarted). */
  | { status: "failed" }
  | { status: "preview"; preview: ReportPreview; online: boolean; sending?: boolean; error?: ReportError }
  | { status: "done"; already: boolean };

/** "chat" = WhatsApp bubble card (whatsapp-warning.md); "email" = Gmail card above the body (gmail.md). */
export type CardVariant = "chat" | "email";

export type CardView = (
  | { kind: "checking" }
  | {
      kind: "verdict";
      result: CheckResult;
      /** Links were turned off in this message (scam only). */
      linksOff: boolean;
      expanded: boolean;
      opinion: OpinionState;
      /** User setting: ask before any cloud call. */
      askBeforeCloud: boolean;
      /** Remote Config cloud_escalation_enabled. */
      cloudEnabled: boolean;
      /** With ask-first: exactly the masked text a tap on "Check with Gemini in the cloud (masked)" sends. */
      cloudPreview?: string;
      /** Remote Config community_enabled: false hides every report button (default true). */
      reportable?: boolean;
      report?: ReportState;
      /** Stage-0 result shown at once while Gemini Nano is still checking (QA2-P1-01). */
      pending?: boolean;
      /** Gemini Nano didn't answer in time: this is the rules result (QA2-P1-02). */
      timedOut?: boolean;
      /** How many links were turned off (copy says "the link" / "the links"). */
      linkCount?: number;
      /** "Read this to me" (Phase 9.2). Set by WarningCard when the page can speak; absent = no button. */
      read?: ReadView;
      /** "Ask family before you pay" (Phase 9.3), scam / check first only; absent = no button. `copied` shows COPIED. */
      askFamily?: { copied: boolean };
    }
  | { kind: "not-scam"; linksRestored: boolean; result: CheckResult }
) & { variant?: CardVariant };

export type CardAction =
  | "explain" | "report" | "not-scam" | "undo" | "less" | "ask" | "retry"
  | "report-send" | "report-cancel" | "report-hide" | "report-retry"
  /** Copies the masked "ask family" text (ask-family.md). */
  | "ask-family"
  /** Handled inside WarningCard (never reach the controller): read aloud / stop, read in English instead. */
  | "read" | "read-en";

/** The read-aloud button's state (Phase 9.2). */
export interface ReadView {
  reading: boolean;
  /** The only voice for the UI language is online: say so (names and numbers are masked before speaking). */
  online: boolean;
  /** Pressed, but no voice speaks this language. */
  missing: UiLang | null;
  /** An English voice exists ("Read in English instead"). */
  englishAvailable: boolean;
}
/** Where to put focus after a render. */
export type CardFocus = CardAction | "report-section" | "report-title" | "report-input" | "more" | "opinion";

/**
 * The card's one line: our own plain copy per category (QA1-P1-12). Gemini Nano's own advice and red-flag
 * reasons are shown only inside "Why is this a scam?". No facts we can't stand behind.
 */
export function cardLine(r: Pick<CheckResult, "verdict" | "category">, lang: UiLang = "en"): string {
  if (r.verdict !== "scam") return t(lang, "card.line.check");
  const cat = r.category === "none" ? "other" : r.category;
  return t(lang, `card.line.${cat}` as StringKey);
}

interface Copy {
  checking: string;
  title(r: CheckResult): string;
  body(r: CheckResult, linksOff: boolean, linkCount?: number): string;
  /** "Report it" rows when no second opinion gave any. */
  reportRows: string[];
  notScam(linksRestored: boolean): string;
  loading: string;
  /** Ask-before-cloud prompt: line + confirm button (+ optional decline button). */
  ask: { line: string; yes: string; no?: string };
  /** Shown when second opinions are switched off (Remote Config); "" = show nothing. */
  paused: string;
  region(label: string): string;
}

/** Card copy for a variant in a language (strings in src/i18n/strings.ts). */
function copyFor(variant: CardVariant, lang: UiLang): Copy {
  const s = tr(lang);
  const ask = { line: s("card.ask.line"), yes: s("card.ask.yes"), no: s("common.notNow") };
  const join = (a: string, b: string) => `${a} ${b}`;
  if (variant === "email")
    return {
      checking: s("card.checking.email"),
      title: (r) => {
        if (r.verdict !== "scam") return s("email.title.suspicious");
        const cat = r.category === "none" ? "other" : r.category;
        return s(`email.title.${cat}` as StringKey);
      },
      body: (r, off) => (r.verdict === "scam" && off ? join(cardLine(r, lang), s("email.linksOff")) : cardLine(r, lang)),
      // An email has no number to report (QA2-P2-03).
      reportRows: [s("email.report.row")],
      notScam: () => s("email.notScam"),
      loading: s("email.loading"),
      ask,
      paused: s("email.paused"),
      region: () => s("email.region"),
    };
  return {
    checking: s("card.checking.chat"),
    title: (r) => verdictTitleFor(lang, r),
    body: (r, off, n = 1) =>
      r.verdict === "scam" && off ? join(cardLine(r, lang), s(n > 1 ? "card.linksOff.many" : "card.linksOff.one")) : cardLine(r, lang),
    reportRows: [s("card.report.row.chat")],
    notScam: (restored) => (restored ? join(s("card.notScam.chat"), s("card.notScam.linksBack")) : s("card.notScam.chat")),
    loading: s("card.loading.chat"),
    ask,
    paused: "",
    region: (label) => s("card.region.chat", { label }),
  };
}

/**
 * Ask-before-cloud: one button, and (when known) exactly the masked text a tap would send, so nothing leaves
 * this laptop before the user has seen it (QA1-P0-01).
 */
function askBlock(c: Copy, lang: UiLang, preview?: string): string {
  const s = tr(lang);
  // QA4-P2-07: the same question the web app asks, inline. Nothing leaves this laptop until "Send the masked copy".
  const yes = `<button class="btn" data-action="ask">${c.ask.yes}</button>`;
  const no = `<button class="btn ghost" data-action="less">${c.ask.no ?? s("common.notNow")}</button>`;
  const box = preview
    ? `<p class="note" id="ss-ask-q">${CLOUD_SMALL}${s("card.ask.question")} ${s("card.ask.exact")}</p><div class="sent ask-preview" dir="auto" aria-describedby="ss-ask-q">${maskedChips(preview, lang)}</div>`
    : `<p class="note" id="ss-ask-q">${CLOUD_SMALL}${s("card.ask.question")} ${c.ask.line}</p>`;
  return `<div class="opinion ask" role="group" aria-labelledby="ss-ask-q">${box}<div class="acts" style="margin-top:0">${yes}${no}</div></div>`;
}

/**
 * Asking is off: say once, under the buttons, that this button sends a masked copy to the cloud (QA4-P2-07). It
 * names the button (QA5-P2-03) and the button points back at it with aria-describedby.
 */
const cloudHint = (button: string, lang: UiLang) => t(lang, "card.cloudHint", { button: `<b>${button}</b>` });

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const LAPTOP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>`;
const CLOUD_SMALL = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/></svg>`;
const CLOUD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/></svg>`;
const SPEAKER = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/><path d="M18 7a7 7 0 0 1 0 10"/></svg>`;
const STOP = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>`;

/** "Read this to me" button (one data-action for both states, so keyboard focus stays on it) and its notes. */
function readBlock(read: ReadView | undefined, lang: UiLang): { button: string; notes: string } {
  if (!read) return { button: "", notes: "" };
  const s = tr(lang);
  const button = `<button class="btn ghost read" data-action="read">${read.reading ? STOP : SPEAKER}${s(read.reading ? "card.read.stop" : "card.read")}</button>`;
  if (read.missing) {
    const en = read.missing === "ur" && read.englishAvailable ? `<button class="btn ghost" data-action="read-en">${SPEAKER}${s("card.read.inEnglish")}</button>` : "";
    return { button, notes: `<div class="read-missing" role="status"><p class="note">${s(read.missing === "ur" ? "card.read.noUrdu" : "card.read.noVoice")}</p>${en}</div>` };
  }
  return { button, notes: read.online ? `<p class="note read-note">${s("card.read.online")}</p>` : "" };
}

/**
 * What the open card shows, as core spokenSummary input, in `lang` (the UI language, or English for "Read in English
 * instead"): the stamp, the card title, its one line, the warning signs and the on-device advice when it is shown.
 */
export function cardSpeech(view: CardView, lang: UiLang): SpokenInput | null {
  if (view.kind !== "verdict") return null;
  const r = view.result;
  const c = copyFor(view.variant ?? "chat", lang);
  const line = c.body(r, view.linksOff, view.linkCount);
  const adviceShown = r.source !== "rules" && !r.partial && view.opinion.status !== "ready" && !!r.advice && r.advice.trim() !== line.trim();
  return {
    // The card shows a "Scam" or "Check first" stamp only.
    verdict: r.verdict === "scam" ? "scam" : "suspicious",
    confidence: r.confidence,
    category: r.category,
    categoryLabel: c.title(r),
    nextStep: line,
    detail: adviceShown ? r.advice : undefined,
    reasons: r.redFlags.map((f) => flagReasonFor(lang, f.reason)),
  };
}

/** Stage-0 card while the on-device check runs (QA2-P1-01). */
const pendingTag = (lang: UiLang) => `<span class="tag neutral pending" role="status"><span class="dot" aria-hidden="true"></span>${t(lang, "card.tag.pending")}</span>`;
/** Phase 8: Gemini Nano's verdict is in; its red flags and advice are still being written (result.partial). */
const earlyTag = (lang: UiLang) => `<span class="tag local pending" role="status">${LAPTOP}${t(lang, "card.tag.early")}</span>`;

export function sourceTag(source: CheckResult["source"], lang: UiLang = "en"): string {
  if (source === "on-device") return `<span class="tag local">${LAPTOP}${t(lang, "card.tag.local")}</span>`;
  if (source === "cloud") return `<span class="tag cloud">${CLOUD}${t(lang, "card.tag.cloud")}</span>`;
  return `<span class="tag neutral">${t(lang, "card.tag.rules")}</span>`;
}

/** Escapes masked text and turns [PHONE_1]-style placeholders into .mask chips ("Phone 1" / "فون 1"), isolated with <bdi>. */
export function maskedHtml(masked: string, lang: UiLang = "en"): string {
  const L = labelsFor(lang);
  return esc(masked).replace(/\[(PERSON|PHONE|CNIC|ACCOUNT|CARD|EMAIL|IBAN)_(\d+)\]/g, (m: string) => `<bdi class="mask">${esc(L.placeholderLabel(m))}</bdi>`);
}

function opinionBlock(v: Extract<CardView, { kind: "verdict" }>, c: Copy, lang: UiLang): string {
  const s = tr(lang);
  // A release built without cloud says so plainly instead of "paused".
  const pausedCopy = CLOUD_BUILD ? c.paused : s("card.cloudOff");
  const paused = pausedCopy ? `<p class="note" role="status">${pausedCopy}</p>` : "";
  if (!v.cloudEnabled) return paused;
  const o = v.opinion;
  if (o.status === "idle") return v.askBeforeCloud ? askBlock(c, lang, v.cloudPreview) : "";
  if (o.status === "loading") return `<div class="loading" role="status"><span class="dot"></span>${c.loading}</div>`;
  if (o.status === "error") {
    if (o.code === "cloud_disabled") return paused;
    if (o.code === "offline") return `<p class="note" role="status">${s("card.opinion.offline")}</p>`;
    if (o.code === "privacy") return `<p class="note" role="status">${s("card.opinion.privacy")}</p>`;
    if (o.code === "ask_first") return askBlock(c, lang, v.cloudPreview);
    // Out of quota even after the fast-model retry: say so plainly, no "Try again" (it would fail the same way).
    if (o.code === "busy") return `<p class="note" role="status">${s("card.opinion.busy")}</p>`;
    return `<div class="opinion"><p class="note" role="status">${s("card.opinion.error")}</p><div class="acts" style="margin-top:0"><button class="btn ghost" data-action="retry">${s("common.tryAgain")}</button></div></div>`;
  }
  const op = o.opinion;
  const differs = op.verdict !== v.result.verdict
    ? `<p>${s("card.opinion.differs", { verdict: s(`card.opinion.verdict.${op.verdict}` as StringKey) })}</p>`
    : "";
  // Model output: shown as returned, in its own direction (dir="auto").
  const steps = op.steps.length ? `<ol class="steps">${op.steps.map((x) => `<li><span dir="auto">${esc(x)}</span></li>`).join("")}</ol>` : "";
  return `<div class="opinion">
    <div class="head"><span class="tag cloud">${CLOUD}${s("card.tag.second")}</span></div>
    <b dir="auto">${esc(op.title)}</b>
    ${differs}
    ${op.explanation ? `<p dir="auto">${esc(op.explanation)}</p>` : ""}
    ${steps}
    <details><summary>${s("card.opinion.seeSent")}</summary><div class="sent" dir="auto">${maskedHtml(op.maskedPayload, lang)}</div></details>
  </div>`;
}

function reportBlock(v: Extract<CardView, { kind: "verdict" }>, c: Copy, lang: UiLang): string {
  const s = tr(lang);
  const rows = v.opinion.status === "ready" && v.opinion.opinion.reportTo.length ? v.opinion.opinion.reportTo : c.reportRows;
  const share = v.reportable !== false ? `<div class="share"><button class="btn ghost" data-action="report">${s("card.report.share")}</button></div>` : "";
  // A plain list: these are things to do yourself, not buttons (QA2-P2-03).
  return `<div class="report" id="ss-report"><h4>${s("card.report.heading")}</h4><ul class="report-list">${rows.map((r) => `<li dir="auto">${esc(r)}</li>`).join("")}</ul>${share}</div>`;
}

/** Masked text with .mask chips for every placeholder (core splitMasked; labels "Person 1", "Link: x.top"). */
export function maskedChips(masked: string, lang: UiLang = "en"): string {
  return labelsFor(lang)
    .splitMasked(masked)
    .map((p) => (p.placeholder ? `<bdi class="mask" aria-label="${esc(`${p.placeholder.label}, ${p.placeholder.aria}`)}">${esc(p.placeholder.label)}</bdi>` : esc(p.text)))
    .join("");
}

const REPORT_ERROR_KEY: Record<ReportError, StringKey> = {
  offline: "report.err.offline",
  "permission-denied": "report.err.permission",
  unauthenticated: "report.err.unauthenticated",
  error: "report.err.error",
};

/** report-flow.md section 2, extension variant (inline in the card; "Where you got it" is set from the site). */
export function reportPanel(r: ReportState, lang: UiLang = "en"): string {
  const s = tr(lang);
  const L = labelsFor(lang);
  const title = (x: string) => `<h4 id="ss-rp-title" tabindex="-1">${x}</h4>`;
  const close = (label: string) => `<div class="acts"><button class="btn ghost" data-action="report-cancel">${label}</button></div>`;
  const wrap = (inner: string, extra = "") => `<div class="rp${extra}" id="ss-report-panel" role="group" aria-labelledby="ss-rp-title">${inner}</div>`;
  switch (r.status) {
    case "closed":
      return "";
    case "loading":
      return wrap(`${title(s("report.title"))}<div class="loading" role="status"><span class="dot"></span>${s("report.hiding")}</div>`);
    case "off":
      return wrap(`${title(s("report.off.title"))}<p class="note" role="status">${s("report.off.text")}</p>${close(s("common.close"))}`);
    case "refused":
      return wrap(`${title(s("report.title"))}<p class="note" role="status">${s("report.refused")}</p>${close(s("common.close"))}`);
    case "failed":
      return wrap(`${title(s("report.title"))}<p class="note" role="status">${s("report.err.error")}</p><div class="acts"><button class="btn" data-action="report-retry">${s("common.tryAgain")}</button><button class="btn ghost" data-action="report-cancel">${s("common.close")}</button></div>`);
    case "done":
      return wrap(
        r.already
          ? `${title(s("report.already"))}${close(s("common.done"))}`
          : `${title(s("report.thanks"))}<p class="note">${s("report.thanksNote")}</p>${close(s("common.done"))}`,
        " done",
      ).replace('role="group"', 'role="status" aria-live="polite"');
  }
  const p = r.preview;
  const blocked = p.hasLongNumber || !r.online || !!r.sending;
  const status = !r.online ? s("report.err.offline") : r.error ? s(REPORT_ERROR_KEY[r.error]) : "";
  const send = r.sending
    ? `<button class="btn" data-action="report-send" disabled aria-busy="true">${s("report.sharing")}</button>`
    : r.error && r.error !== "offline"
      ? `<button class="btn" data-action="report-send"${blocked ? " disabled" : ""}>${s("common.tryAgain")}</button>`
      : `<button class="btn" data-action="report-send"${blocked ? " disabled" : ""}>${s("report.send")}</button>`;
  return wrap(`<div class="rp-scroll">
      ${title(s("report.title"))}
      <p class="cap">${CLOUD}${s("report.cap")}</p>
      <div class="box cloud" dir="auto">${maskedChips(p.maskedText, lang)}</div>
      <p class="legend">${s("report.legend")}</p>
      ${p.truncated ? `<p class="legend">${s("report.truncated")}</p>` : ""}
      <dl class="rows">
        <div><dt>${s("report.kind")}</dt><dd>${esc(categoryLabelFor(lang, p.category))}</dd></div>
        <div><dt>${s("report.where")}</dt><dd>${esc(L.siteLabel(p.site === "whatsapp" ? "whatsapp" : "gmail"))}</dd></div>
        <div><dt>${s("report.language")}</dt><dd>${esc(L.languageLabel(p.language))}</dd></div>
      </dl>
      <form class="hide" data-form="report-hide">
        <label for="ss-hide">${s("report.hideLabel")}</label>
        <div class="hide-row"><input id="ss-hide" name="word" type="text" maxlength="60" autocomplete="off" spellcheck="false" dir="auto" placeholder="${esc(s("report.hidePlaceholder"))}"><button class="btn ghost" type="submit">${s("report.hideBtn")}</button></div>
      </form>
      ${p.hasLongNumber ? `<p class="warn" role="alert">${s("report.longNumber")}</p>` : ""}
      <p class="priv">${s("report.priv")}</p>
    </div>
    <p class="note rp-status" role="status" aria-live="polite">${status}</p>
    <div class="acts rp-acts">${send}<button class="btn ghost" data-action="report-cancel">${s("report.dontShare")}</button></div>`);
}

export function cardMarkup(view: CardView, lang: UiLang = "en"): string {
  const s = tr(lang);
  const variant = view.variant ?? "chat";
  const c = copyFor(variant, lang);
  const meta = UI_LANG_META[lang];
  const wrap = `<div class="wrap ${variant}" dir="${meta.dir}" lang="${meta.lang}">`;
  if (view.kind === "checking")
    return `${wrap}<div class="checking" role="status"><span class="dot" aria-hidden="true"></span>${c.checking}</div></div>`;

  if (view.kind === "not-scam")
    return `${wrap}<div class="collapsed" role="region" aria-label="${s("card.noteRegion")}"><span>${c.notScam(view.linksRestored)}</span><button class="btn text" data-action="undo">${s("card.undo")}</button></div></div>`;

  const r = view.result;
  const scam = r.verdict === "scam";
  // The stamp word comes from core (labelsFor): "Scam" / "Check first", "فراڈ" / "پہلے تصدیق کریں".
  const label = labelsFor(lang).verdictStamp(scam ? "scam" : "suspicious");
  const title = c.title(r);
  const text = c.body(r, view.linksOff, view.linkCount);
  const pending = !!view.pending;
  const why = scam ? s("card.why.scam") : s("card.why.check");
  const notScam = scam ? s("card.notScamBtn.scam") : s("card.notScamBtn.check");
  const secondTag = view.opinion.status === "ready" ? `<span class="tag cloud">${CLOUD}${s("card.tag.second")}</span>` : "";
  // Red flags: rule labels in the UI language; a reason in the model's own words and the quote (message text) keep
  // their own direction (dir="auto" on the row, <bdi> around the quote).
  const flags = r.redFlags.length
    ? `<h4 id="ss-more-h" tabindex="-1">${s("card.flagsHeading")}</h4><ol class="flags">${r.redFlags.map((f) => `<li><span dir="auto"><span class="reason">${esc(flagReasonFor(lang, f.reason))}</span> <bdi class="quote">“${esc(f.quote)}”</bdi></span></li>`).join("")}</ol>`
    : "";
  // Gemini Nano's own advice: only here, under its own heading, never as the card's main line (QA1-P1-12),
  // and not once a second opinion is shown (one plain set of next steps, QA2-P2-04). Not for rules results.
  const advice = r.source !== "rules" && !r.partial && view.opinion.status !== "ready" && r.advice && r.advice.trim() !== text.trim()
    ? `<div class="advice"><h4${flags ? "" : ' id="ss-more-h" tabindex="-1"'}>${s("card.adviceHeading")}</h4><p class="note" dir="auto">${esc(r.advice)}</p></div>`
    : "";
  const report = view.reportable !== false ? (view.report ?? { status: "closed" }) : ({ status: "closed" } as const);
  // Only when the button itself would call the cloud (asking is off, nothing fetched yet).
  const hint = !pending && !view.expanded && view.cloudEnabled && !view.askBeforeCloud && view.opinion.status === "idle";
  const reporting = report.status !== "closed";
  // While Gemini Nano is still checking: only the rules' red flags, no cloud, no report yet.
  const opinion = pending ? "" : `<div id="ss-opinion" tabindex="-1" aria-live="polite">${opinionBlock(view, c, lang)}</div>`;
  // Read aloud: in the opened card, once Gemini Nano's own result is in.
  const read = readBlock(pending ? undefined : view.read, lang);
  const more = view.expanded && !reporting
    ? `<div class="more" id="ss-more">${flags || advice || pending ? "" : `<span id="ss-more-h" tabindex="-1" class="sr">${s("card.moreHeading")}</span>`}${flags}${advice}${read.button ? `<div class="read-row">${read.button}${read.notes}</div>` : ""}${opinion}${pending ? "" : reportBlock(view, c, lang)}<div><button class="btn ghost" data-action="less">${s("card.less")}</button></div></div>`
    : "";
  // 9.3: a quiet secondary button once the full check is in; the copied note is a live status line.
  const AF = ASK_FAMILY_STRINGS[lang];
  const askFam = !pending && view.askFamily && canAskFamily(r)
    ? `<div class="askfam"><button class="btn ghost" data-action="ask-family">${esc(AF.BUTTON)}</button>${view.askFamily.copied ? `<p class="note askfam-done" role="status">${esc(AF.COPIED)}</p>` : ""}</div>`
    : "";
  const reportBtn = !pending && view.reportable !== false
    ? `<button class="btn ghost" data-action="report" aria-expanded="${reporting}" aria-controls="ss-report-panel">${s("card.report")}</button>`
    : "";

  return `${wrap}<div class="guard${scam ? "" : " amber"}" role="region" aria-label="${c.region(label)}">
    <span class="stamp mini${scam ? "" : " amber"}"><span class="big">${label}</span></span>
    <div>
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      ${view.timedOut ? `<p class="note busy">${s("card.busy")}</p>` : ""}
      <div class="acts">
        <button class="btn" data-action="explain" aria-expanded="${view.expanded && !reporting}" aria-controls="ss-more"${hint ? ' aria-describedby="ss-cloud-hint"' : ""}>${why}</button>
        ${reportBtn}
        ${pending ? "" : `<button class="btn ghost" data-action="not-scam">${notScam}</button>`}
      </div>
      ${hint ? `<p class="note hint" id="ss-cloud-hint">${CLOUD_SMALL}${cloudHint(esc(why), lang)}</p>` : ""}
      ${askFam}
      ${more}${reportPanel(report, lang)}
      <div class="meta"><span>ScamShield</span><span class="tags">${pending ? (r.partial && r.source === "on-device" ? earlyTag(lang) : pendingTag(lang)) : sourceTag(r.source, lang)}${secondTag}</span></div>
    </div>
  </div></div>`;
}

export const CARD_TAG = "scamshield-card";

/** A card host inserted into the page. Shadow root is closed so page scripts and CSS can't reach it. */
export class WarningCard {
  readonly host: HTMLElement;
  private root: ShadowRoot;
  private view: CardView = { kind: "checking" };
  private lang: UiLang = "en";
  private rendered = false;
  /** Read aloud: the language that had no voice when pressed. */
  private readMissing: UiLang | null = null;
  private unwatchReader: (() => void) | null = null;

  constructor(doc: Document, id: string, private onAction: (a: CardAction, data?: string) => void, variant: CardVariant = "chat") {
    this.host = doc.createElement(CARD_TAG);
    this.host.setAttribute("data-ss-for", id);
    this.host.setAttribute("data-variant", variant);
    this.root = this.host.attachShadow({ mode: "closed" });
    this.applyLang();
    this.root.addEventListener("click", (e) => {
      const btn = (e.target as Element).closest<HTMLElement>("[data-action]");
      if (!btn || (btn as HTMLButtonElement).disabled) return;
      const action = btn.dataset.action as CardAction;
      if (action === "read") void this.toggleReading(this.lang);
      else if (action === "read-en") void this.toggleReading("en");
      else this.onAction(action);
    });
    // "Anything else to hide?": Enter or "Hide it".
    this.root.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = this.root.querySelector<HTMLInputElement>("#ss-hide");
      const word = input?.value.trim() ?? "";
      if (word) this.onAction("report-hide", word);
    });
    // Typing in our field must not reach WhatsApp / Gmail key handlers (Gmail shortcuts, WhatsApp's
    // "type to focus the composer"). Esc inside the report panel = "Don't share".
    for (const type of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste"]) {
      this.root.addEventListener(type, (e) => {
        const ke = e as KeyboardEvent;
        if (type === "keydown" && ke.key === "Escape" && this.root.getElementById("ss-report-panel")) {
          e.stopPropagation();
          this.onAction("report-cancel");
          return;
        }
        if ((e.target as Element | null)?.closest?.("input,textarea")) e.stopPropagation();
      });
    }
  }

  /** Large-text mode (large-text.md): the shadow CSS scales from the host attribute. */
  setLarge(large: boolean) {
    if (large) this.host.dataset.text = "large";
    else delete this.host.dataset.text;
  }

  /**
   * UI language (Phase 9.1). The card's direction follows the ScamShield setting, never the page: the host always
   * carries its own dir + lang, so an RTL WhatsApp page can't flip an English card (or the other way round).
   * An open card re-renders at once.
   */
  setLang(lang: UiLang) {
    if (lang === this.lang) return;
    this.stopReading();
    this.readMissing = null;
    this.lang = lang;
    this.applyLang();
    if (this.rendered) this.render(this.view);
  }

  get language(): UiLang {
    return this.lang;
  }

  /** Where the page puts things (LTR or RTL), so the card sits under the bubble whatever its own direction. */
  private syncPageDir() {
    const parent = this.host.parentElement;
    const win = this.host.ownerDocument.defaultView;
    const dir = parent && win ? win.getComputedStyle(parent).direction : "";
    if (dir === "ltr" || dir === "rtl") this.host.dataset.pageDir = dir;
  }

  private applyLang() {
    const meta = UI_LANG_META[this.lang];
    this.host.setAttribute("dir", meta.dir);
    this.host.setAttribute("lang", meta.lang);
  }

  get state(): CardView {
    return this.view;
  }

  render(view: CardView, focus?: CardFocus) {
    // A new result (or "not a scam", or the card closing) ends any reading of the old one.
    const prev = this.view;
    const sameResult = prev.kind === "verdict" && view.kind === "verdict" && prev.result === view.result && view.expanded;
    if (!sameResult) {
      this.stopReading();
      this.readMissing = null;
    }
    this.view = view;
    this.rendered = true;
    this.syncPageDir();
    // Re-rendering replaces the shadow content; keep keyboard focus where it was (QA2-P1-03).
    const active = this.root.activeElement as HTMLElement | null;
    const keep = active ? (active.id ? `#${active.id}` : active.dataset.action ? `[data-action="${active.dataset.action}"]` : null) : null;
    this.root.innerHTML = `<style>${CARD_CSS}</style>${cardMarkup(this.withRead(view), this.lang)}`;
    if (!focus && keep) {
      (this.root.querySelector<HTMLElement>(keep) ?? this.root.querySelector<HTMLElement>('[data-action="explain"]'))?.focus();
      return;
    }
    if (focus === "more") {
      (this.root.getElementById("ss-more-h") ?? this.root.getElementById("ss-more"))?.focus();
      return;
    }
    if (focus === "opinion") {
      this.root.getElementById("ss-opinion")?.focus();
      return;
    }
    if (focus === "report-section") this.root.getElementById("ss-report")?.scrollIntoView?.({ block: "nearest" });
    else if (focus === "report-title") {
      const t = this.root.getElementById("ss-rp-title");
      t?.focus();
      this.root.getElementById("ss-report-panel")?.scrollIntoView?.({ block: "nearest" });
    } else if (focus === "report-input") this.root.querySelector<HTMLElement>("#ss-hide")?.focus();
    else if (focus) this.root.querySelector<HTMLElement>(`[data-action="${focus}"]`)?.focus();
  }

  private get win(): Window | null {
    return this.host.ownerDocument.defaultView;
  }

  /** The view plus the read-aloud state, when this page can speak. */
  private withRead(view: CardView): CardView {
    if (view.kind !== "verdict" || !speechSupported(this.win)) return view;
    const pick = voiceFor(this.lang, this.win);
    return {
      ...view,
      read: { reading: isReading(this), online: !!pick?.online, missing: this.readMissing, englishAvailable: !!voiceFor("en", this.win) },
    };
  }

  private stopReading() {
    stopReadingFor(this, this.win);
    this.unwatchReader?.();
    this.unwatchReader = null;
  }

  /** "Read this to me" / "Stop reading", and "Read in English instead". */
  private async toggleReading(lang: UiLang) {
    if (isReading(this)) {
      this.stopReading();
      this.render(this.view);
      return;
    }
    const list = await voicesReady(this.win);
    const pick = list.length ? voiceFor(lang, this.win) : null;
    const input = cardSpeech(this.view, lang);
    if (!input) return;
    if (!pick) {
      this.readMissing = lang;
      this.render(this.view);
      return;
    }
    this.readMissing = null;
    const ok = startReading(this, spokenSummary(input, lang, { online: pick.online }), pick.voice, this.win, () => this.host.isConnected);
    if (ok && !this.unwatchReader) {
      // Re-render the button when the reading ends (last sentence, stop, another card took over).
      this.unwatchReader = onReaderChange(() => {
        if (isReading(this)) return;
        this.unwatchReader?.();
        this.unwatchReader = null;
        if (this.host.isConnected) this.render(this.view);
      });
    }
    this.render(this.view);
  }

  /** For tests and screenshots only. */
  get _shadow(): ShadowRoot {
    return this.root;
  }
}
