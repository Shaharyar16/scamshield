// Popup (spec: docs/features/extension-popup.md, design: docs/design/05-popup.html).
// Shows counts only: never message text, senders or chat names. No network requests of its own.

import "../lib/base.css";
import "./popup.css";
import { send, type StatusResponse } from "../lib/messages.ts";
import { startModelDownload } from "../lib/model.ts";
import { formatCount } from "../lib/labels.ts";
import { plural, tr } from "../i18n/strings.ts";
import { applyPageLang, langSwitchHtml } from "../i18n/langSwitch.ts";
import { isUiLang, type ReportCategory, type ScamWave, type UiLang } from "@scamshield/core";
import { currentStats, dayKey, ONBOARDING_KEY, onboardingFrom, siteToggles, SETTINGS_KEY, settingsFrom, SITES_KEY, STATS_KEY, type DailyStats, type Settings, type SiteToggles } from "../lib/stats.ts";
import { FAMILY_KEY, familyFrom, type FamilyState } from "../lib/family.ts";
import { applyTextSize, setSettings } from "../lib/settings.ts";
import { CLOUD_BUILD } from "../lib/build.ts";
import { PRACTICE_CHAT_URL, WEB_CHECK_URL, WEB_COMMUNITY_URL, WELCOME_PATH } from "../lib/urls.ts";
import { WAVE_HIDDEN_KEY } from "../lib/scamWave.ts";
import { waveBannerHtml } from "./waveBanner.ts";
import { emptyLines, modelFooter, popupState, splitWidths, type PopupState } from "./state.ts";
import { DIAG_KEY, diagLine, LIST_DIAG_KEY, listDiagLine, listDiagStored, siteDiagFrom, waTabOpen, type ListDiag, type SiteDiag } from "../background/alerts.ts";

const DEV = import.meta.env.MODE === "development";
const DISMISS_KEY = "popupSetupDismissed";
/** = background/handler.ts RC_KEY (not imported, to keep the handler out of the popup bundle). */
const RC_KEY = "remoteConfig";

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
  /** WhatsApp watcher health from the content script (chrome.storage.session): counts and a time only. */
  diag: SiteDiag | null;
  /** Chat-list health (2a): found / not recognised, row and marker counts. */
  listDiag: ListDiag | null;
  /** "Hide this for a week" key the user stored (scam-wave.md). */
  waveHidden: string | null;
}

const root = document.getElementById("root") as HTMLElement;
let m: Model | null = null;
/** The "Settings" section stays open across re-renders once the user opens it. */
let settingsOpen = false;
/** 9.4 "Going around this week": from the service worker (masked community reports, cached 6 h). */
let wave: ScamWave | null = null;

// ---------- data ----------

async function load(): Promise<Model> {
  const [status, local, sync, onSupportedSite, session, waOpen] = await Promise.all([
    send({ type: "status" }).catch((e: unknown): StatusResponse => ({ ok: false, error: String(e) })),
    chrome.storage.local.get([STATS_KEY, DISMISS_KEY, SETTINGS_KEY, FAMILY_KEY, WAVE_HIDDEN_KEY]),
    chrome.storage.sync.get(SITES_KEY),
    activeTabSupported(),
    chrome.storage.session.get([DIAG_KEY, LIST_DIAG_KEY]).catch(() => ({} as Record<string, unknown>)),
    waTabOpen((q) => chrome.tabs.query(q)),
  ]);
  return {
    status, stats: currentStats(local[STATS_KEY], dayKey()), sites: siteToggles(sync[SITES_KEY]), online: navigator.onLine,
    setupDismissed: local[DISMISS_KEY] === true, askBeforeCloud: settingsFrom(local[SETTINGS_KEY]).askBeforeCloud !== false,
    settings: settingsFrom(local[SETTINGS_KEY]), family: familyFrom(local[FAMILY_KEY]),
    onSupportedSite, downloading: false,
    // The WhatsApp lines only while a WhatsApp tab is open (stale after it closes or navigates away).
    diag: waOpen ? siteDiagFrom(session[DIAG_KEY]) : null, listDiag: waOpen ? listDiagStored(session[LIST_DIAG_KEY]) : null,
    waveHidden: typeof local[WAVE_HIDDEN_KEY] === "string" ? (local[WAVE_HIDDEN_KEY] as string) : null,
  };
}

