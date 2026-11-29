// Onboarding (docs/features/onboarding.md): pure state + HTML builders, unit-tested. welcome.ts wires them up.

import { labelsFor, type UiLang } from "@scamshield/core";
import { langSwitchHtml } from "../i18n/langSwitch.ts";
import { t, tr, type StringKey } from "../i18n/strings.ts";
import type { ModelStatus, Site } from "../lib/messages.ts";
import type { OnboardingStep, SiteToggles } from "../lib/stats.ts";

export type Step2Kind = "downloadable" | "downloading" | "available" | "unavailable" | "error" | "offline";
/** granted = Chrome lets us read the site; withheld = user restricted site access; declined = said no to our request. */
export type SitePermission = "granted" | "withheld" | "declined";

/** family-circle.md "Protected laptop" join flow (welcome tab #family). */
export interface FamilyFlow {
  stage: "code" | "consent" | "joined";
  code: string;
  label: string;
  familyName?: string;
  error?: string;
  busy?: boolean;
}

export interface WelcomeState {
  step: OnboardingStep;
  /** "family" shows the join flow instead of the 3 steps. */
  view?: "steps" | "family";
  family?: FamilyFlow;
  largeText?: boolean;
  /** UI language (settings.uiLang); English when missing. */
  lang?: UiLang;
  model: ModelStatus;
  /** 0..1 when known (live from our own download, or the last saved value). */
  progress?: number;
  /** Our download call is in flight. */
  downloading: boolean;
  downloadError: boolean;
  online: boolean;
  cloudWhileDownloading: boolean;
  sites: SiteToggles;
  perms: Record<Site, SitePermission>;
  privacyUrl: string;
}

export function step2Kind(s: Pick<WelcomeState, "model" | "downloading" | "downloadError" | "online">): Step2Kind {
  if (s.model === "available") return "available";
  if (s.model === "unavailable") return "unavailable";
  if (s.downloadError) return "error";
  if (!s.online) return "offline";
  if (s.model === "downloading" || s.downloading) return "downloading";
  return "downloadable";
}

const TICK = (color = "#1E7A4C") => `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
const LAPTOP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>`;
const CLOUD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/></svg>`;
/** Padlock: "Masked before anything leaves" is a promise, not a warning, so no red "ban" sign. */
const MASKED = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
const SEAL = `<span class="seal"><svg viewBox="0 0 24 24" fill="none" stroke="#C4162A" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;

/** Fixture s01 (invented). */
export const SAMPLE = "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6-digit code we just sent you before 6 PM today to claim it.";

export const SITE_NAME: Record<Site, string> = { whatsapp: "WhatsApp Web", gmail: "Gmail" };
const SITE_ON: Record<Site, StringKey> = { whatsapp: "common.site.whatsapp.on", gmail: "common.site.gmail.on" };

const langOf = (s: Pick<WelcomeState, "lang">): UiLang => s.lang ?? "en";

function header(step: OnboardingStep, lang: UiLang): string {
  const sw = `<div class="top-r">${langSwitchHtml(lang)}`;
  if (step === "done") return `<header class="top"><div class="mark">${SEAL}ScamShield</div>${sw}</div></header>`;
  const segs = [1, 2, 3].map((n) => `<i class="${n <= step ? "on" : ""}"></i>`).join("");
  return `<header class="top"><div class="mark">${SEAL}ScamShield</div>${sw}<div class="steps"><span>${t(lang, "welcome.stepOf", { n: step })}</span><div class="segs" aria-hidden="true">${segs}</div></div></div></header>`;
}

function step1(lang: UiLang): string {
  const s = tr(lang);
  // The stamp word comes from core (labelsFor); the sample message is invented English text, shown as written.
  return `<h1 tabindex="-1" id="step-heading">${s("welcome.h1")}</h1>
    <ul class="rows">
      <li class="stay">${LAPTOP}<div><b>${s("welcome.stay.b")}</b><span>${s("welcome.stay.text")}</span></div></li>
      <li class="ask">${CLOUD}<div><b>${s("welcome.ask.b")}</b><span>${s("welcome.ask.text")}</span></div></li>
      <li class="masked">${MASKED}<div><b>${s("welcome.masked.b")}</b><span>${s("welcome.masked.text")}</span></div></li>
    </ul>
    <figure class="example" aria-label="${s("welcome.example")}">
      <p class="bub" dir="auto">${SAMPLE}</p>
      <div class="verdict"><span class="stamp mini"><span class="big">${labelsFor(lang).verdictStamp("scam")}</span></span><span class="tag local">${LAPTOP}${s("common.tagLocal")}</span></div>
    </figure>
    <div class="nav"><span></span><button class="btn" data-act="next">${s("common.next")}</button></div>`;
}

