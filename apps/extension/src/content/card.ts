// The warning card (design: .guard in docs/design/04-chat.html; copy: docs/features/whatsapp-warning.md §2).
// `cardMarkup(view)` is pure (unit-tested); `WarningCard` owns a closed shadow root and wires the buttons.

import { LANGUAGE_LABEL, SITE_LABEL, splitMasked, type CheckResult, type SecondOpinion } from "@scamshield/core";
import type { ErrorCode, ReportPreview } from "../lib/messages.ts";
import { CLOUD_BUILD, CLOUD_OFF_COPY } from "../lib/build.ts";
import { CATEGORY_LABEL, verdictTitle } from "../lib/labels.ts";
import { CARD_CSS } from "./cardStyles.ts";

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
    }
  | { kind: "not-scam"; linksRestored: boolean; result: CheckResult }
) & { variant?: CardVariant };

export type CardAction =
  | "explain" | "report" | "not-scam" | "undo" | "less" | "ask" | "retry"
  | "report-send" | "report-cancel" | "report-hide" | "report-retry";
/** Where to put focus after a render. */
export type CardFocus = CardAction | "report-section" | "report-title" | "report-input" | "more" | "opinion";

/** Gmail titles (gmail.md section 2). */
const EMAIL_TITLE: Record<CheckResult["category"], string> = {
  fake_prize: "Fake prize email", account_blocked: "Fake account warning", courier_fee: "Fake delivery fee",
  fake_job: "Fake job offer", investment: "Too-good investment", phishing_link: "Fake login link",
  family_emergency: "Family emergency request", fake_payment: "Fake payment proof", other: "Scam email", none: "Scam email",
};

/**
 * The card's one line: our own plain copy per category (QA1-P1-12). Gemini Nano's own advice and red-flag
 * reasons are shown only inside "Why is this a scam?". No facts we can't stand behind.
 */
const SCAM_LINE: Record<CheckResult["category"], string> = {
  fake_prize: "Real prizes never ask you to pay a fee or send a code. Don’t reply or send anything.",
  account_blocked: "Banks and wallets never ask for your PIN or a code in a message. Don’t reply. Call the helpline printed on your card.",
  family_emergency: "Someone may be pretending to be family. Call them on the number you already have before you send any money.",
  courier_fee: "Don’t pay a delivery fee from a message. Check with the courier yourself, on their own number.",
  fake_job: "Real jobs don’t ask you to pay to start. Don’t send money or copies of your documents.",
  fake_payment: "Don’t hand anything over until the money shows in your own bank or wallet app.",
  investment: "Big, sure profits are a common trick. Don’t send money.",
  phishing_link: "This link may lead to a fake website. Don’t open it or type any password or code.",
  other: "This has the signs of a scam. Don’t reply, pay or share any code.",
  none: "This has the signs of a scam. Don’t reply, pay or share any code.",
};
const CHECK_LINE = "Don’t send money or codes yet. Check with the person or company yourself, on a number you already trust.";

