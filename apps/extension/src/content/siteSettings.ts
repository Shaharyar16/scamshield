// What a content script needs to know, kept live: the user's settings (chrome.storage.local["settings"]), the
// site toggle (sync "sites") and the cloud switch from the last Remote Config snapshot (local "remoteConfig").

import type { RemoteSnapshot, Site } from "../lib/messages.ts";
import { settingsFrom, SETTINGS_KEY, siteToggles, SITES_KEY, type Settings } from "../lib/stats.ts";

const RC_KEY = "remoteConfig";

export interface SiteState {
  enabled: boolean;
  settings: Settings;
  cloudEnabled: boolean;
  /** Remote Config community_enabled: false hides report buttons. */
  communityEnabled: boolean;
}

export function watchSiteState(site: Site, onChange: (s: SiteState) => void): () => SiteState {
  let state: SiteState = { enabled: false, settings: settingsFrom(undefined), cloudEnabled: true, communityEnabled: true };
  const cloudFrom = (rc: unknown) => (rc as RemoteSnapshot | undefined)?.values?.cloudEscalationEnabled !== false;
  const communityFrom = (rc: unknown) => (rc as RemoteSnapshot | undefined)?.values?.communityEnabled !== false;
  void (async () => {
    const [sync, local] = await Promise.all([chrome.storage.sync.get(SITES_KEY), chrome.storage.local.get([SETTINGS_KEY, RC_KEY])]);
    state = { enabled: siteToggles(sync[SITES_KEY])[site], settings: settingsFrom(local[SETTINGS_KEY]), cloudEnabled: cloudFrom(local[RC_KEY]), communityEnabled: communityFrom(local[RC_KEY]) };
    onChange(state);
  })();
  chrome.storage.onChanged.addListener((changes, area) => {
    let next = state;
    if (area === "sync" && SITES_KEY in changes) next = { ...next, enabled: siteToggles(changes[SITES_KEY].newValue)[site] };
    if (area === "local" && SETTINGS_KEY in changes) next = { ...next, settings: settingsFrom(changes[SETTINGS_KEY].newValue) };
    if (area === "local" && RC_KEY in changes) next = { ...next, cloudEnabled: cloudFrom(changes[RC_KEY].newValue), communityEnabled: communityFrom(changes[RC_KEY].newValue) };
    if (next !== state) {
      state = next;
      onChange(state);
    }
  });
  return () => state;
}