export function step2(st: WelcomeState): string {
  const lang = langOf(st);
  const s = tr(lang);
  const kind = step2Kind(st);
  const pct = st.progress !== undefined && st.progress < 1 ? Math.round(st.progress * 100) : undefined;
  const list = `<ul class="checks">
      <li>${TICK()}<span>${st.cloudWhileDownloading ? s("welcome.list.cloud") : s("welcome.list.quick")}</span></li>
      <li>${TICK()}<span>${s("common.noAccount")}</span></li></ul>`;
  let body = "";
  if (kind === "available") {
    body = `<h2 tabindex="-1" id="step-heading">${s("welcome.ready.h")}</h2>
      <p class="ok">${TICK()}<span>${s("welcome.ready.p")}</span></p>`;
  } else if (kind === "unavailable") {
    body = `<h2 tabindex="-1" id="step-heading">${s("welcome.unavail.h")}</h2>
      <p>${s("welcome.unavail.p")}</p>
      <p><a class="link" href="${st.privacyUrl}" target="_blank" rel="noopener">${s("welcome.readSent")}</a></p>`;
  } else {
    const heading = `<h2 tabindex="-1" id="step-heading">${s("common.gettingReady")}</h2>`;
    if (kind === "downloadable")
      body = `${heading}<p>${s("common.dl.needs")}</p>
        <div class="acts"><button class="btn" data-act="download">${s("common.downloadNano")}</button></div>${list}`;
    else if (kind === "downloading")
      body = `${heading}<p>${s("common.dl.downloading")}</p>
        <div class="prog${pct === undefined ? " indeterminate" : ""}" role="progressbar" aria-label="${s("common.downloadAria")}" aria-valuemin="0" aria-valuemax="100"${pct !== undefined ? ` aria-valuenow="${pct}"` : ""}><i${pct !== undefined ? ` style="width:${pct}%"` : ""}></i></div>
        <div class="pk"><span>${s("common.downloading")}</span><span>${pct !== undefined ? `${pct}%` : ""}</span></div>${list}
        <p class="hint">${s("welcome.usually")}</p>`;
    else if (kind === "error")
      body = `${heading}<p role="alert">${s("welcome.dlError")}</p>
        <div class="acts"><button class="btn" data-act="download">${s("common.tryAgain")}</button></div>${list}`;
    else body = `${heading}<p role="status">${s("welcome.dlOffline")}</p>${list}`;
  }
  return `${body}<div class="nav"><button class="btn ghost" data-act="back">${s("common.back")}</button><button class="btn" data-act="next">${s("common.next")}</button></div>`;
}

export function step3(st: WelcomeState): string {
  const lang = langOf(st);
  const s = tr(lang);
  const row = (site: Site) => {
    const on = st.sites[site] && st.perms[site] === "granted";
    const perm = st.perms[site];
    const note =
      perm === "withheld" ? `<p class="perm">${s("welcome.perm.withheld", { site: SITE_NAME[site] })} <button class="btn sm ghost" data-allow="${site}">${s("welcome.allow")}</button></p>`
      : perm === "declined" ? `<p class="perm">${s("welcome.perm.declined", { site: SITE_NAME[site] })}</p>`
      : "";
    return `<div class="site" data-site="${site}"><div id="site-${site}">${SITE_NAME[site]}<span>${on ? s(SITE_ON[site]) : s("common.off")}</span></div>
      <button class="toggle" role="switch" aria-checked="${on}" aria-labelledby="site-${site}" data-switch="${site}"${perm === "granted" ? "" : " disabled"}></button></div>${note}`;
  };
  const large = `<div class="site" data-setting-row="largeText"><div id="set-large">${s("common.largeText")}<span>${s("welcome.large.sub")}</span></div>
      <button class="toggle" role="switch" aria-checked="${!!st.largeText}" aria-labelledby="set-large" data-setting="largeText"></button></div>`;
  return `<h2 tabindex="-1" id="step-heading">${s("welcome.where")}</h2>
    <div class="sites">${row("whatsapp")}${row("gmail")}${large}</div>
    <p class="hint">${s("welcome.reload")}</p>
    <p class="hint" data-notify-note>${s("welcome.notify")}</p>
    <div class="nav"><button class="btn ghost" data-act="back">${s("common.back")}</button><button class="btn" data-act="finish">${s("welcome.finish")}</button></div>`;
}

