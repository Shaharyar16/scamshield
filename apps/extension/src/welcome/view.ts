// Onboarding (docs/features/onboarding.md): pure state + HTML builders, unit-tested. welcome.ts wires them up.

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
const SITE_ON: Record<Site, string> = { whatsapp: "Watching new messages", gmail: "Watching your inbox" };

function header(step: OnboardingStep): string {
  if (step === "done") return `<header class="top"><div class="mark">${SEAL}ScamShield</div></header>`;
  const segs = [1, 2, 3].map((n) => `<i class="${n <= step ? "on" : ""}"></i>`).join("");
  return `<header class="top"><div class="mark">${SEAL}ScamShield</div><div class="steps"><span>Step ${step} of 3</span><div class="segs" aria-hidden="true">${segs}</div></div></header>`;
}

function step1(): string {
  return `<h1 tabindex="-1" id="step-heading">ScamShield checks your messages for scams, right on this laptop.</h1>
    <ul class="rows">
      <li class="stay">${LAPTOP}<div><b>Stays on your laptop</b><span>Every message is checked by Gemini Nano on this device.</span></div></li>
      <li class="ask">${CLOUD}<div><b>Sent only when needed</b><span>If it’s unsure, a masked copy can get a second opinion from Gemini.</span></div></li>
      <li class="masked">${MASKED}<div><b>Masked before anything leaves</b><span>Phone numbers, CNICs, account numbers and the names we find. You can always see exactly what was sent.</span></div></li>
    </ul>
    <figure class="example" aria-label="Example">
      <p class="bub">${SAMPLE}</p>
      <div class="verdict"><span class="stamp mini"><span class="big">Scam</span></span><span class="tag local">${LAPTOP}Checked on this laptop</span></div>
    </figure>
    <div class="nav"><span></span><button class="btn" data-act="next">Next</button></div>`;
}

export function step2(s: WelcomeState): string {
  const kind = step2Kind(s);
  const pct = s.progress !== undefined && s.progress < 1 ? Math.round(s.progress * 100) : undefined;
  const list = `<ul class="checks">
      <li>${TICK()}<span>${s.cloudWhileDownloading ? "You’re protected already. Until it finishes, ScamShield does a quick check on this laptop. You can ask Gemini in the cloud about a message after you see the masked copy." : "Until it finishes, messages get the quick look only."}</span></li>
      <li>${TICK()}<span>No account needed.</span></li></ul>`;
  let body = "";
  if (kind === "available") {
    body = `<h2 tabindex="-1" id="step-heading">Your private checker is ready</h2>
      <p class="ok">${TICK()}<span>Gemini Nano is ready on this laptop.</span></p>`;
  } else if (kind === "unavailable") {
    body = `<h2 tabindex="-1" id="step-heading">This laptop can’t run Gemini Nano</h2>
      <p>ScamShield still protects you: the quick look runs on this laptop. For a warning, you can ask Gemini in the cloud, and you see the masked copy before anything is sent.</p>
      <p><a class="link" href="${s.privacyUrl}" target="_blank" rel="noopener">Read what’s sent</a></p>`;
  } else {
    const heading = `<h2 tabindex="-1" id="step-heading">Getting your private checker ready</h2>`;
    if (kind === "downloadable")
      body = `${heading}<p>Chrome needs to download Gemini Nano once so messages can be checked on this laptop.</p>
        <div class="acts"><button class="btn" data-act="download">Download Gemini Nano</button></div>${list}`;
    else if (kind === "downloading")
      body = `${heading}<p>Chrome is downloading Gemini Nano so messages can be checked on this laptop. This happens once.</p>
        <div class="prog${pct === undefined ? " indeterminate" : ""}" role="progressbar" aria-label="Gemini Nano download" aria-valuemin="0" aria-valuemax="100"${pct !== undefined ? ` aria-valuenow="${pct}"` : ""}><i${pct !== undefined ? ` style="width:${pct}%"` : ""}></i></div>
        <div class="pk"><span>Downloading</span><span>${pct !== undefined ? `${pct}%` : ""}</span></div>${list}
        <p class="hint">Usually takes a few minutes</p>`;
    else if (kind === "error")
      body = `${heading}<p role="alert">The download stopped. Check your internet connection, then try again.</p>
        <div class="acts"><button class="btn" data-act="download">Try again</button></div>${list}`;
    else body = `${heading}<p role="status">You’re offline. The download will carry on when you’re back online.</p>${list}`;
  }
  return `${body}<div class="nav"><button class="btn ghost" data-act="back">Back</button><button class="btn" data-act="next">Next</button></div>`;
}

