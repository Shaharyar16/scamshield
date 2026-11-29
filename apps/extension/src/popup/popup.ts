// Popup (spec: docs/features/extension-popup.md, design: docs/design/05-popup.html).
// Shows counts only: never message text, senders or chat names. No network requests of its own.

import "../lib/base.css";
import "./popup.css";
import { send, type StatusResponse } from "../lib/messages.ts";
import { startModelDownload } from "../lib/model.ts";
import { formatCount, plural } from "../lib/labels.ts";
import { currentStats, dayKey, ONBOARDING_KEY, onboardingFrom, siteToggles, SETTINGS_KEY, settingsFrom, SITES_KEY, STATS_KEY, type DailyStats, type Settings, type SiteToggles } from "../lib/stats.ts";
import { FAMILY_KEY, familyFrom, type FamilyState } from "../lib/family.ts";
import { applyTextSize, setSettings } from "../lib/settings.ts";
import { CLOUD_BUILD, CLOUD_OFF_COPY } from "../lib/build.ts";
import { WEB_CHECK_URL, WELCOME_PATH } from "../lib/urls.ts";
import { modelFooter, popupState, splitWidths, type PopupState } from "./state.ts";

const DEV = import.meta.env.MODE === "development";
const DISMISS_KEY = "popupSetupDismissed";

const SEAL = `<span class="seal"><svg viewBox="0 0 24 24" fill="none" stroke="#C4162A" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
const TICK = `<svg viewBox="0 0 24 24" fill="none" stroke="#1E7A4C" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

interface Model {
  status: StatusResponse;
  stats: DailyStats;
  sites: SiteToggles;
  online: boolean;
  setupDismissed: boolean;
  askBeforeCloud: boolean;
  settings: Settings;
  family: FamilyState | null;
  /** "Leave family circle" asked; waiting for Leave / Stay. */
  confirmLeave?: boolean;
  onSupportedSite: boolean;
  /** Live progress from a download started in this popup (0..1), or undefined when unknown. */
  liveProgress?: number;
  downloading: boolean;
}

const root = document.getElementById("root") as HTMLElement;
let m: Model | null = null;
/** The "Settings" section stays open across re-renders once the user opens it. */
let settingsOpen = false;

// ---------- data ----------

async function load(): Promise<Model> {
  const [status, local, sync, onSupportedSite] = await Promise.all([
    send({ type: "status" }).catch((e: unknown): StatusResponse => ({ ok: false, error: String(e) })),
    chrome.storage.local.get([STATS_KEY, DISMISS_KEY, SETTINGS_KEY, FAMILY_KEY]),
    chrome.storage.sync.get(SITES_KEY),
    activeTabSupported(),
  ]);
  return {
    status, stats: currentStats(local[STATS_KEY], dayKey()), sites: siteToggles(sync[SITES_KEY]), online: navigator.onLine,
    setupDismissed: local[DISMISS_KEY] === true, askBeforeCloud: settingsFrom(local[SETTINGS_KEY]).askBeforeCloud !== false,
    settings: settingsFrom(local[SETTINGS_KEY]), family: familyFrom(local[FAMILY_KEY]),
    onSupportedSite, downloading: false,
  };
}

/** tab.url is only visible for our host permissions, so "no url" means "not WhatsApp/Gmail". */
async function activeTabSupported(): Promise<boolean> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return /^https:\/\/(web\.whatsapp\.com|mail\.google\.com)\//.test(tab?.url ?? "");
  } catch {
    return false;
  }
}

