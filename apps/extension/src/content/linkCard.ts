// Link check card + click guard (link-check.md section 3). Pure markup (unit-tested) and two shadow-DOM hosts.
// All sizes are em from the host's font-size, so large-text mode (host data-text="large") scales everything.

import { UI_LANG_META, type LinkCheck, type LinkReason, type UiLang } from "@scamshield/core";
import { t, tr, type StringKey } from "../i18n/strings.ts";

export type CloudState = { status: "hidden" } | { status: "idle" } | { status: "loading" } | { status: "error"; busy?: boolean } | { status: "done"; sent: string };

export interface LinkView {
  check: LinkCheck;
  /** The link sits in a message ScamShield already called a scam (links there are turned off). */
  inScam: boolean;
  /** An on-device read is running. */
  modelPending: boolean;
  cloud: CloudState;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const LAPTOP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>`;
const CLOUD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/></svg>`;

/** Link reason in the UI language (English matches core's linkReasonText; a test keeps them equal). */
export function linkReason(r: { id: LinkReason; detail?: string }, lang: UiLang = "en"): string {
  return t(lang, `link.reason.${r.id}` as StringKey, { d: r.detail ?? "" });
}

/** Card title and next step per risk (English matches core's LINK_CARD). */
export function linkCardCopy(risk: LinkCheck["risk"], lang: UiLang = "en"): { title: string; next: string } {
  return { title: t(lang, `link.${risk}.title` as StringKey), next: t(lang, `link.${risk}.next` as StringKey) };
}

export function linkTitle(v: LinkView, lang: UiLang = "en"): string {
  return v.inScam ? t(lang, "link.inScamTitle") : linkCardCopy(v.check.risk, lang).title;
}

/** Screen-reader summary (aria-describedby can't cross the shadow boundary). */
export function linkSummary(v: LinkView, lang: UiLang = "en"): string {
  const n = v.check.reasons.length;
  const title = lang === "en" ? linkTitle(v, lang).toLowerCase() : linkTitle(v, lang);
  const count = n === 0 ? t(lang, "link.summary.none") : t(lang, n === 1 ? "link.summary.one" : "link.summary.many", { n });
  return t(lang, "link.summary", { title, count });
}

/** Wrapper that gives the card its own direction and language, whatever the page uses. */
const dirAttrs = (lang: UiLang) => `dir="${UI_LANG_META[lang].dir}" lang="${UI_LANG_META[lang].lang}"`;

export function linkCardMarkup(v: LinkView, mode: "hover" | "guard", lang: UiLang = "en"): string {
  const s = tr(lang);
  const c = v.check;
  const copy = linkCardCopy(c.risk, lang);
  const tag = c.risk === "high" ? `<span class="tag red">${s("link.tag.high")}</span>` : c.risk === "check" ? `<span class="tag amber">${s("link.tag.check")}</span>` : `<span class="tag local">${s("link.tag.low")}</span>`;
  const reasons = c.reasons.slice(0, 3).map((r) => `<li>${esc(linkReason(r, lang))}</li>`).join("");
  // Model / cloud output: shown as returned, in its own direction.
  const model = c.modelReason ? `<p class="model" dir="auto">${esc(c.modelReason)}</p>` : "";
  const pending = v.modelPending ? `<p class="pending" role="status">${s("link.pending")}</p>` : "";
  // A cloud answer replaces the next-step line.
  const next = c.source === "cloud" ? "" : `<p class="next">${esc(copy.next)}</p>`;
  const domain = (d: string) => `<bdi dir="ltr">${esc(d)}</bdi>`;
  let cloud = "";
  if (v.cloud.status === "idle")
    cloud = `<div class="cloud"><button class="btn ghost" data-act="ask-cloud">${s("link.askCloud")}</button><p class="hint">${t(lang, "link.askHint", { domain: domain(c.domain) })}</p></div>`;
  else if (v.cloud.status === "loading") cloud = `<p class="hint" role="status">${s("link.asking")}</p>`;
  else if (v.cloud.status === "error" && v.cloud.busy) cloud = `<p class="hint" role="status">${s("card.opinion.busy")}</p>`;
  else if (v.cloud.status === "error") cloud = `<p class="hint" role="status">${s("link.cloudError")}</p>`;
  const where = c.source === "cloud"
    ? `<span class="tag cloud">${CLOUD}${s("card.tag.cloud")}</span>`
    : `<span class="tag local">${LAPTOP}${s("card.tag.local")}</span><span>${s("link.inMs", { n: Math.max(1, c.latencyMs) })}</span>`;
  const guardActs = mode === "guard"
    ? `<div class="acts"><button class="btn" data-act="stay" autofocus>${s("link.dontOpen")}</button><button class="btn ghost" data-act="open">${s("link.openAnyway")}</button></div>`
    : "";
  return `<div class="card ${c.risk}${mode === "guard" ? " guard" : ""}" ${dirAttrs(lang)}>
    <div class="head"><h2 id="ss-link-title">${esc(linkTitle(v, lang))}</h2>${tag}</div>
    ${c.domain ? `<p class="domain" dir="ltr">${esc(c.domain)}</p>` : ""}
    ${v.inScam ? `<p class="line">${s("link.inScamLine")}</p>` : ""}
    ${reasons ? `<ul>${reasons}</ul>` : ""}
    ${pending}${model}${next}${cloud}${guardActs}
    <div class="meta">${where}</div>
  </div>`;
}

/** Click guard for a link in a message that is still being checked (QA2-P1-01). Esc / default = don't open. */
export function pendingGuardMarkup(domain: string, lang: UiLang = "en"): string {
  const s = tr(lang);
  return `<div class="card check guard" ${dirAttrs(lang)}>
    <div class="head"><h2 id="ss-link-title">${s("link.stillChecking")}</h2></div>
    ${domain ? `<p class="domain" dir="ltr">${esc(domain)}</p>` : ""}
    <p class="next">${s("link.waitLine")}</p>
    <div class="acts"><button class="btn" data-act="stay" autofocus>${s("link.dontOpen")}</button><button class="btn ghost" data-act="open">${s("link.openAnyway")}</button></div>
  </div>`;
}

export const LINK_CSS = `
:host{all:initial;font-size:16px;color-scheme:light}
:host([data-text="large"]){font-size:20px}
*{box-sizing:border-box;margin:0;padding:0}
.card{font-family:'ScamShield Fira Sans','Fira Sans',system-ui,sans-serif;color:#1B2A35;line-height:1.45;width:min(20em,calc(100vw - 16px));
  background:#fff;border:1px solid #D3D9D3;border-inline-start:5px solid #1E7A4C;border-radius:.75em;padding:.875em 1em .75em;
  box-shadow:0 6px 18px rgba(27,42,53,.10);display:grid;gap:.5em;animation:fade .12s ease-out}
:host([data-text="large"]) .card{width:min(20em,calc(100vw - 16px))}
.card.high{border-inline-start-color:#C4162A} .card.check{border-inline-start-color:#E3A21A}
@keyframes fade{from{opacity:0}}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:.625em}
h2{font-family:'ScamShield Bitter','Bitter',Georgia,serif;font-weight:700;font-size:1.0625em;line-height:1.2;letter-spacing:-.01em}
.domain{font-weight:600;font-size:.9375em;word-break:break-all}
.line,.next,.model{font-size:.875em}
.next{color:#1B2A35}
.model{color:#1B2A35;background:#EEF1EC;border-radius:.5em;padding:.375em .625em}
ul{list-style:disc;padding-inline-start:1.125em;display:grid;gap:.25em;font-size:.875em;color:#4A5A66}
.pending,.hint{font-size:.8125em;color:#4A5A66}
.cloud{display:grid;gap:.375em}
.tag{display:inline-flex;align-items:center;gap:.375em;height:1.625em;padding:0 .625em;border-radius:.8125em;font-size:.75em;font-weight:500;white-space:nowrap;flex:none}
.tag svg{width:1.1em;height:1.1em}
.tag.red{background:#FBEAEC;color:#C4162A} .tag.amber{background:#FDF3DC;color:#A86F00}
.tag.local{background:#E3F1E8;color:#1E7A4C} .tag.cloud{background:#E7EFF9;color:#2F6DB5}
.meta{display:flex;align-items:center;gap:.5em;padding-top:.5em;border-top:1px solid #D3D9D3;font-size:.78125em;color:#4A5A66}
.meta .tag{font-size:1em}
.btn{font:inherit;font-size:.875em;font-weight:500;display:inline-flex;align-items:center;justify-content:center;min-height:2.25em;padding:0 .875em;border-radius:.4375em;
  border:1px solid #1B2A35;background:#1B2A35;color:#fff;cursor:pointer;white-space:nowrap}
.btn.ghost{background:transparent;color:#1B2A35;border-color:#C2CAC3}
.acts{display:flex;gap:.5em;flex-wrap:wrap;margin-top:.25em}
:focus-visible{outline:2px solid #1B2A35;outline-offset:2px}
dialog{border:0;padding:0;background:transparent;margin:auto;max-width:calc(100vw - 16px)}
dialog::backdrop{background:rgba(27,42,53,.4)}
.card.guard{width:min(25em,calc(100vw - 16px))}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
:host([lang="ur"]) .card{font-family:'ScamShield Nastaliq','ScamShield Fira Sans','Fira Sans',system-ui,sans-serif;line-height:2}
:host([lang="ur"]) h2{font-family:'ScamShield Nastaliq','ScamShield Bitter','Bitter',Georgia,serif;line-height:1.9;letter-spacing:0}
:host([lang="ur"]) .tag{height:auto;min-height:1.625em;line-height:1.8;padding-block:.0625em .1875em}
:host([lang="ur"]) .btn{line-height:1.9;padding-block:.125em .25em}
:host([lang="ur"]) .card{width:min(22em,calc(100vw - 16px))}
:host([lang="ur"]) .card.guard{width:min(26em,calc(100vw - 16px))}
`;

function setHostLang(host: HTMLElement, lang: UiLang) {
  host.setAttribute("dir", UI_LANG_META[lang].dir);
  host.setAttribute("lang", UI_LANG_META[lang].lang);
}

/** Floating hover card. One per page; fixed position next to the link. */
export class LinkCardHost {
  readonly host: HTMLElement;
  private root: ShadowRoot;
  private body: HTMLElement;
  private live: HTMLElement;