function done(lang: UiLang): string {
  const s = tr(lang);
  return `<h2 tabindex="-1" id="step-heading">${s("welcome.done.h")}</h2>
    <p>${s("welcome.done.p")}</p>
    <div class="acts"><button class="btn" data-act="open-whatsapp">${s("welcome.openWhatsapp")}</button><button class="btn ghost" data-act="open-practice">${s("welcome.tryPractice")}</button></div>
    <p class="tip">${s("welcome.pin")}</p>`;
}

const ESC = (x: string) => x.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const FAMILY_ERROR_KEY: Record<string, StringKey> = {
  bad_code: "family.err.code",
  expired: "family.err.code",
  denied: "family.err.code",
  offline: "family.err.offline",
  bad_label: "family.err.label",
};

/** Family join errors in a language ("Something went wrong" for unknown codes). */
export function familyError(code: string, lang: UiLang = "en"): string {
  return t(lang, FAMILY_ERROR_KEY[code] ?? "family.err.generic");
}

/** English copy, kept for callers and tests. */
export const FAMILY_ERROR: Record<string, string> = Object.fromEntries(Object.keys(FAMILY_ERROR_KEY).map((k) => [k, familyError(k)]));

export function familyHtml(f: FamilyFlow, lang: UiLang = "en"): string {
  const s = tr(lang);
  // The family name is typed by people: keep it in its own direction.
  const name = `<bdi>${ESC(f.familyName ?? "")}</bdi>`;
  const err = f.error ? `<p class="perm" role="alert">${ESC(familyError(f.error, lang))}</p>` : "";
  if (f.stage === "joined")
    return `<h2 tabindex="-1" id="step-heading">${s("family.joined.h", { name })}</h2>
      <p>${s("family.joined.p", { name })}</p>
      <p class="tip">${s("family.joined.tip")}</p>`;
  if (f.stage === "consent") {
    // The example headline is core's shared alert sentence (labelsFor().alertHeadline), in this language.
    const headline = labelsFor(lang).alertHeadline(s("family.example.label"), "fake_prize", "blocked", s("family.example.time"));
    return `<h2 tabindex="-1" id="step-heading">${s("family.consent.h", { name })}</h2>
      <p>${s("family.consent.p")}</p>
      <ul class="checks"><li>${TICK()}<span>${s("family.consent.type")}</span></li><li>${TICK()}<span>${s("family.consent.snippet")}</span></li>
        <li>${TICK()}<span>${s("family.consent.time")}</span></li><li>${TICK()}<span>${s("family.consent.label")}</span></li></ul>
      <p>${s("family.consent.never")}</p>
      <figure class="example" aria-label="${s("family.consent.exampleAria")}"><p class="alert-head">${ESC(headline)}</p>
        <p class="bub" dir="ltr">Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai\u2026</p></figure>
      <label class="field">${s("family.field")}
        <input id="family-label" maxlength="30" dir="auto" placeholder="${ESC(s("family.placeholder"))}" value="${ESC(f.label)}" autocomplete="off"></label>
      ${err}
      <div class="nav"><button class="btn ghost" data-act="family-notnow">${s("common.notNow")}</button><button class="btn" data-act="family-join"${f.busy ? " disabled" : ""}>${s("family.joinBtn")}</button></div>`;
  }
  return `<h2 tabindex="-1" id="step-heading">${s("family.code.h")}</h2>
    <p>${s("family.code.p")}</p>
    <label class="field">${s("family.code.label")}<input id="family-code" maxlength="8" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" dir="ltr" placeholder="K7Q-4MP" value="${ESC(f.code)}"></label>
    ${err}
    <div class="nav"><button class="btn ghost" data-act="family-notnow">${s("common.notNow")}</button><button class="btn" data-act="family-continue"${f.busy ? " disabled" : ""}>${s("common.continue")}</button></div>`;
}

export function welcomeHtml(st: WelcomeState): string {
  const lang = langOf(st);
  if (st.view === "family" && st.family)
    return `<header class="top"><div class="mark">${SEAL}ScamShield</div><div class="top-r">${langSwitchHtml(lang)}</div></header><section class="card">${familyHtml(st.family, lang)}</section>`;
  const body = st.step === 1 ? step1(lang) : st.step === 2 ? step2(st) : st.step === 3 ? step3(st) : done(lang);
  return `${header(st.step, lang)}<section class="card">${body}</section>`;
}