/** Dev builds only: ?emulate=offline|downloading|downloadable|unavailable|error|paused|empty|cloud-off&progress=0.62&large=1&family=linked&settings=open */
function emulate(x: Model): Model {
  if (!DEV) return x;
  const q = new URLSearchParams(location.search);
  if (q.has("large")) x = { ...x, settings: { ...x.settings, largeText: true } };
  if (q.get("settings") === "open") settingsOpen = true;
  if (q.get("family") === "linked") x = { ...x, family: { familyId: "demo", familyName: "Khan family", deviceLabel: "Ammi’s laptop", joinedAt: 0, alertsEnabled: true } };
  const e = q.get("emulate");
  if (!e) return x;
  const ok = x.status.ok ? x.status : { ok: true as const, model: "available" as const, cloudEnabled: true, cloud: { auth: true, appCheck: true } };
  const progress = q.has("progress") ? Number(q.get("progress")) : undefined;
  switch (e) {
    case "offline": return { ...x, online: false };
    case "downloading": return { ...x, setupDismissed: false, status: { ...ok, model: "downloading", downloadProgress: progress } };
    case "downloadable": return { ...x, setupDismissed: false, status: { ...ok, model: "downloadable" } };
    case "unavailable": return { ...x, status: { ...ok, model: "unavailable" } };
    case "error": return { ...x, status: { ok: false, error: "emulated" } };
    case "paused": return { ...x, sites: { whatsapp: false, gmail: false } };
    case "empty": return { ...x, stats: { ...x.stats, checkedToday: 0, scamsToday: 0, rules: 0, onDevice: 0, cloud: 0 } };
    case "cloud-off": return { ...x, status: { ...ok, cloudEnabled: false } };
    default: return x;
  }
}

// ---------- render ----------

function header(state: PopupState): string {
  const tag =
    state === "error" ? `<span class="tag red">Needs attention</span>`
    : state === "paused" ? `<span class="tag neutral">Paused</span>`
    : state.startsWith("setup") ? ""
    : `<span class="tag local">Protected</span>`;
  return `<div class="ph"><div class="mark">${SEAL}ScamShield</div>${tag}</div>`;
}

function today(x: Model, offline: boolean): string {
  const s = x.stats;
  const checkedLabel = offline ? "checked today" : plural(s.checkedToday, "message checked today", "messages checked today");
  const scams = s.checkedToday > 0
    ? `<div><span class="big red">${formatCount(s.scamsToday)}</span><span>${plural(s.scamsToday, "scam caught", "scams caught")}</span></div>`
    : "";
  return `<div class="today"><div><span class="big">${formatCount(s.checkedToday)}</span><span>${checkedLabel}</span></div>${scams}</div>`;
}

function split(x: Model, offline: boolean): string {
  const s = x.stats;
  const w = splitWidths(s);
  if (!w) return `<p class="line">Open WhatsApp Web or Gmail and ScamShield will start checking new messages.</p>`;
  const cloudOn = x.status.ok ? x.status.cloudEnabled : true;
  const [n, q, c] = w;
  const right = offline
    ? "" // "{waiting} waiting for internet": no offline queue yet, so waiting is always 0 (hidden)
    : !cloudOn ? (s.cloud > 0 ? "" : `<span>${CLOUD_BUILD ? "Second opinions are off" : CLOUD_OFF_COPY}</span>`)
    : `<span class="k-cloud"><b>${formatCount(s.cloud)}</b> ${plural(s.cloud, "second opinion", "second opinions")}</span>`;
  // Honest split (QA3-P2-10): Gemini Nano verdicts, quick checks (rules only) and masked cloud checks.
  const total = s.rules + s.onDevice + s.cloud;
  const label = `${s.onDevice} of ${total} messages checked by Gemini Nano on this laptop, ${s.rules} quick ${plural(s.rules, "check", "checks")} on this laptop, ${s.cloud} sent masked to the cloud`;
  const busyCount = s.busy + s.errors;
  const busy = busyCount > 0
    ? `<p class="busy">Gemini Nano was busy for ${formatCount(busyCount)} ${plural(busyCount, "message", "messages")}, so ${busyCount === 1 ? "it" : "they"} got a quick check only.</p>`
    : "";
  return `<div class="split"><div class="barx" role="img" aria-label="${label}"><i style="width:${n}%"></i><s style="width:${q}%"></s><u style="width:${c}%"></u></div>
    <div class="key"><span class="k-nano"><b>${formatCount(s.onDevice)}</b> checked on this laptop</span><span class="k-quick"><b>${formatCount(s.rules)}</b> ${plural(s.rules, "quick check", "quick checks")}</span>${right}</div>${busy}</div>`;
}

