# Feature: Remote Config (Tier 2)

Surfaces: web app (all pages), extension (offscreen document, popup). Values shown on `/under-the-hood` (`under-the-hood.md`). Template: `remoteconfig.template.json`. No design file: the values card on Under the hood is composed from design-system pieces (see §3).

## 1. User story
As the ScamShield team, when a new scam wave starts ("sim block" messages) or the cloud bill needs a pause, I want to change detection behaviour for every user in minutes, without shipping a new web build or extension version. As a judge, I want to see that change happen live.

## 2. Flow and UI states
1. On app start (web) / offscreen document start (extension): set `defaultConfig` from the built-in defaults, apply `minimumFetchIntervalMillis`, then `fetchAndActivate()` in the background. Checks never wait for it; they use whatever is active (defaults or last activated values, persisted by the SDK in IndexedDB).
2. Refetch when the tab becomes visible (`visibilitychange`), every 5 minutes while open, and on "Refresh values" on Under the hood. If the SDK version has real-time updates for web (`onConfigUpdate`), subscribe and `activate()` on update; verify the name in the current docs before using it, otherwise rely on refetching.
3. Every check reads the active values through `apps/web/src/lib/checkOptions.ts` (owned by `check-message.md`), which until now used the template defaults.

User-visible effects (copy exact):
| Parameter | Effect |
|---|---|
| `escalation_threshold` (NUMBER, default 0.6) | Passed as `CheckOptions.escalationThreshold`; `shouldEscalate()` auto-asks the cloud below it. |
| `cloud_escalation_enabled` (BOOLEAN, default true) | `false`: core `cloudGate()` returns `"disabled"`: no masked hybrid fallback in stage 1 (rules-only result, `reason: "on_device_unavailable"`), no automatic escalation, and `secondOpinion` throws `CloudDisabled("disabled")` even with `userConfirmed`. "Explain in detail" is disabled with the line "Second opinions are paused right now. Your laptop's verdict still stands." |
| `scam_keywords_extra` (JSON array, default `[]`) | Passed as `CheckOptions.extraKeywords`; each hit adds a `keyword:<word>` signal in stage 0. |
| `prompt_version` (STRING, default "v1") | Selects the prompt set. Only `PROMPT_VERSION` ("v1") exists in this build; an unknown value falls back to v1 and Under the hood shows "Remote Config asks for {v2}. This build only has v1, so v1 is in use." |
| `community_enabled` (BOOLEAN, default true) | `false`: nav item "Scams this week" hidden, report buttons hidden, `/community` shows its turned-off state. |

Status states on the Under the hood "Remote Config" card:
| State | Copy |
|---|---|
| No fetch yet / offline at start | "Using built-in defaults. We'll fetch the latest values when you're online." |
| Fetching | "Fetching the latest values…" |
| Success | "Last fetched {relative time}." |
| Failure | "Couldn't fetch the latest values. Using {built-in defaults / values fetched {relative time}}." |
| Throttled | "Values were fetched less than a minute ago. Try again shortly." |

## 3. UI spec
No new page. On `/under-the-hood` a `--surface` card (1px `--line`, radius 14px, padding 22px) titled "Remote Config" (Bitter 19px): status line, then a two-column list (`dl`) of the five keys. Key in Fira Sans 600 14px (shown as the real key, e.g. `escalation_threshold`, inside `<code>`), value in Fira Sans 15px, and a small `--ink-3` source note: "From Remote Config" (source `remote`) or "Built-in default" (`default`/`static`). Button `.btn.ghost.sm` "Refresh values". At 375px the `dl` stacks key above value. The status line is `role="status"`. No motion.

## 4. Data and API contracts
**Core (pure, `packages/core/src/config.ts`, exported):**
```ts
export const REMOTE_KEYS = ["escalation_threshold", "cloud_escalation_enabled", "scam_keywords_extra", "prompt_version", "community_enabled"] as const;
export type RemoteKey = typeof REMOTE_KEYS[number];
export const REMOTE_DEFAULTS: Record<RemoteKey, string> = { escalation_threshold: "0.6", cloud_escalation_enabled: "true", scam_keywords_extra: "[]", prompt_version: "v1", community_enabled: "true" };
export interface RemoteValues { escalationThreshold: number; cloudEscalationEnabled: boolean; scamKeywordsExtra: string[]; promptVersion: string; communityEnabled: boolean }
export function parseRemoteValues(get: (key: RemoteKey) => string): RemoteValues;
```
Parsing rules: threshold = `Number(x)`, must be finite and in 0..1, else 0.6. Booleans: `"true"`/`"false"` (case-insensitive), else default. Keywords: `JSON.parse`, keep strings only, trim + lowercase, 2–40 chars, dedupe, max 50; invalid JSON → `[]`. Prompt version: must match `/^v\d+$/`, else "v1".