export function step3(s: WelcomeState): string {
  const row = (site: Site) => {
    const on = s.sites[site] && s.perms[site] === "granted";
    const perm = s.perms[site];
    const note =
      perm === "withheld" ? `<p class="perm">Chrome isn’t letting ScamShield read ${SITE_NAME[site]}. Choose Allow to fix it. <button class="btn sm ghost" data-allow="${site}">Allow</button></p>`
      : perm === "declined" ? `<p class="perm">ScamShield can’t watch ${SITE_NAME[site]} until you allow it. You can change this later in Chrome’s extension settings.</p>`
      : "";
    return `<div class="site" data-site="${site}"><div id="site-${site}">${SITE_NAME[site]}<span>${on ? SITE_ON[site] : "Off"}</span></div>
      <button class="toggle" role="switch" aria-checked="${on}" aria-labelledby="site-${site}" data-switch="${site}"${perm === "granted" ? "" : " disabled"}></button></div>${note}`;
  };
  const large = `<div class="site" data-setting-row="largeText"><div id="set-large">Large text<span>You can change this later in the ScamShield popup.</span></div>
      <button class="toggle" role="switch" aria-checked="${!!s.largeText}" aria-labelledby="set-large" data-setting="largeText"></button></div>`;
  return `<h2 tabindex="-1" id="step-heading">Where should ScamShield watch?</h2>
    <div class="sites">${row("whatsapp")}${row("gmail")}${large}</div>
    <p class="hint">If WhatsApp Web or Gmail is already open, reload that tab once.</p>
    <div class="nav"><button class="btn ghost" data-act="back">Back</button><button class="btn" data-act="finish">Finish</button></div>`;
}

function done(): string {
  return `<h2 tabindex="-1" id="step-heading">You’re all set.</h2>
    <p>ScamShield will put a warning under any scam message it finds.</p>
    <div class="acts"><button class="btn" data-act="open-whatsapp">Open WhatsApp Web</button><button class="btn ghost" data-act="open-practice">Try it on a practice chat</button></div>
    <p class="tip">Pin ScamShield: click the puzzle piece in Chrome’s toolbar, then the pin next to ScamShield.</p>`;
}

const ESC = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

export const FAMILY_ERROR: Record<string, string> = {
  bad_code: "That code didn\u2019t work. Check it with your family member, or ask them for a new one.",
  expired: "That code didn\u2019t work. Check it with your family member, or ask them for a new one.",
  denied: "That code didn\u2019t work. Check it with your family member, or ask them for a new one.",
  offline: "You\u2019re offline. Try again when you\u2019re back online.",
  bad_label: "Use up to 30 letters for the laptop\u2019s name, without long numbers or an email address.",
};

export function familyHtml(f: FamilyFlow): string {
  const err = f.error ? `<p class="perm" role="alert">${ESC(FAMILY_ERROR[f.error] ?? "Something went wrong. Please try again.")}</p>` : "";
  if (f.stage === "joined")
    return `<h2 tabindex="-1" id="step-heading">You\u2019re in the ${ESC(f.familyName ?? "")} circle</h2>
      <p>This laptop is now in the ${ESC(f.familyName ?? "")} circle.</p>
      <p class="tip">Turn alerts off or leave any time from the ScamShield popup.</p>`;
  if (f.stage === "consent")
    return `<h2 tabindex="-1" id="step-heading">Join ${ESC(f.familyName ?? "")}?</h2>
      <p>When ScamShield catches a scam on this laptop, your family will see:</p>
      <ul class="checks"><li>${TICK()}<span>The type of scam</span></li><li>${TICK()}<span>A short snippet with names and numbers hidden</span></li>
        <li>${TICK()}<span>The time</span></li><li>${TICK()}<span>This laptop\u2019s name</span></li></ul>
      <p>They will never see your chats, your contacts or messages that aren\u2019t scams.</p>
      <figure class="example" aria-label="Example alert"><p class="alert-head">Ammi\u2019s laptop blocked a fake prize message at 10:42</p>
        <p class="bub">Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai\u2026</p></figure>
      <label class="field">What should your family call this laptop?
        <input id="family-label" maxlength="30" placeholder="For example, Ammi\u2019s laptop" value="${ESC(f.label)}" autocomplete="off"></label>
      ${err}
      <div class="nav"><button class="btn ghost" data-act="family-notnow">Not now</button><button class="btn" data-act="family-join"${f.busy ? " disabled" : ""}>Join and send alerts</button></div>`;
  return `<h2 tabindex="-1" id="step-heading">Join a family circle</h2>
    <p>Type the code your family member gave you.</p>
    <label class="field">Code<input id="family-code" maxlength="8" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="K7Q-4MP" value="${ESC(f.code)}"></label>
    ${err}
    <div class="nav"><button class="btn ghost" data-act="family-notnow">Not now</button><button class="btn" data-act="family-continue"${f.busy ? " disabled" : ""}>Continue</button></div>`;
}

export function welcomeHtml(s: WelcomeState): string {
  if (s.view === "family" && s.family) return `<header class="top"><div class="mark">${SEAL}ScamShield</div></header><section class="card">${familyHtml(s.family)}</section>`;
  const body = s.step === 1 ? step1() : s.step === 2 ? step2(s) : s.step === 3 ? step3(s) : done();
  return `${header(s.step)}<section class="card">${body}</section>`;
}