function sitesList(x: Model): string {
  const row = (site: "whatsapp" | "gmail", name: string, onText: string, disabled = false) => {
    const on = x.sites[site] && !disabled;
    const sub = disabled ? "Coming soon" : on ? onText : "Off";
    return `<div class="site" data-site="${disabled ? "" : site}"><div id="site-${site}">${name}<span>${sub}</span></div>
      <button class="toggle" role="switch" aria-checked="${on}" aria-labelledby="site-${site}" data-switch="${site}"${disabled ? " disabled" : ""}></button></div>`;
  };
  const setting = (key: "linkCheck" | "largeText" | "shareReports", name: string, sub: string) =>
    `<div class="site setting" data-setting-row="${key}"><div id="set-${key}">${name}<span>${sub}</span></div>
      <button class="toggle" role="switch" aria-checked="${x.settings[key]}" aria-labelledby="set-${key}" data-setting="${key}"></button></div>`;
  // QA1-P1-13: settings live in one compact, collapsible section so the popup stays within Chrome's 600px.
  return `<div class="sites">${row("whatsapp", "WhatsApp Web", "Watching new messages")}${row("gmail", "Gmail", "Watching your inbox")}</div>
    <details class="settings"${settingsOpen ? " open" : ""}><summary>Settings</summary>
    ${askRow(x)}
    ${setting("linkCheck", "Check links when I point at them", "A quick read of the address, on this laptop")}
    ${setting("largeText", "Large text", "Bigger words here and in warnings")}
    ${setting("shareReports", "Share masked reports", "Only when you press Report, and only after you see it")}
    ${familyRow(x)}</details>`;
}

/**
 * QA2-P1-04: "Ask me before using the cloud". Automatic (default) = ask whenever Gemini Nano isn't ready on this
 * laptop; Always = also before "Why is this a scam?" and before any background second opinion; Never = don't ask.
 */
function askRow(x: Model): string {
  const v = x.settings.askBeforeCloud === null ? "auto" : x.settings.askBeforeCloud ? "always" : "never";
  const opt = (value: string, label: string) => `<option value="${value}"${v === value ? " selected" : ""}>${label}</option>`;
  const sub = v === "auto" ? "Asks when Gemini Nano isn’t ready on this laptop" : v === "always" ? "You see the masked text before anything is sent" : "Masked text is sent without asking";
  return `<div class="site setting ask-row"><label for="ask-cloud">Ask me before using the cloud<span>${sub}</span></label>
    <select id="ask-cloud" data-ask-cloud>${opt("auto", "Automatic")}${opt("always", "Always ask")}${opt("never", "Never ask")}</select></div>`;
}

/** family-circle.md: "Family circle: Not linked / Link", "Sending alerts" (toggle), "Paused", "Leave family circle". */
function familyRow(x: Model): string {
  const f = x.family;
  if (!f) return `<div class="site family-row"><div>Family circle<span>Not linked</span></div><button class="btn sm ghost" data-act="family-link">Link</button></div>`;
  if (x.confirmLeave)
    return `<div class="site family-row"><div>Leave ${f.familyName || "this family circle"}?<span>Your family will stop getting alerts from this laptop.</span></div>
      <span class="acts"><button class="btn sm" data-act="family-leave-yes">Leave</button> <button class="btn sm ghost" data-act="family-leave-no">Stay</button></span></div>`;
  return `<div class="site family-row" data-family-row><div id="fam-label">Family circle<span>${f.alertsEnabled ? "Sending alerts" : "Paused"}${f.familyName ? ` to ${f.familyName}` : ""}. <button class="link" data-act="family-leave">Leave family circle</button></span></div>
    <button class="toggle" role="switch" aria-checked="${f.alertsEnabled}" aria-labelledby="fam-label" data-act="family-toggle"></button></div>`;
}