/** One plain next step for the card body. */
export function cardLine(r: Pick<CheckResult, "verdict" | "category">): string {
  return r.verdict === "scam" ? SCAM_LINE[r.category] : CHECK_LINE;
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

const COPY: Record<CardVariant, Copy> = {
  chat: {
    checking: "ScamShield is checking this message\u2026",
    title: (r) => verdictTitle(r),
    body: (r, off, n = 1) => `${cardLine(r)}${r.verdict === "scam" && off ? (n > 1 ? " We\u2019ve turned off the links." : " We\u2019ve turned off the link.") : ""}`,
    reportRows: ["Report the number to PTA."],
    notScam: (restored) => `You marked this as safe.${restored ? " Links are back on." : ""}`,
    loading: "Asking Gemini in the cloud for more detail. Names and numbers are masked first.",
    ask: { line: "Names and numbers are masked first.", yes: "Send the masked copy", no: "Not now" },
    paused: "",
    region: (label) => `ScamShield warning: ${label}`,
  },
  email: {
    checking: "ScamShield is checking this email on your laptop\u2026",
    title: (r) => (r.verdict === "scam" ? EMAIL_TITLE[r.category] : "This email has warning signs"),
    body: (r, off) => {
      const text = cardLine(r);
      return `${text}${r.verdict === "scam" && off ? " We\u2019ve disabled the links in this email." : ""}`;
    },
    // An email has no number to report (QA2-P2-03).
    reportRows: ["Report it as phishing in Gmail: open the three-dot menu next to Reply, then choose Report phishing."],
    notScam: () => "Thanks. We won\u2019t warn you about this email again.",
    loading: "Asking Gemini for a second opinion, with names and numbers masked\u2026",
    ask: { line: "Names and numbers are masked first.", yes: "Send the masked copy", no: "Not now" },
    paused: "Second opinions are paused right now. Your laptop\u2019s verdict still stands.",
    region: () => "ScamShield warning",
  },
};

/**
 * Ask-before-cloud: one button, and (when known) exactly the masked text a tap would send, so nothing leaves
 * this laptop before the user has seen it (QA1-P0-01).
 */
function askBlock(c: Copy, preview?: string): string {
  // QA4-P2-07: the same question the web app asks, inline. Nothing leaves this laptop until "Send the masked copy".
  const yes = `<button class="btn" data-action="ask">Send the masked copy</button>`;
  const no = `<button class="btn ghost" data-action="less">${c.ask.no ?? "Not now"}</button>`;
  const box = preview
    ? `<p class="note" id="ss-ask-q">${CLOUD_SMALL}Send a masked copy to Gemini in the cloud for a second opinion? This is exactly what it will see:</p><div class="sent ask-preview" aria-describedby="ss-ask-q">${maskedChips(preview)}</div>`
    : `<p class="note" id="ss-ask-q">${CLOUD_SMALL}Send a masked copy to Gemini in the cloud for a second opinion? ${c.ask.line}</p>`;
  return `<div class="opinion ask" role="group" aria-labelledby="ss-ask-q">${box}<div class="acts" style="margin-top:0">${yes}${no}</div></div>`;
}

/**
 * Asking is off: say once, under the buttons, that this button sends a masked copy to the cloud (QA4-P2-07). It
 * names the button (QA5-P2-03) and the button points back at it with aria-describedby.
 */
const cloudHint = (button: string) =>
  `<b>${button}</b> sends a masked copy to Gemini in the cloud for a second opinion. Names and numbers are hidden first.`;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const LAPTOP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>`;
const CLOUD_SMALL = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/></svg>`;
const CLOUD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/></svg>`;

/** Stage-0 card while the on-device check runs (QA2-P1-01). */
const PENDING_TAG = `<span class="tag neutral pending" role="status"><span class="dot" aria-hidden="true"></span>Quick check, still checking on this laptop</span>`;
/** Phase 8: Gemini Nano's verdict is in; its red flags and advice are still being written (result.partial). */
const EARLY_TAG = `<span class="tag local pending" role="status">${LAPTOP}Checked on this laptop, details still coming</span>`;

export function sourceTag(source: CheckResult["source"]): string {
  if (source === "on-device") return `<span class="tag local">${LAPTOP}Checked on this laptop</span>`;
  if (source === "cloud") return `<span class="tag cloud">${CLOUD}Cloud, masked</span>`;
  return `<span class="tag neutral">Quick check</span>`;
}

const PH_LABEL: Record<string, string> = { PERSON: "Person", PHONE: "Phone", CNIC: "CNIC", ACCOUNT: "Account", CARD: "Card", EMAIL: "Email", IBAN: "IBAN" };
/** Escapes masked text and turns [PHONE_1]-style placeholders into .mask chips ("Phone 1"). */
export function maskedHtml(masked: string): string {
  return esc(masked).replace(/\[(PERSON|PHONE|CNIC|ACCOUNT|CARD|EMAIL|IBAN)_(\d+)\]/g, (_m, k: string, n: string) => `<span class="mask">${PH_LABEL[k]} ${n}</span>`);
}

function opinionBlock(v: Extract<CardView, { kind: "verdict" }>, c: Copy): string {
  // A release built without cloud says so plainly instead of "paused".
  const pausedCopy = CLOUD_BUILD ? c.paused : CLOUD_OFF_COPY;
  const paused = pausedCopy ? `<p class="note" role="status">${pausedCopy}</p>` : "";
  if (!v.cloudEnabled) return paused;
  const o = v.opinion;
  if (o.status === "idle") return v.askBeforeCloud ? askBlock(c, v.cloudPreview) : "";
  if (o.status === "loading") return `<div class="loading" role="status"><span class="dot"></span>${c.loading}</div>`;
  if (o.status === "error") {
    if (o.code === "cloud_disabled") return paused;
    if (o.code === "offline") return `<p class="note" role="status">You’re offline. More detail needs the internet. The check on this laptop still stands.</p>`;
    if (o.code === "privacy") return `<p class="note" role="status">We didn’t send this message for more detail because we couldn’t hide every name and number.</p>`;
    if (o.code === "ask_first") return askBlock(c, v.cloudPreview);
    // Out of quota even after the fast-model retry: say so plainly, no "Try again" (it would fail the same way).
    if (o.code === "busy") return `<p class="note" role="status">Gemini in the cloud has hit its daily limit. The check on this laptop still works.</p>`;
    return `<div class="opinion"><p class="note" role="status">We couldn’t get more detail right now. Only masked text was sent.</p><div class="acts" style="margin-top:0"><button class="btn ghost" data-action="retry">Try again</button></div></div>`;
  }
  const op = o.opinion;
  const VERDICT_WORD = { scam: "a scam", suspicious: "worth checking first", safe: "probably safe" } as const;
  const differs = op.verdict !== v.result.verdict ? `<p>The second opinion thinks this message is ${VERDICT_WORD[op.verdict]}.</p>` : "";
  const steps = op.steps.length ? `<ol class="steps">${op.steps.map((s) => `<li><span>${esc(s)}</span></li>`).join("")}</ol>` : "";
  return `<div class="opinion">
    <div class="head"><span class="tag cloud">${CLOUD}Second opinion, masked</span></div>
    <b>${esc(op.title)}</b>
    ${differs}
    ${op.explanation ? `<p>${esc(op.explanation)}</p>` : ""}
    ${steps}
    <details><summary>See what was sent</summary><div class="sent">${maskedHtml(op.maskedPayload)}</div></details>
  </div>`;
}

function reportBlock(v: Extract<CardView, { kind: "verdict" }>, c: Copy): string {
  const rows = v.opinion.status === "ready" && v.opinion.opinion.reportTo.length ? v.opinion.opinion.reportTo : c.reportRows;
  const share = v.reportable !== false ? `<div class="share"><button class="btn ghost" data-action="report">Share a masked copy with ScamShield</button></div>` : "";
  // A plain list: these are things to do yourself, not buttons (QA2-P2-03).
  return `<div class="report" id="ss-report"><h4>Report it</h4><ul class="report-list">${rows.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>${share}</div>`;
}

/** Masked text with .mask chips for every placeholder (core splitMasked; labels "Person 1", "Link: x.top"). */
export function maskedChips(masked: string): string {
  return splitMasked(masked)
    .map((p) => (p.placeholder ? `<span class="mask" aria-label="${esc(`${p.placeholder.label}, ${p.placeholder.aria}`)}">${esc(p.placeholder.label)}</span>` : esc(p.text)))
    .join("");
}

const REPORT_ERROR: Record<ReportError, string> = {
  offline: "You’re offline. Connect to the internet to share this report.",
  "permission-denied": "We couldn’t share this because it may still contain private details. Hide any names or numbers and try again.",
  unauthenticated: "We couldn’t connect to ScamShield right now. Try again in a minute.",
  error: "Something went wrong while sharing. Nothing was shared. Try again.",
};

/** report-flow.md section 2, extension variant (inline in the card; "Where you got it" is set from the site). */
export function reportPanel(r: ReportState): string {
  const title = (t: string) => `<h4 id="ss-rp-title" tabindex="-1">${t}</h4>`;
  const close = (label: string) => `<div class="acts"><button class="btn ghost" data-action="report-cancel">${label}</button></div>`;
  const wrap = (inner: string, extra = "") => `<div class="rp${extra}" id="ss-report-panel" role="group" aria-labelledby="ss-rp-title">${inner}</div>`;
  switch (r.status) {
    case "closed":
      return "";
    case "loading":
      return wrap(`${title("Check what will be shared")}<div class="loading" role="status"><span class="dot"></span>Hiding names and numbers on this laptop…</div>`);
    case "off":
      return wrap(`${title("Sharing reports is turned off.")}<p class="note" role="status">You can turn it on in the ScamShield popup. Nothing has been shared.</p>${close("Close")}`);
    case "refused":
      return wrap(`${title("Check what will be shared")}<p class="note" role="status">We couldn’t prepare a safe copy of this message, so it can’t be shared. Nothing has been shared.</p>${close("Close")}`);
    case "failed":
      return wrap(`${title("Check what will be shared")}<p class="note" role="status">${REPORT_ERROR.error}</p><div class="acts"><button class="btn" data-action="report-retry">Try again</button><button class="btn ghost" data-action="report-cancel">Close</button></div>`);
    case "done":
      return wrap(
        r.already
          ? `${title("You’ve already shared this one. Thank you.")}${close("Done")}`
          : `${title("Thank you. Your report is shared.")}<p class="note">It will appear on Scams this week with the details hidden.</p>${close("Done")}`,
        " done",
      ).replace('role="group"', 'role="status" aria-live="polite"');
  }
  const p = r.preview;
  const blocked = p.hasLongNumber || !r.online || !!r.sending;
  const status = !r.online ? REPORT_ERROR.offline : r.error ? REPORT_ERROR[r.error] : "";
  const send = r.sending
    ? `<button class="btn" data-action="report-send" disabled aria-busy="true">Sharing…</button>`
    : r.error && r.error !== "offline"
      ? `<button class="btn" data-action="report-send"${blocked ? " disabled" : ""}>Try again</button>`
      : `<button class="btn" data-action="report-send"${blocked ? " disabled" : ""}>Share this report</button>`;
  return wrap(`<div class="rp-scroll">
      ${title("Check what will be shared")}
      <p class="cap">${CLOUD}This is all that will be shared</p>
      <div class="box cloud">${maskedChips(p.maskedText)}</div>
      <p class="legend">Blue boxes hide names, numbers and accounts. Links keep only the website name.</p>
      ${p.truncated ? `<p class="legend">Long messages are shortened to the first part.</p>` : ""}
      <dl class="rows">
        <div><dt>Kind of scam:</dt><dd>${esc(CATEGORY_LABEL[p.category])}</dd></div>
        <div><dt>Where you got it:</dt><dd>${esc(p.site === "whatsapp" ? SITE_LABEL.whatsapp : SITE_LABEL.gmail)}</dd></div>
        <div><dt>Language:</dt><dd>${esc(LANGUAGE_LABEL[p.language])}</dd></div>
      </dl>
      <form class="hide" data-form="report-hide">
        <label for="ss-hide">Anything else to hide?</label>
        <div class="hide-row"><input id="ss-hide" name="word" type="text" maxlength="60" autocomplete="off" spellcheck="false" placeholder="Type a name or word"><button class="btn ghost" type="submit">Hide it</button></div>
      </form>
      ${p.hasLongNumber ? `<p class="warn" role="alert">This still has a long number in it. Type it into “Anything else to hide?” first.</p>` : ""}
      <p class="priv">Your name, number and account are never included. Nobody can see who reported it.</p>
    </div>
    <p class="note rp-status" role="status" aria-live="polite">${status}</p>
    <div class="acts rp-acts">${send}<button class="btn ghost" data-action="report-cancel">Don’t share</button></div>`);
}

export function cardMarkup(view: CardView): string {
  const variant = view.variant ?? "chat";
  const c = COPY[variant];
  const wrap = `<div class="wrap ${variant}">`;
  if (view.kind === "checking")
    return `${wrap}<div class="checking" role="status"><span class="dot" aria-hidden="true"></span>${c.checking}</div></div>`;

  if (view.kind === "not-scam")
    return `${wrap}<div class="collapsed" role="region" aria-label="ScamShield note"><span>${c.notScam(view.linksRestored)}</span><button class="btn text" data-action="undo">Undo</button></div></div>`;

  const r = view.result;
  const scam = r.verdict === "scam";
  const label = scam ? "Scam" : "Check first";
  const title = c.title(r);
  const text = c.body(r, view.linksOff, view.linkCount);
  const pending = !!view.pending;
  const why = scam ? "Why is this a scam?" : "Why should I be careful?";
  const notScam = scam ? "It’s not a scam" : "It’s safe";
  const secondTag = view.opinion.status === "ready" ? `<span class="tag cloud">${CLOUD}Second opinion, masked</span>` : "";
  const flags = r.redFlags.length
    ? `<h4 id="ss-more-h" tabindex="-1">What gave it away</h4><ol class="flags">${r.redFlags.map((f) => `<li><span>${esc(f.reason)} <span class="quote">“${esc(f.quote)}”</span></span></li>`).join("")}</ol>`
    : "";
  // Gemini Nano's own advice: only here, under its own heading, never as the card's main line (QA1-P1-12),
  // and not once a second opinion is shown (one plain set of next steps, QA2-P2-04). Not for rules results.
  const advice = r.source !== "rules" && !r.partial && view.opinion.status !== "ready" && r.advice && r.advice.trim() !== text.trim()
    ? `<div class="advice"><h4${flags ? "" : ' id="ss-more-h" tabindex="-1"'}>What the check on this laptop said</h4><p class="note">${esc(r.advice)}</p></div>`
    : "";
  const report = view.reportable !== false ? (view.report ?? { status: "closed" }) : ({ status: "closed" } as const);
  // Only when the button itself would call the cloud (asking is off, nothing fetched yet).
  const hint = !pending && !view.expanded && view.cloudEnabled && !view.askBeforeCloud && view.opinion.status === "idle";
  const reporting = report.status !== "closed";
  // While Gemini Nano is still checking: only the rules' red flags, no cloud, no report yet.
  const opinion = pending ? "" : `<div id="ss-opinion" tabindex="-1" aria-live="polite">${opinionBlock(view, c)}</div>`;
  const more = view.expanded && !reporting
    ? `<div class="more" id="ss-more">${flags || advice || pending ? "" : '<span id="ss-more-h" tabindex="-1" class="sr">More about this warning</span>'}${flags}${advice}${opinion}${pending ? "" : reportBlock(view, c)}<div><button class="btn ghost" data-action="less">Show less</button></div></div>`
    : "";
  const reportBtn = !pending && view.reportable !== false
    ? `<button class="btn ghost" data-action="report" aria-expanded="${reporting}" aria-controls="ss-report-panel">Report</button>`
    : "";

  return `${wrap}<div class="guard${scam ? "" : " amber"}" role="region" aria-label="${c.region(label)}">
    <span class="stamp mini${scam ? "" : " amber"}"><span class="big">${label}</span></span>
    <div>
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      ${view.timedOut ? `<p class="note busy">Gemini Nano is busy on this laptop, so this is a quick check only.</p>` : ""}
      <div class="acts">
        <button class="btn" data-action="explain" aria-expanded="${view.expanded && !reporting}" aria-controls="ss-more"${hint ? ' aria-describedby="ss-cloud-hint"' : ""}>${why}</button>
        ${reportBtn}
        ${pending ? "" : `<button class="btn ghost" data-action="not-scam">${notScam}</button>`}
      </div>
      ${hint ? `<p class="note hint" id="ss-cloud-hint">${CLOUD_SMALL}${cloudHint(esc(why))}</p>` : ""}
      ${more}${reportPanel(report)}
      <div class="meta"><span>ScamShield</span><span class="tags">${pending ? (r.partial && r.source === "on-device" ? EARLY_TAG : PENDING_TAG) : sourceTag(r.source)}${secondTag}</span></div>
    </div>
  </div></div>`;
}

export const CARD_TAG = "scamshield-card";

/** A card host inserted into the page. Shadow root is closed so page scripts and CSS can't reach it. */
export class WarningCard {
  readonly host: HTMLElement;
  private root: ShadowRoot;
  private view: CardView = { kind: "checking" };

  constructor(doc: Document, id: string, private onAction: (a: CardAction, data?: string) => void, variant: CardVariant = "chat") {
    this.host = doc.createElement(CARD_TAG);
    this.host.setAttribute("data-ss-for", id);
    this.host.setAttribute("data-variant", variant);
    this.root = this.host.attachShadow({ mode: "closed" });
    this.root.addEventListener("click", (e) => {
      const btn = (e.target as Element).closest<HTMLElement>("[data-action]");
      if (btn && !(btn as HTMLButtonElement).disabled) this.onAction(btn.dataset.action as CardAction);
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

  get state(): CardView {
    return this.view;
  }

  render(view: CardView, focus?: CardFocus) {
    this.view = view;
    // Re-rendering replaces the shadow content; keep keyboard focus where it was (QA2-P1-03).
    const active = this.root.activeElement as HTMLElement | null;
    const keep = active ? (active.id ? `#${active.id}` : active.dataset.action ? `[data-action="${active.dataset.action}"]` : null) : null;
    this.root.innerHTML = `<style>${CARD_CSS}</style>${cardMarkup(view)}`;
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

  /** For tests and screenshots only. */
  get _shadow(): ShadowRoot {
    return this.root;
  }
}
