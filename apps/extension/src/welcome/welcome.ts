// Welcome tab (onboarding.md). Reads no messages and makes no Firebase calls; the only download is Chrome's own
// Gemini Nano download, started from the user's click (LanguageModel.create needs user activation).

import "../lib/base.css";
import "./welcome.css";
import { send, type Site } from "../lib/messages.ts";
import { applyTextSize, setSettings } from "../lib/settings.ts";
import { applyPageLang } from "../i18n/langSwitch.ts";
import { t } from "../i18n/strings.ts";
import { isUiLang } from "@scamshield/core";
import { onDeviceStatus, startModelDownload } from "../lib/model.ts";
import { DOWNLOAD_KEY, ONBOARDING_KEY, onboardingFrom, SETTINGS_KEY, settingsFrom, siteToggles, SITES_KEY, type OnboardingStep } from "../lib/stats.ts";
import { PRACTICE_CHAT_URL, WEB_CHECK_URL, WEB_PRIVACY_URL, WHATSAPP_URL } from "../lib/urls.ts";
import { welcomeHtml, type FamilyFlow, type SitePermission, type WelcomeState } from "./view.ts";

const DEV = import.meta.env.MODE === "development";
const ORIGINS: Record<Site, string> = { whatsapp: "https://web.whatsapp.com/*", gmail: "https://mail.google.com/*" };
const root = document.getElementById("root") as HTMLElement;
const q = new URLSearchParams(location.search);

let s: WelcomeState = {
  step: 1, model: "unavailable", downloading: false, downloadError: false, online: navigator.onLine, cloudWhileDownloading: true,
  sites: { whatsapp: true, gmail: true }, perms: { whatsapp: "granted", gmail: "granted" }, privacyUrl: WEB_PRIVACY_URL,
};

/** Dev builds only: ?step=1|2|3|done&emulate=downloadable|downloading|available|unavailable|error|offline&progress=0.4&perm=withheld|declined */
function emulate(x: WelcomeState): WelcomeState {
  if (!DEV) return x;
  const e = q.get("emulate");
  const perm = q.get("perm") as SitePermission | null;
  let y = { ...x };
  if (e === "error") y = { ...y, model: "downloadable", downloadError: true };
  else if (e === "offline") y = { ...y, model: "downloading", online: false };
  else if (e === "downloadable" || e === "downloading" || e === "available" || e === "unavailable") y = { ...y, model: e };
  if (q.has("progress")) y.progress = Number(q.get("progress"));
  if (perm) y.perms = { ...y.perms, whatsapp: perm };
  if (q.has("large")) y.largeText = true;
  if (q.get("lang") === "ur") y.lang = "ur";
  const fam = q.get("family");
  if (fam === "consent") y = { ...y, view: "family", family: { stage: "consent", code: "K7Q4MP", label: "Ammi\u2019s laptop", familyName: "Khan family" } };
  if (fam === "joined") y = { ...y, view: "family", family: { stage: "joined", code: "K7Q4MP", label: "Ammi\u2019s laptop", familyName: "Khan family" } };
  if (fam === "bad") y = { ...y, view: "family", family: { stage: "code", code: "K7Q4MQ", label: "", error: "bad_code" } };
  return y;
}

async function permission(site: Site): Promise<SitePermission> {
  try {
    return (await chrome.permissions.contains({ origins: [ORIGINS[site]] })) ? "granted" : "withheld";
  } catch {
    return "granted";
  }
}

async function load() {
  const [local, sync, model, wa, gm] = await Promise.all([
    chrome.storage.local.get([ONBOARDING_KEY, SETTINGS_KEY, DOWNLOAD_KEY]),
    chrome.storage.sync.get(SITES_KEY),
    onDeviceStatus(),
    permission("whatsapp"),
    permission("gmail"),
  ]);
  const saved = (local[DOWNLOAD_KEY] as { progress?: number } | undefined)?.progress;
  const stepParam = q.get("step");
  const step: OnboardingStep = DEV && stepParam ? (stepParam === "done" ? "done" : (Number(stepParam) as 1 | 2 | 3)) : onboardingFrom(local[ONBOARDING_KEY]).step;
  s = emulate({
    ...s, step, model, online: navigator.onLine, progress: s.downloading ? s.progress : saved,
    cloudWhileDownloading: settingsFrom(local[SETTINGS_KEY]).cloudWhileDownloading,
    largeText: settingsFrom(local[SETTINGS_KEY]).largeText,
    lang: settingsFrom(local[SETTINGS_KEY]).uiLang,
    view: s.view ?? (location.hash === "#family" ? "family" : "steps"),
    family: s.family ?? (location.hash === "#family" ? { stage: "code", code: "", label: "" } : undefined),
    sites: siteToggles(sync[SITES_KEY]),
    perms: { whatsapp: s.perms.whatsapp === "declined" ? "declined" : wa, gmail: s.perms.gmail === "declined" ? "declined" : gm },
  });
}

function render(focus = false) {
  applyTextSize(document, !!s.largeText);
  applyPageLang(document, s.lang ?? "en");
  document.title = t(s.lang ?? "en", "welcome.title");
  root.innerHTML = welcomeHtml(s);
  if (!focus) return;
  const h = document.getElementById("step-heading");
  h?.focus();
  const live = document.getElementById("live");
  if (live) live.textContent = `${s.step === "done" ? "" : `${t(s.lang ?? "en", "welcome.stepOf", { n: s.step })}. `}${h?.textContent ?? ""}`;
}