**Web (`apps/web/src/lib/remoteConfig.ts`):**
```ts
import { getRemoteConfig, fetchAndActivate, getValue } from "firebase/remote-config";
export interface RemoteSnapshot {
  values: RemoteValues; raw: Record<RemoteKey, string>;
  sources: Record<RemoteKey, "static" | "default" | "remote">;      // Value.getSource()
  status: "no-fetch-yet" | "fetching" | "success" | "failure" | "throttle";  // from rc.lastFetchStatus
  fetchedAt: number | null;                                           // rc.fetchTimeMillis (-1 → null)
  activePromptVersion: string;                                        // what the app really uses
}
export function initRemoteConfig(): void;            // sets settings + defaultConfig, starts first fetch
export function refreshRemoteConfig(): Promise<RemoteSnapshot>;
export function useRemoteConfig(): RemoteSnapshot;   // React hook, re-renders on activate
```
- `rc.settings = { minimumFetchIntervalMillis: 60_000, fetchTimeoutMillis: 10_000 }` in every build (the live demo needs fast propagation; traffic is tiny).
- `rc.defaultConfig = REMOTE_DEFAULTS`.
- `checkOptions.ts` maps `{ escalationThreshold, cloudEscalationEnabled, extraKeywords: scamKeywordsExtra }` from the snapshot; `askBeforeCloud` comes from settings (`privacy-settings.md`).
- Verify every name above (`getRemoteConfig`, `fetchAndActivate`, `getValue`, `Value.getSource`, `lastFetchStatus`, `fetchTimeMillis`, and `onConfigUpdate` if used) against the current `firebase/remote-config` typings before coding.

**Extension:** the offscreen document calls the same `initRemoteConfig` logic (file `apps/extension/src/offscreen/remoteConfig.ts`, same contract) and uses the values for every `checkMessage`. After each activate it posts the snapshot to the service worker, which stores it in `chrome.storage.local["remoteConfig"]` (a `RemoteSnapshot`; plain key names like the existing `stats` / `sites` / `modelDownload`). Messages (add to `Request` / `parseRequest` in `apps/extension/src/lib/messages.ts`): `{ type: "rc:get" }` → `{ ok: true, snapshot: RemoteSnapshot }`; `{ type: "rc:refresh" }` → same, after a fetch. The popup reads `remoteConfig` only to hide report buttons when `communityEnabled` is false.

**Publishing values:** for the demo use the Firebase console or the Firebase MCP tool `remoteconfig_update_template`. Warning: `firebase deploy --only remoteconfig` overwrites console values with `remoteconfig.template.json`; only deploy it to reset to defaults.

**Demo script (proves behaviour changes without a release):**
1. On `/check`, paste "Sim block notice, reply 1 now". Expected: "Looks safe", source `rules` (stage 0, under 40 chars, no signals).
2. Publish `scam_keywords_extra = ["sim block"]`. Press "Refresh values" on Under the hood: `scam_keywords_extra` now says "From Remote Config".
3. Check the same message again. Expected: signal `keyword:sim block`, stage 1 runs (on-device), verdict is no longer the rules-only "safe".
4. Publish `escalation_threshold = 0.95`, refresh, check fixture `s03`: the on-device verdict is followed by an automatic masked second opinion (stage 2, reason "low confidence").
5. Publish `community_enabled = false`, refresh: "Scams this week" leaves the nav. Reset all values afterwards.
Record each step in Under the hood screenshots (`rc-before.png`, `rc-after-keyword.png`, `rc-threshold.png`).

