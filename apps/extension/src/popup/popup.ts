// Minimal popup: model status (+ download button), today's counters, per-site toggles.
// The designed popup (docs/design/05-popup.html, states normal / offline / downloading) comes in its own task.

import "../lib/base.css";
import "./popup.css";
import { send, type ModelStatus, type Site } from "../lib/messages.ts";
import { onDeviceStatus, startModelDownload } from "../lib/model.ts";
import { currentStats, dayKey, siteToggles, SITES_KEY, STATS_KEY } from "../lib/stats.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const MODEL_TEXT: Record<ModelStatus, string> = {
  available: "Ready. Messages are checked on this laptop.",
  downloading: "Downloading. Until it's ready, checks use the cloud with names and numbers masked.",
  downloadable: "Not downloaded yet. Until it is, checks use the cloud with names and numbers masked.",
  unavailable: "Not available on this laptop. Checks use the cloud with names and numbers masked.",
};

function showModel(status: ModelStatus, progress?: number) {
  $("model-status").textContent = MODEL_TEXT[status];
  $("download").hidden = status !== "downloadable" && status !== "downloading";
  const bar = $("progress");
  bar.hidden = status !== "downloading" || progress === undefined;
  if (progress !== undefined) (bar.firstElementChild as HTMLElement).style.width = `${Math.round(progress * 100)}%`;
}

async function refreshStatus() {
  const res = await send({ type: "status" }).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
  if (!res.ok) {
    showModel(await onDeviceStatus());
    $("cloud-status").textContent = `Couldn't reach the checker: ${res.error}`;
    return;
  }
  showModel(res.model, res.downloadProgress);
  $("cloud-status").textContent = !navigator.onLine
    ? "You're offline. Only on-device checks can run."
    : res.cloud.auth && res.cloud.appCheck
      ? "Cloud second opinion: connected."
      : `Cloud second opinion: not connected${res.cloud.error ? ` (${res.cloud.error})` : ""}.`;
}

async function refreshStats() {
  const s = currentStats((await chrome.storage.local.get(STATS_KEY))[STATS_KEY], dayKey());
  $("checked").textContent = String(s.checkedToday);
  $("scams").textContent = String(s.scamsToday);
  $("split").textContent = `On this laptop ${s.onDevice} · Cloud, masked ${s.cloud} · Quick check ${s.rules}`;
}

async function setupSites() {
  const sites = siteToggles((await chrome.storage.sync.get(SITES_KEY))[SITES_KEY]);
  for (const site of Object.keys(sites) as Site[]) {
    const box = $<HTMLInputElement>(`site-${site}`);
    box.checked = sites[site];
    box.addEventListener("change", async () => {
      const now = siteToggles((await chrome.storage.sync.get(SITES_KEY))[SITES_KEY]);
      await chrome.storage.sync.set({ [SITES_KEY]: { ...now, [site]: box.checked } });
    });
  }
}

$("download").addEventListener("click", async () => {
  const btn = $<HTMLButtonElement>("download");
  btn.disabled = true;
  btn.textContent = "Downloading...";
  try {
    showModel(await startModelDownload((p) => showModel("downloading", p)));
  } catch (e) {
    $("model-status").textContent = `Download didn't start: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    btn.disabled = false;
    btn.textContent = "Download Gemini Nano";
  }
});

chrome.storage.onChanged.addListener((changes) => {
  if (STATS_KEY in changes) void refreshStats();
});

void refreshStats();
void setupSites();
void refreshStatus();