function footer(x: Model, left: string, right: string): string {
  const note = x.onSupportedSite ? "" : `<p class="info">ScamShield works on WhatsApp Web and Gmail.</p>`;
  return `${note}<div class="pf"><span>${left}</span>${right}</div>`;
}

const checkLink = `<button class="link" data-act="open-web">Check a message</button>`;
/** large-text.md: the hosted app matches the extension's text size once via ?text=. */
const webUrl = (x: Model) => `${WEB_CHECK_URL}?text=${x.settings.largeText ? "large" : "normal"}`;

function setupView(x: Model, state: PopupState): string {
  const status = x.status.ok ? x.status : null;
  const progress = x.liveProgress ?? (status?.downloadProgress !== undefined && status.downloadProgress < 1 ? status.downloadProgress : undefined);
  const downloading = state === "setup-downloading" || x.downloading;
  const pct = progress !== undefined ? Math.round(progress * 100) : undefined;
  const bar = downloading
    ? `<div class="prog${pct === undefined ? " indeterminate" : ""}" role="progressbar" aria-label="Gemini Nano download"${pct !== undefined ? ` aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"` : ""}><i${pct !== undefined ? ` style="width:${pct}%"` : ""}></i></div>
       <div class="pk"><span>Downloading</span><span>${pct !== undefined ? `${pct}%` : ""}</span></div>`
    : `<div class="acts"><button class="btn sm" data-act="download">Download Gemini Nano</button></div>`;
  const first = x.askBeforeCloud
    ? "Until it finishes, ScamShield does a quick check on this laptop."
    : "You’re protected already. Until it finishes, checks use the cloud with names and numbers masked.";
  // (askBeforeCloud is true unless the user chose "don't ask": the default asks first while Nano is missing.)
  return `${header(state)}<div class="pb dl">
      <h3>Getting your private checker ready</h3>
      <p>${downloading ? "Chrome is downloading Gemini Nano so messages can be checked on this laptop. This happens once." : "Chrome needs to download Gemini Nano once so messages can be checked on this laptop."}</p>
      ${bar}
      <ul><li>${TICK}<span>${first}</span></li><li>${TICK}<span>No account needed.</span></li></ul>
    </div>
    <div class="pf"><span>This can take a while on a slow connection</span><button class="link" data-act="continue">Continue</button></div>`;
}

function render() {
  if (!m) return;
  const x = m;
  applyTextSize(document, x.settings.largeText);
  const state = popupState(x);
  root.dataset.state = state;
  if (state === "setup-downloadable" || state === "setup-downloading") {
    root.innerHTML = setupView(x, state);
    return;
  }
  const status = x.status.ok ? x.status : null;
  const nanoReady = status?.model === "available";
  let banner = "";
  let body = "";
  if (state === "offline") {
    banner = nanoReady
      ? `<div class="banner" role="status"><b>You’re offline. Checking still works.</b>Every message is checked on this laptop. Second opinions need the internet.</div>`
      : `<div class="banner" role="status"><b>You’re offline.</b>Without Gemini Nano ready, we can only do a quick check on this laptop until you’re back online.</div>`;
  }
  if (state === "error") {
    body = `<div class="err"><p>ScamShield couldn’t start its checker.</p><button class="btn sm" data-act="restart">Restart checker</button></div>`;
  } else if (state === "paused") {
    body = `<p class="line">ScamShield isn’t checking any sites. Turn one on below.</p>`;
  } else {
    body = today(x, state === "offline") + split(x, state === "offline");
    if (state === "unavailable")
      body += `<p class="note">${x.askBeforeCloud
        ? "Gemini Nano can’t run on this laptop or this version of Chrome. ScamShield still does a quick check on this laptop, and you can ask Gemini in the cloud about a warning after you see the masked copy."
        : "Gemini Nano can’t run on this laptop or this version of Chrome. ScamShield still checks messages in the cloud with names and numbers masked."}</p>`;
  }
  const left = status
    ? status.model === "downloadable" ? `<button class="link" data-act="download">Get the on-device model</button>` : modelFooter(status.model, status.downloadProgress)
    : "Checker not running";
  root.innerHTML = `${header(state)}${banner}<div class="pb">${body}${sitesList(x)}</div>${footer(x, left, checkLink)}`;
}

// ---------- events ----------

root.addEventListener("change", (e) => {
  const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-ask-cloud]");
  if (!sel) return;
  const askBeforeCloud = sel.value === "always" ? true : sel.value === "never" ? false : null;
  void setSettings({ askBeforeCloud }); // storage.onChanged re-renders
});

root.addEventListener("toggle", (e) => {
  if ((e.target as HTMLElement).matches?.("details.settings")) settingsOpen = (e.target as HTMLDetailsElement).open;
}, true);

root.addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  const setting = (t.closest<HTMLElement>("[data-setting]") ?? t.closest<HTMLElement>("[data-setting-row]"))?.dataset;
  const key = (setting?.setting ?? setting?.settingRow) as "linkCheck" | "largeText" | "shareReports" | undefined;
  if (key && m) {
    await setSettings({ [key]: !m.settings[key] });
    return; // storage.onChanged re-renders
  }
  const sw = t.closest<HTMLElement>("[data-switch]") ?? (t.closest<HTMLElement>(".site[data-site]:not([data-site=''])")?.querySelector<HTMLElement>("[data-switch]") ?? null);
  if (sw && !(sw as HTMLButtonElement).disabled && m) {
    const site = sw.dataset.switch as keyof SiteToggles;
    const now = siteToggles((await chrome.storage.sync.get(SITES_KEY))[SITES_KEY]);
    await chrome.storage.sync.set({ [SITES_KEY]: { ...now, [site]: !now[site] } });
    return; // storage.onChanged re-renders
  }
  const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
  if (!act || !m) return;
  if (act === "open-web") void chrome.tabs.create({ url: webUrl(m) });
  if (act === "family-link") void chrome.tabs.create({ url: chrome.runtime.getURL(`${WELCOME_PATH}#family`) });
  if (act === "family-toggle" && m.family) await chrome.storage.local.set({ [FAMILY_KEY]: { ...m.family, alertsEnabled: !m.family.alertsEnabled } });
  if (act === "family-leave" || act === "family-leave-no") {
    m = { ...m, confirmLeave: act === "family-leave" };
    render();
  }
  if (act === "family-leave-yes") {
    await send({ type: "family-leave" }).catch(() => undefined);
    m = { ...m, confirmLeave: false };
    await refresh();
  }
  if (act === "continue") {
    await chrome.storage.local.set({ [DISMISS_KEY]: true });
    // Setup isn't finished: reopen the welcome tab at the saved step.
    const ob = onboardingFrom((await chrome.storage.local.get(ONBOARDING_KEY))[ONBOARDING_KEY]);
    if (ob.step !== "done") void chrome.tabs.create({ url: chrome.runtime.getURL(WELCOME_PATH) });
  }
  if (act === "restart") {
    await send({ type: "restart" }).catch(() => undefined);
    await refresh();
  }
  if (act === "download") {
    // Must run inside the click: LanguageModel.create() needs user activation while downloadable.
    m = { ...m, downloading: true, setupDismissed: false, liveProgress: undefined };
    render();
    try {
      await startModelDownload((p) => {
        if (m) (m.liveProgress = p), render();
      });
    } catch (err) {
      console.warn("Gemini Nano download did not start", err);
    }
    if (m) m.downloading = false;
    await refresh();
  }
});

async function refresh() {
  m = emulate({ ...(await load()), liveProgress: m?.liveProgress, downloading: m?.downloading ?? false, confirmLeave: m?.confirmLeave });
  render();
}

chrome.storage.onChanged.addListener((changes) => {
  if (STATS_KEY in changes || SITES_KEY in changes || DISMISS_KEY in changes || SETTINGS_KEY in changes || FAMILY_KEY in changes) void refresh();
});
addEventListener("online", () => void refresh());
addEventListener("offline", () => void refresh());

void refresh();