/** The wave, asked once per popup open and again when Remote Config changes. Never blocks the first render. */
async function loadWave() {
  // Dev builds only: ?wave=courier_fee[&n=4] shows a wave the way scam_wave_category does in Remote Config.
  const q = DEV ? new URLSearchParams(location.search) : null;
  const forced = q?.get("wave");
  if (forced) {
    const n = Number(q?.get("n") ?? 0) || 0;
    wave = { category: forced as ReportCategory, thisWeek: n, lastWeek: 0, reason: n ? "computed" : "config" };
  } else {
    const res = await send({ type: "scam-wave" }).catch(() => null);
    wave = res?.ok ? res.wave : null;
  }
  render();
}

const tzOffset = () => -new Date().getTimezoneOffset();

/** tab.url is only visible for our host permissions, so "no url" means "not WhatsApp/Gmail". */
async function activeTabSupported(): Promise<boolean> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return /^https:\/\/(web\.whatsapp\.com|mail\.google\.com)\//.test(tab?.url ?? "");
  } catch {
    return false;
  }
}

/** Dev builds only: ?emulate=offline|downloading|downloadable|unavailable|error|paused|empty|cloud-off&progress=0.62&large=1&family=linked&settings=open&lang=ur */
function emulate(x: Model): Model {
  if (!DEV) return x;
  const q = new URLSearchParams(location.search);
  if (q.has("large")) x = { ...x, settings: { ...x.settings, largeText: true } };
  if (q.get("lang") === "ur") x = { ...x, settings: { ...x.settings, uiLang: "ur" } };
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

/** The UI language of this render (settings.uiLang, live via storage.onChanged). */
const langOf = (x: Model): UiLang => x.settings.uiLang;

function header(state: PopupState, lang: UiLang): string {
  const s = tr(lang);
  const tag =
    state === "error" ? `<span class="tag red">${s("popup.tag.error")}</span>`
    : state === "paused" ? `<span class="tag neutral">${s("popup.tag.paused")}</span>`
    : state.startsWith("setup") ? ""
    : `<span class="tag local">${s("popup.tag.protected")}</span>`;
  return `<div class="ph"><div class="mark">${SEAL}ScamShield</div>${tag}</div>`;
}

/** "Language: English | اردو", always visible (not inside the collapsed Settings). */
function langRow(x: Model): string {
  return `<div class="site lang-row"><div id="lang-label">${tr(langOf(x))("lang.label")}</div>${langSwitchHtml(langOf(x))}</div>`;
}

function today(x: Model, offline: boolean): string {
  const lang = langOf(x);
  const s = x.stats;
  const checkedLabel = offline ? tr(lang)("popup.checked.offline") : plural(lang, s.checkedToday, "popup.checked.one", "popup.checked.many");
  const scams = s.checkedToday > 0
    ? `<div><span class="big red">${formatCount(s.scamsToday)}</span><span>${plural(lang, s.scamsToday, "popup.scams.one", "popup.scams.many")}</span></div>`
    : "";
  return `<div class="today"><div><span class="big">${formatCount(s.checkedToday)}</span><span>${checkedLabel}</span></div>${scams}</div>`;
}

function split(x: Model, offline: boolean): string {
  const lang = langOf(x);
  const t = tr(lang);
  const s = x.stats;
  const w = splitWidths(s);
  if (!w) return emptyLines(PRACTICE_CHAT_URL, lang);
  const cloudOn = x.status.ok ? x.status.cloudEnabled : true;
  const [n, q, c] = w;
  const right = offline
    ? "" // "{waiting} waiting for internet": no offline queue yet, so waiting is always 0 (hidden)
    : !cloudOn ? (s.cloud > 0 ? "" : `<span>${CLOUD_BUILD ? t("popup.secondOff") : t("card.cloudOff")}</span>`)
    : `<span class="k-cloud"><b>${formatCount(s.cloud)}</b> ${plural(lang, s.cloud, "popup.second.one", "popup.second.many")}</span>`;
  // Honest split (QA3-P2-10): Gemini Nano verdicts, quick checks (rules only) and masked cloud checks.
  const total = s.rules + s.onDevice + s.cloud;
  const label = t("popup.split.aria", { n: s.onDevice, total, q: s.rules, quick: plural(lang, s.rules, "popup.quick.one", "popup.quick.many"), c: s.cloud });
  const busyCount = s.busy + s.errors;
  const busy = busyCount > 0
    ? `<p class="busy">${plural(lang, busyCount, "popup.busy.one", "popup.busy.many", { n: formatCount(busyCount) })}</p>`
    : "";
  return `<div class="split"><div class="barx" role="img" aria-label="${label}"><i style="width:${n}%"></i><s style="width:${q}%"></s><u style="width:${c}%"></u></div>
    <div class="key"><span class="k-nano"><b>${formatCount(s.onDevice)}</b> ${t("popup.keyNano")}</span><span class="k-quick"><b>${formatCount(s.rules)}</b> ${plural(lang, s.rules, "popup.quick.one", "popup.quick.many")}</span>${right}</div>${busy}</div>`;
}

function sitesList(x: Model): string {
  const t = tr(langOf(x));
  const row = (site: "whatsapp" | "gmail", name: string, onText: string, disabled = false) => {
    const on = x.sites[site] && !disabled;
    const sub = disabled ? t("popup.comingSoon") : on ? onText : t("common.off");
    return `<div class="site" data-site="${disabled ? "" : site}"><div id="site-${site}">${name}<span>${sub}</span></div>
      <button class="toggle" role="switch" aria-checked="${on}" aria-labelledby="site-${site}" data-switch="${site}"${disabled ? " disabled" : ""}></button></div>`;
  };
  const setting = (key: "linkCheck" | "largeText" | "shareReports" | "bgAlerts", name: string, sub: string) =>
    `<div class="site setting" data-setting-row="${key}"><div id="set-${key}">${name}<span>${sub}</span></div>
      <button class="toggle" role="switch" aria-checked="${x.settings[key]}" aria-labelledby="set-${key}" data-setting="${key}"></button></div>`;
  // QA1-P1-13: settings live in one compact, collapsible section so the popup stays within Chrome's 600px.
  // Structure-only health line (whatsapp-warning.md): shows at a glance whether the watcher sees the chat.
  const listLine = x.sites.whatsapp ? listDiagLine(x.listDiag, langOf(x)) : null;
  const diag = x.sites.whatsapp
    ? `<p class="diag" data-diag>${escHtml(diagLine(x.diag, langOf(x)))}</p>${listLine ? `<p class="diag" data-list-diag>${escHtml(listLine)}</p>` : ""}`
    : "";
  return `<div class="sites">${row("whatsapp", "WhatsApp Web", t("common.site.whatsapp.on"))}${row("gmail", "Gmail", t("common.site.gmail.on"))}${langRow(x)}</div>
    ${diag}
    <details class="settings"${settingsOpen ? " open" : ""}><summary>${t("popup.settings")}</summary>
    ${askRow(x)}
    ${setting("bgAlerts", t("popup.set.bgAlerts"), t("popup.set.bgAlerts.sub"))}
    ${setting("linkCheck", t("popup.set.linkCheck"), t("popup.set.linkCheck.sub"))}
    ${setting("largeText", t("common.largeText"), t("popup.set.largeText.sub"))}
    ${setting("shareReports", t("popup.set.share"), t("popup.set.share.sub"))}
    ${familyRow(x)}</details>`;
}

/**
 * "Ask me before using the cloud" (QA2-P1-04, QA4-P2-07). On by default (stored null or true): the card shows the
 * exact masked copy and "Send the masked copy" before anything leaves this laptop, as the web app does. Never =
 * send without asking (the card then says so next to the button).
 */
function askRow(x: Model): string {
  const t = tr(langOf(x));
  const v = x.settings.askBeforeCloud === false ? "never" : "always";
  const opt = (value: string, label: string) => `<option value="${value}"${v === value ? " selected" : ""}>${label}</option>`;
  const sub = v === "always" ? t("popup.ask.sub.always") : t("popup.ask.sub.never");
  return `<div class="site setting ask-row"><label for="ask-cloud">${t("popup.ask.title")}<span>${sub}</span></label>
    <select id="ask-cloud" data-ask-cloud>${opt("always", t("popup.ask.always"))}${opt("never", t("popup.ask.never"))}</select></div>`;
}

/** family-circle.md: "Family circle: Not linked / Link", "Sending alerts" (toggle), "Paused", "Leave family circle". */
function familyRow(x: Model): string {
  const t = tr(langOf(x));
  const f = x.family;
  if (!f) return `<div class="site family-row"><div>${t("popup.family")}<span>${t("popup.family.notLinked")}</span></div><button class="btn sm ghost" data-act="family-link">${t("popup.family.link")}</button></div>`;
  if (x.confirmLeave)
    return `<div class="site family-row"><div>${t("popup.family.leaveQ", { name: f.familyName ? `<bdi>${escHtml(f.familyName)}</bdi>` : t("popup.family.thisCircle") })}<span>${t("popup.family.leaveSub")}</span></div>
      <span class="acts"><button class="btn sm" data-act="family-leave-yes">${t("popup.family.leave")}</button> <button class="btn sm ghost" data-act="family-leave-no">${t("popup.family.stay")}</button></span></div>`;
  const name = f.familyName ? `<bdi>${escHtml(f.familyName)}</bdi>` : "";
  const status = f.alertsEnabled
    ? (name ? t("popup.family.sendingTo", { name }) : t("popup.family.sending"))
    : (name ? t("popup.family.pausedTo", { name }) : t("popup.family.paused"));
  return `<div class="site family-row" data-family-row><div id="fam-label">${t("popup.family")}<span>${status}. <button class="link" data-act="family-leave">${t("popup.family.leaveLink")}</button></span></div>
    <button class="toggle" role="switch" aria-checked="${f.alertsEnabled}" aria-labelledby="fam-label" data-act="family-toggle"></button></div>`;
}

const escHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** "ScamShield works on WhatsApp Web and Gmail." when this tab is neither; the end of the scrolling area. */
function supportedNote(x: Model): string {
  return x.onSupportedSite ? "" : `<p class="info">${tr(langOf(x))("popup.supported")}</p>`;
}

function footer(left: string, right: string): string {
  return `<div class="pf"><span>${left}</span>${right}</div>`;
}

const checkLink = (lang: UiLang) => `<button class="link" data-act="open-web">${tr(lang)("popup.checkMessage")}</button>`;
/** large-text.md: the hosted app matches the extension's text size once via ?text=. */
const webUrl = (x: Model) => `${WEB_CHECK_URL}?text=${x.settings.largeText ? "large" : "normal"}`;

function setupView(x: Model, state: PopupState): string {
  const t = tr(langOf(x));
  const status = x.status.ok ? x.status : null;
  const progress = x.liveProgress ?? (status?.downloadProgress !== undefined && status.downloadProgress < 1 ? status.downloadProgress : undefined);
  const downloading = state === "setup-downloading" || x.downloading;
  const pct = progress !== undefined ? Math.round(progress * 100) : undefined;
  const bar = downloading
    ? `<div class="prog${pct === undefined ? " indeterminate" : ""}" role="progressbar" aria-label="${t("common.downloadAria")}"${pct !== undefined ? ` aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"` : ""}><i${pct !== undefined ? ` style="width:${pct}%"` : ""}></i></div>
       <div class="pk"><span>${t("common.downloading")}</span><span>${pct !== undefined ? `${pct}%` : ""}</span></div>`
    : `<div class="acts"><button class="btn sm" data-act="download">${t("common.downloadNano")}</button></div>`;
  const first = x.askBeforeCloud ? t("popup.dl.firstAsk") : t("popup.dl.firstCloud");
  // (askBeforeCloud is true unless the user chose "don't ask": the default asks first while Nano is missing.)
  return `${header(state, langOf(x))}<div class="pb dl">
      <h3>${t("common.gettingReady")}</h3>
      <p>${downloading ? t("common.dl.downloading") : t("common.dl.needs")}</p>
      ${bar}
      <ul><li>${TICK}<span>${first}</span></li><li>${TICK}<span>${t("common.noAccount")}</span></li></ul>
      <div class="sites">${langRow(x)}</div>
    </div>
    <div class="pf"><span>${t("popup.dl.slow")}</span><button class="link" data-act="continue">${t("common.continue")}</button></div>`;
}

function render() {
  if (!m) return;
  const x = m;
  const lang = langOf(x);
  const t = tr(lang);
  applyTextSize(document, x.settings.largeText);
  applyPageLang(document, lang);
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
      ? `<div class="banner" role="status"><b>${t("popup.offline.ready.b")}</b>${t("popup.offline.ready.text")}</div>`
      : `<div class="banner" role="status"><b>${t("popup.offline.quick.b")}</b>${t("popup.offline.quick.text")}</div>`;
  }
  if (state === "error") {
    body = `<div class="err"><p>${t("popup.err")}</p><button class="btn sm" data-act="restart">${t("popup.restart")}</button></div>`;
  } else if (state === "paused") {
    body = `<p class="line">${t("popup.pausedLine")}</p>`;
  } else {
    body = today(x, state === "offline") + split(x, state === "offline");
    if (state === "unavailable")
      body += `<p class="note">${x.askBeforeCloud ? t("popup.unavail.ask") : t("popup.unavail.cloud")}</p>`;
  }
  const left = status
    ? status.model === "downloadable" ? `<button class="link" data-act="download">${t("popup.getModel")}</button>` : modelFooter(status.model, status.downloadProgress, lang)
    : t("popup.notRunning");
  const waveHtml = state === "error" ? "" : waveBannerHtml(wave, lang, { hidden: x.waveHidden, now: Date.now(), tzOffsetMinutes: tzOffset(), boardUrl: WEB_COMMUNITY_URL });
  root.innerHTML = `${header(state, lang)}${banner}${waveHtml}<div class="pb">${body}${sitesList(x)}${supportedNote(x)}</div>${footer(left, checkLink(lang))}`;
}

// ---------- events ----------

root.addEventListener("change", (e) => {
  const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-ask-cloud]");
  if (!sel) return;
  const askBeforeCloud = sel.value === "never" ? false : null; // null = the default (ask)
  void setSettings({ askBeforeCloud }); // storage.onChanged re-renders
});

root.addEventListener("toggle", (e) => {
  if ((e.target as HTMLElement).matches?.("details.settings")) settingsOpen = (e.target as HTMLDetailsElement).open;
}, true);

root.addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  // "See scams this week": open the hosted board in a tab (decided before any await, so the default is stopped).
  const board = t.closest<HTMLAnchorElement>('a[data-act="wave-board"]');
  if (board) {
    e.preventDefault();
    void chrome.tabs.create({ url: board.href });
    return;
  }
  // "English | اردو": stored with the other settings; storage.onChanged re-renders here and in every open card.
  const langBtn = t.closest<HTMLElement>("[data-lang]");
  if (langBtn && m) {
    const lang = langBtn.dataset.lang;
    if (isUiLang(lang) && lang !== m.settings.uiLang) await setSettings({ uiLang: lang });
    return;
  }
  const setting = (t.closest<HTMLElement>("[data-setting]") ?? t.closest<HTMLElement>("[data-setting-row]"))?.dataset;
  const key = (setting?.setting ?? setting?.settingRow) as "linkCheck" | "largeText" | "shareReports" | "bgAlerts" | undefined;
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
  if (act === "wave-hide") {
    const key = t.closest<HTMLElement>("[data-key]")?.dataset.key;
    if (key) {
      m = { ...m, waveHidden: key };
      render();
      (root.querySelector<HTMLElement>(".pb button, .pb [href], .pb select") ?? root).focus?.();
      await chrome.storage.local.set({ [WAVE_HIDDEN_KEY]: key }).catch(() => undefined);
    }
  }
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
  if (RC_KEY in changes) void loadWave();
  if (WAVE_HIDDEN_KEY in changes || DIAG_KEY in changes || LIST_DIAG_KEY in changes || STATS_KEY in changes || SITES_KEY in changes || DISMISS_KEY in changes || SETTINGS_KEY in changes || FAMILY_KEY in changes) void refresh();
});
addEventListener("online", () => void refresh());
addEventListener("offline", () => void refresh());

void refresh();
void loadWave();