## 5. Privacy notes
- Remote Config only flows down. The fetch sends the Firebase installation id and app metadata, never message text, settings, history or verdicts.
- Remote Config can make the app more cautious or stop cloud use; it can never turn on a path that sends unmasked text, because masking is enforced in core regardless of any value.
- `scam_keywords_extra` is matched locally in stage 0; nothing about matches is reported back.

## 6. Acceptance criteria
1. `REMOTE_DEFAULTS` equals the default values in `remoteconfig.template.json` (unit test reads the JSON file).
2. With no network, the app starts and checks work with defaults; Under the hood shows "Using built-in defaults…".
3. After a value is published and "Refresh values" is pressed, the new value and source "From Remote Config" show within one fetch, with no rebuild or reload.
4. Demo steps 1–3 change the verdict path of "Sim block notice, reply 1 now" from `rules` to stage 1.
5. `cloud_escalation_enabled = false` disables "Explain in detail" with the exact copy and prevents every `runHybrid`/`runCloud` call.
6. `community_enabled = false` hides the nav item and report buttons.
7. Invalid remote values (threshold "abc", keywords "not json", prompt "latest") fall back to defaults and never crash.
8. The extension uses the same values (verified by checking the sim-block message in WhatsApp Web after publishing).

## 7. Test cases
- **Defaults vs template (unit):** read `remoteconfig.template.json`, compare each `defaultValue.value` with `REMOTE_DEFAULTS`.
- **Parsing (unit):** `"1.5"` → 0.6; `"0.95"` → 0.95; `'["Sim Block", "sim block", "x", 5]'` → `["sim block"]`; `"FALSE"` → false; `"v2"` → "v2" (then the app falls back to v1 and reports it).
- **Keyword effect (unit, core):** `analyzeHeuristics("Sim block notice, reply 1 now").needsModel === false`; with `["sim block"]` → `true` and signal `keyword:sim block`.
- **Escalation (unit, core):** an on-device result for `s03` with confidence 0.8 → `shouldEscalate` false at 0.6, true at 0.95.
- **Privacy (unit, core):** with `cloudEscalationEnabled: false` and `isOnDeviceAvailable` false, `checkMessage(s04.text)` calls neither `runHybrid` nor `runCloud` (spies) and returns `source: "rules"`, `reason: "on_device_unavailable"`; `secondOpinion` with `{ cloudEscalationEnabled: false, userConfirmed: true }` rejects with `CloudDisabled`.
- **Privacy (network, manual):** during a Remote Config fetch, the request body to `firebaseremoteconfig.googleapis.com` contains no text from the message being checked.

## 8. Status
**Extension done 2026-11-29 (extension-builder); web and core still to do.**
- Core has no `config.ts` yet, so `apps/extension/src/lib/remoteValues.ts` holds `REMOTE_DEFAULTS`, `parseRemoteValues` (spec parsing rules) and `checkOptionsFrom`; replace with core's when it lands. `RemoteSnapshot` / `REMOTE_KEYS` types are in `src/lib/messages.ts`.
- `apps/extension/src/offscreen/remoteConfig.ts`: `isSupported()` check (IndexedDB), `rc.settings = { minimumFetchIntervalMillis: 60_000, fetchTimeoutMillis: 10_000 }`, `defaultConfig = REMOTE_DEFAULTS`, `fetchAndActivate` at start and every 5 min; every `checkMessage` in the offscreen document uses the active values (`config: () => checkOptionsFrom(...)`). Each activate is posted to the SW (`rc:snapshot`), which stores `chrome.storage.local["remoteConfig"]`; `rc:get` / `rc:refresh` messages work from extension pages. Content scripts read `values.cloudEscalationEnabled` from that key (link-check cloud button).
- Verified in dev Chrome: the SDK runs in the offscreen document; `fetchAndActivate` status `success`, all five keys source `remote`, snapshot stored for the pages.
- Tests: `apps/extension/test/config-family.test.ts` (defaults equal `remoteconfig.template.json`, parsing fallbacks, an extra keyword reaching stage 0 without a rebuild).
- **Demo note:** the demo message "Sim block notice, reply 1 now" no longer works for step 1: core stage 0 now flags it by itself (`threat_block`, needsModel true). Use a phrase with no signals, e.g. "Golden ticket draw tonight, reply 1" with `scam_keywords_extra = ["golden ticket"]`.
