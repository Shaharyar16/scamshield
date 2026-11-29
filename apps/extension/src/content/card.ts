// The warning card (design: .guard in docs/design/04-chat.html; copy: docs/features/whatsapp-warning.md §2).
// `cardMarkup(view)` is pure (unit-tested); `WarningCard` owns a closed shadow root and wires the buttons.

import type { CheckResult, SecondOpinion } from "@scamshield/core";
import type { ErrorCode } from "../lib/messages.ts";
import { CATEGORY_LABEL } from "../lib/labels.ts";
import { CARD_CSS } from "./cardStyles.ts";

export type OpinionState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; opinion: SecondOpinion }
  | { status: "error"; code: ErrorCode };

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
    }
  | { kind: "not-scam"; linksRestored: boolean; result: CheckResult }
) & { variant?: CardVariant };

export type CardAction = "explain" | "report" | "not-scam" | "undo" | "less" | "ask" | "retry";

/** Gmail titles (gmail.md section 2). */
const EMAIL_TITLE: Record<CheckResult["category"], string> = {
  fake_prize: "Fake prize email", account_blocked: "Fake account warning", courier_fee: "Fake delivery fee",
  fake_job: "Fake job offer", investment: "Too-good investment", phishing_link: "Fake login link",
  family_emergency: "Family emergency request", fake_payment: "Fake payment proof", other: "Scam email", none: "Scam email",
};

interface Copy {
  checking: string;
  title(r: CheckResult): string;
  body(r: CheckResult, linksOff: boolean): string;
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
    title: (r) => CATEGORY_LABEL[r.category === "none" ? "other" : r.category],
    body: (r, off) => `${r.advice}${r.verdict === "scam" && off ? " We\u2019ve turned off the link." : ""}`,
    notScam: (restored) => `You marked this as safe.${restored ? " Links are back on." : ""}`,
    loading: "Asking Gemini in the cloud for more detail. Names and numbers are masked first.",
    ask: { line: "Names and numbers are masked first.", yes: "Ask Gemini for more detail" },
    paused: "",
    region: (label) => `ScamShield warning: ${label}`,
  },
  email: {
    checking: "ScamShield is checking this email on your laptop\u2026",
    title: (r) => (r.verdict === "scam" ? EMAIL_TITLE[r.category] : "This email has warning signs"),
    body: (r, off) => {
      const text = [r.redFlags[0]?.reason, r.advice].filter(Boolean).join(" ");
      return `${text}${r.verdict === "scam" && off ? " We\u2019ve disabled the links in this email." : ""}`;
    },
    notScam: () => "Thanks. We won\u2019t warn you about this email again.",
    loading: "Asking Gemini for a second opinion, with names and numbers masked\u2026",
    ask: { line: "Get a second opinion from Gemini with names and numbers masked?", yes: "Get a second opinion", no: "No thanks" },
    paused: "Second opinions are paused right now. Your laptop\u2019s verdict still stands.",
    region: () => "ScamShield warning",
  },
};