  private lang: UiLang = "en";

  constructor(private doc: Document, onAction: (act: string) => void) {
    this.host = doc.createElement("scamshield-link-card");
    this.host.setAttribute("style", "position:fixed;z-index:2147483646;top:0;left:0;display:none");
    this.root = this.host.attachShadow({ mode: "open" });
    this.root.innerHTML = `<style>${LINK_CSS}</style><div class="body"></div><div class="sr" aria-live="polite"></div>`;
    this.body = this.root.querySelector(".body") as HTMLElement;
    this.live = this.root.querySelector(".sr") as HTMLElement;
    this.root.addEventListener("click", (e) => {
      const act = (e.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act;
      if (act) onAction(act);
    });
  }

  setLarge(large: boolean) {
    if (large) this.host.dataset.text = "large";
    else delete this.host.dataset.text;
  }

  /** UI language: the host carries its own dir + lang (never the page's). */
  setLang(lang: UiLang) {
    this.lang = lang;
    setHostLang(this.host, lang);
  }

  get open(): boolean {
    return this.host.style.display !== "none";
  }

  show(v: LinkView, anchor: Element) {
    if (!this.host.isConnected) this.doc.body.appendChild(this.host);
    setHostLang(this.host, this.lang);
    this.body.innerHTML = linkCardMarkup(v, "hover", this.lang);
    const summary = linkSummary(v, this.lang);
    if (this.live.textContent !== summary) this.live.textContent = summary;
    this.host.style.display = "block";
    this.place(anchor);
  }

  /** 8px below the link, flipped above when there's no room, clamped 8px inside the viewport. */
  place(anchor: Element) {
    const win = this.doc.defaultView as Window;
    const r = anchor.getBoundingClientRect();
    const box = this.host.getBoundingClientRect();
    const w = box.width || 320;
    const h = box.height || 160;
    let top = r.bottom + 8;
    if (top + h > win.innerHeight - 8) top = Math.max(8, r.top - 8 - h);
    const left = Math.min(Math.max(8, r.left), Math.max(8, win.innerWidth - w - 8));
    this.host.style.top = `${Math.round(top)}px`;
    this.host.style.left = `${Math.round(left)}px`;
  }

  hide() {
    this.host.style.display = "none";
  }

  contains(node: Node | null): boolean {
    return !!node && (node === this.host || this.host.contains(node));
  }

  /** For tests and screenshots. */
  get _shadow(): ShadowRoot {
    return this.root;
  }
}

/** Modal click guard for dangerous links: focus trapped by <dialog>, Esc = "Don't open it". */
export class LinkGuard {
  readonly host: HTMLElement;
  private root: ShadowRoot;
  private lang: UiLang = "en";