async function go(step: OnboardingStep) {
  s = { ...s, step };
  await chrome.storage.local.set({ [ONBOARDING_KEY]: step === "done" ? { step, completedAt: Date.now() } : { step } });
  render(true);
}

async function download() {
  s = { ...s, downloading: true, downloadError: false, progress: undefined };
  render();
  try {
    await startModelDownload((p) => {
      s = { ...s, progress: p };
      if (s.step === 2) render();
    });
    s = { ...s, downloading: false, model: await onDeviceStatus() };
  } catch (e) {
    console.warn("Gemini Nano download failed", e);
    s = { ...s, downloading: false, downloadError: true };
  }
  if (s.step === 2) render();
}

function setFamily(patch: Partial<FamilyFlow>, focus = false) {
  s = { ...s, family: { ...(s.family as FamilyFlow), ...patch } };
  render(focus);
}

// Keep typed values in state so re-renders (storage changes) don't lose them.
root.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (!s.family) return;
  if (t.id === "family-code") s.family.code = t.value;
  if (t.id === "family-label") s.family.label = t.value;
});

async function familyAction(act: string) {
  const f = s.family;
  if (!f) return;
  if (act === "family-notnow") {
    history.replaceState(null, "", location.pathname);
    s = { ...s, view: "steps", family: undefined };
    render(true);
    return;
  }
  if (act === "family-continue") {
    setFamily({ busy: true, error: undefined });
    const res = await send({ type: "family-lookup", code: f.code }).catch(() => ({ ok: false as const, error: "offline" }));
    if (res.ok) setFamily({ stage: "consent", familyName: res.familyName, busy: false }, true);
    else setFamily({ error: res.error, busy: false });
  }
  if (act === "family-join") {
    setFamily({ busy: true, error: undefined });
    const res = await send({ type: "family-join", code: f.code, deviceLabel: f.label }).catch(() => ({ ok: false as const, error: "offline" }));
    if (res.ok) setFamily({ stage: "joined", familyName: res.familyName, busy: false }, true);
    else setFamily({ error: res.error, busy: false });
  }
}

root.addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  // "English | اردو": stored with the other settings; storage.onChanged re-renders (typed family fields are kept in state).
  const langBtn = t.closest<HTMLElement>("[data-lang]");
  if (langBtn) {
    const lang = langBtn.dataset.lang;
    if (isUiLang(lang) && lang !== s.lang) await setSettings({ uiLang: lang });
    return;
  }
  const famAct = t.closest<HTMLElement>("[data-act^='family-']")?.dataset.act;
  if (famAct) return familyAction(famAct);
  const settingKey = (t.closest<HTMLElement>("[data-setting]") ?? t.closest<HTMLElement>("[data-setting-row]"))?.dataset;
  if (settingKey?.setting === "largeText" || settingKey?.settingRow === "largeText") {
    await setSettings({ largeText: !s.largeText });
    return;
  }
  const allow = t.closest<HTMLElement>("[data-allow]")?.dataset.allow as Site | undefined;
  if (allow) {
    // Must run inside the click: permissions.request needs a user gesture.
    const ok = await chrome.permissions.request({ origins: [ORIGINS[allow]] }).catch(() => false);
    s = { ...s, perms: { ...s.perms, [allow]: ok ? "granted" : "declined" } };
    if (!ok) await chrome.storage.sync.set({ [SITES_KEY]: { ...s.sites, [allow]: false } });
    render();
    return;
  }
  const sw = t.closest<HTMLButtonElement>("[data-switch]") ?? t.closest<HTMLElement>(".site")?.querySelector<HTMLButtonElement>("[data-switch]");
  if (sw && !sw.disabled) {
    const site = sw.dataset.switch as Site;
    const now = siteToggles((await chrome.storage.sync.get(SITES_KEY))[SITES_KEY]);
    await chrome.storage.sync.set({ [SITES_KEY]: { ...now, [site]: !now[site] } });
    return; // storage.onChanged re-renders
  }
  const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
  if (act === "next" && s.step !== "done") await go(s.step === 3 ? "done" : ((s.step + 1) as 2 | 3));
  if (act === "back" && (s.step === 2 || s.step === 3)) await go((s.step - 1) as 1 | 2);
  if (act === "finish") await go("done");
  if (act === "download") await download();
  if (act === "open-whatsapp") void chrome.tabs.create({ url: WHATSAPP_URL });
  if (act === "open-web") void chrome.tabs.create({ url: WEB_CHECK_URL });
  if (act === "open-practice") void chrome.tabs.create({ url: PRACTICE_CHAT_URL });
});

chrome.storage.onChanged.addListener(async (changes) => {
  if (SITES_KEY in changes || DOWNLOAD_KEY in changes || SETTINGS_KEY in changes) {
    await load();
    render();
  }
});
addEventListener("online", () => void load().then(() => render()));
addEventListener("offline", () => void load().then(() => render()));

// Catch a download started elsewhere (popup) while step 2 is visible.
setInterval(async () => {
  if (s.step !== 2 || s.downloading) return;
  const model = await onDeviceStatus();
  if (model !== s.model) {
    await load();
    render();
  }
}, 3000);

void load().then(() => render(true));