function askBlock(c: Copy): string {
  if (c.ask.no)
    return `<div class="opinion"><p class="note">${c.ask.line}</p><div class="acts" style="margin-top:0"><button class="btn ghost" data-action="ask">${c.ask.yes}</button><button class="btn ghost" data-action="less">${c.ask.no}</button></div></div>`;
  return `<div class="opinion"><div class="acts" style="margin-top:0"><button class="btn ghost" data-action="ask">${c.ask.yes}</button></div><p class="note">${c.ask.line}</p></div>`;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const LAPTOP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>`;
const CLOUD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/></svg>`;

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
  const paused = c.paused ? `<p class="note" role="status">${c.paused}</p>` : "";
  if (!v.cloudEnabled) return paused;
  const o = v.opinion;
  if (o.status === "idle") return v.askBeforeCloud ? askBlock(c) : "";
  if (o.status === "loading") return `<div class="loading" role="status"><span class="dot"></span>${c.loading}</div>`;
  if (o.status === "error") {
    if (o.code === "cloud_disabled") return paused;
    if (o.code === "offline") return `<p class="note" role="status">You’re offline. We’ll get more detail when you’re back online.</p>`;
    if (o.code === "privacy") return `<p class="note" role="status">We didn’t send this message for more detail because we couldn’t hide every name and number.</p>`;
    if (o.code === "ask_first") return askBlock(c);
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

function reportBlock(v: Extract<CardView, { kind: "verdict" }>): string {
  const rows = v.opinion.status === "ready" && v.opinion.opinion.reportTo.length ? v.opinion.opinion.reportTo : ["Report the number to PTA."];
  return `<div class="report" id="ss-report"><h4>Report it</h4>${rows.map((r) => `<div>${esc(r)}</div>`).join("")}</div>`;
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
  const text = c.body(r, view.linksOff);
  const why = scam ? "Why is this a scam?" : "Why should I be careful?";
  const notScam = scam ? "It’s not a scam" : "It’s safe";
  const secondTag = view.opinion.status === "ready" ? `<span class="tag cloud">${CLOUD}Second opinion, masked</span>` : "";
  const flags = r.redFlags.length
    ? `<h4>What gave it away</h4><ol class="flags">${r.redFlags.map((f) => `<li><span>${esc(f.reason)} <span class="quote">“${esc(f.quote)}”</span></span></li>`).join("")}</ol>`
    : "";
  const more = view.expanded
    ? `<div class="more" id="ss-more">${flags}${opinionBlock(view, c)}${reportBlock(view)}<div><button class="btn ghost" data-action="less">Show less</button></div></div>`
    : "";

  return `${wrap}<div class="guard${scam ? "" : " amber"}" role="region" aria-label="${c.region(label)}">
    <span class="stamp mini${scam ? "" : " amber"}"><span class="big">${label}</span></span>
    <div>
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      <div class="acts">
        <button class="btn" data-action="explain" aria-expanded="${view.expanded}" aria-controls="ss-more">${why}</button>
        <button class="btn ghost" data-action="report">Report</button>
        <button class="btn ghost" data-action="not-scam">${notScam}</button>
      </div>
      ${more}
      <div class="meta"><span>ScamShield</span><span class="tags">${sourceTag(r.source)}${secondTag}</span></div>
    </div>
  </div></div>`;
}

export const CARD_TAG = "scamshield-card";

/** A card host inserted into the page. Shadow root is closed so page scripts and CSS can't reach it. */
export class WarningCard {
  readonly host: HTMLElement;
  private root: ShadowRoot;
  private view: CardView = { kind: "checking" };

  constructor(doc: Document, id: string, private onAction: (a: CardAction) => void, variant: CardVariant = "chat") {
    this.host = doc.createElement(CARD_TAG);
    this.host.setAttribute("data-ss-for", id);
    this.host.setAttribute("data-variant", variant);
    this.root = this.host.attachShadow({ mode: "closed" });
    this.root.addEventListener("click", (e) => {
      const btn = (e.target as Element).closest<HTMLElement>("[data-action]");
      if (btn) this.onAction(btn.dataset.action as CardAction);
    });
  }

  /** Large-text mode (large-text.md): the shadow CSS scales from the host attribute. */
  setLarge(large: boolean) {
    if (large) this.host.dataset.text = "large";
    else delete this.host.dataset.text;
  }

  get state(): CardView {
    return this.view;
  }

  render(view: CardView, focus?: CardAction | "report-section") {
    this.view = view;
    this.root.innerHTML = `<style>${CARD_CSS}</style>${cardMarkup(view)}`;
    if (focus === "report-section") this.root.getElementById("ss-report")?.scrollIntoView?.({ block: "nearest" });
    else if (focus) this.root.querySelector<HTMLElement>(`[data-action="${focus}"]`)?.focus();
  }

  /** For tests and screenshots only. */
  get _shadow(): ShadowRoot {
    return this.root;
  }
}