  constructor(private doc: Document) {
    this.host = doc.createElement("scamshield-link-guard");
    this.root = this.host.attachShadow({ mode: "open" });
  }

  setLarge(large: boolean) {
    if (large) this.host.dataset.text = "large";
    else delete this.host.dataset.text;
  }

  setLang(lang: UiLang) {
    this.lang = lang;
    setHostLang(this.host, lang);
  }

  /** Resolves true for "Open anyway", false for "Don't open it" / Esc. */
  ask(v: LinkView): Promise<boolean> {
    return this.show(linkCardMarkup(v, "guard", this.lang));
  }

  /** Same dialog for a link in a message ScamShield hasn't finished checking. */
  askPending(domain: string): Promise<boolean> {
    return this.show(pendingGuardMarkup(domain, this.lang));
  }

  private show(markup: string): Promise<boolean> {
    if (!this.host.isConnected) this.doc.body.appendChild(this.host);
    setHostLang(this.host, this.lang);
    this.root.innerHTML = `<style>${LINK_CSS}</style><dialog aria-labelledby="ss-link-title">${markup}</dialog>`;
    const dialog = this.root.querySelector("dialog") as HTMLDialogElement;
    return new Promise((resolve) => {
      const done = (open: boolean) => {
        if (dialog.open && typeof dialog.close === "function") dialog.close();
        this.host.remove();
        resolve(open);
      };
      dialog.addEventListener("cancel", (e) => {
        e.preventDefault();
        done(false);
      });
      dialog.addEventListener("click", (e) => {
        const act = (e.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act;
        if (act === "stay") done(false);
        if (act === "open") done(true);
      });
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      (dialog.querySelector('[data-act="stay"]') as HTMLButtonElement | null)?.focus();
    });
  }

  get _shadow(): ShadowRoot {
    return this.root;
  }
}
