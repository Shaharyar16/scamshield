# Feature: Under the hood (Tier 2)

Route: `/under-the-hood` (linked from the footer, the landing page and every "where checked" line: "See how this was checked"). No design file: compose from `base.css`, the table pattern of `07-community.html`, the split bar of `05-popup.html` and the local/cloud boxes of `03-explain.html`. Built for judges: it makes the hybrid routing visible and provable.

## 1. User story
As a hackathon judge, I want to see, for each check, which stage it reached, whether it ran on-device or in the cloud, which inference mode the SDK used, how long it took, and the exact masked text that left the laptop, so I can trust the privacy claim instead of taking it on faith.

## 2. Flow and UI states
The page reads the local log, subscribes to new entries (BroadcastChannel `scamshield-hood`, so a check run on `/check` in another tab appears live), polls model availability every 5 s, and shows Remote Config values.

Sections, top to bottom:
1. Header: H1 "Under the hood". Sub "Every check, step by step: what ran, where it ran, and exactly what left this laptop. This log is kept only on this laptop."
2. Status cards (3): **Gemini Nano on this laptop**, **Remote Config** (`remote-config.md` §3), **This session** (counts + split bar).
3. **Try a sample**: buttons "Run an ordinary message" (fixture `n01`), "Run a scam message" (`s03`), "Run a family emergency and explain it" (`s04` then `secondOpinion`). Results appear as new log rows; a link "Open it in Check a message" goes to `/check` prefilled.
4. **Recent checks** log table + "Clear log" button.

| State | Copy (exact) |
|---|---|
| Model: available | Green tag "Ready". "Gemini Nano is ready. Messages are checked on this laptop." |
| Model: downloading | Amber text "Downloading {pct}%" + progress bar. "Until it's ready, checks use the cloud with names and numbers masked." (or, if `cloudWhileDownloading` is off: "Until it's ready, checks use the quick look only.") |
| Model: downloadable | "Gemini Nano hasn't been downloaded on this laptop yet." Button "Download Gemini Nano". |
| Model: unavailable | "Gemini Nano isn't available in this browser." Detail line: "Prompt API: {found / not found}. Chrome {version}." |
| Log empty | "No checks yet in this browser. Run a sample above, or check a message." |
| Log loading | 3 skeleton rows. |
| Offline | Banner `role="status"`: "You're offline. Checks still run on this laptop; cloud steps will show as skipped." |
| Storage unavailable | "This log can't be saved in this browser window, so it only shows checks from this visit." (in-memory fallback) |
| Clear log confirm | Inline: "Clear the log on this laptop?" Buttons "Clear log" / "Keep it". After: "The log was cleared." |
| Failed call inside a row | Row status "Failed" + error text, e.g. "On-device call failed (NotSupportedError). Switched to the masked hybrid path." |

Row (collapsed) columns: "Time", "Message" (masked preview, 80 chars), "Furthest step" ("Quick look" / "Verdict" / "Second opinion"), "Where it ran" (source tag), "Mode" (`<code>ONLY_ON_DEVICE</code>` etc., or "No model" for rules), "Time taken" ("0.4 s"), "Sent" ("0 bytes" or "1.2 KB, masked").

Row (expanded):
- Pipeline strip: three steps "1 Quick look", "2 Verdict", "3 Second opinion". Reached steps solid ink; skipped ones `--ink-3` with the reason (from `CheckResult.reason` or the escalation decision): `ordinary` "Not needed: ordinary message", `confident` "Not needed: laptop was sure ({confidence}%)", `on_device_unavailable` "Off: Gemini Nano isn't ready and cloud checks are paused", `cloud_not_allowed` "Off: waiting for you to allow the cloud", `model_error` "Failed: the model didn't give a usable answer", `offline` "Skipped: no internet".
- Signals as `.chip`s (e.g. `credential_ask`, `has_link`, `keyword:sim block`).
- Calls list: one line per adapter call: "`runOnDevice` · `ONLY_ON_DEVICE` · on_device · 412 ms · 0 bytes".
- Escalation line if any: "Escalated because confidence 54% was below the threshold 60%" / "Escalated because the message is in Urdu script" / "You asked for a second opinion".
- Payload box: if bytes were sent, a `.box.cloud` captioned "Sent to Gemini (masked)" showing `maskedPayload` with mask chips, plus a "Show the full prompt" disclosure with the exact prompt text that was sent. If nothing was sent, a `.box.local` captioned "Stayed on your laptop" with "Nothing left this laptop for this check."
- Meta: "Prompt version v1 · Threshold 0.6 · Model {cloud model name or Gemini Nano}".

## 3. UI spec
- Page `max-width: 1240px`, padding `36px 96px` (1440) / `32px 48px` (1280) / `24px 16px` (375). H1 Bitter 40px 800.
- Status cards: grid `repeat(3, 1fr)` gap 16px, each `--surface`, 1px `--line`, radius 14px, padding 22px, H3 Bitter 19px. Split bar exactly like `.split` in 05-popup.html (green = on-device, cloud blue = cloud, `--sunk` = rules), key line "**{n}** checked on this laptop · **{n}** in the cloud, masked · **{n}** quick look only".
- Log: `<table>` styled like 07-community (13.5px `--ink-3` headers, 1px row lines). Mode identifiers use `<code>` in `ui-monospace, Consolas, monospace` 13px: they are SDK names shown as code, not labels (the only exception to "no all-caps labels").
- Below 1024px: status cards stack; the table hides "Mode" and "Sent" (they move into the expanded view). 375px: rows become blocks: time + tag, preview, "Furthest step · time taken".
- A11y: each row's expand control is a `<button aria-expanded>` in the first cell; progress bar is `role="progressbar"` with `aria-valuenow`; new rows announced politely ("New check: Scam, checked on this laptop, 0.4 seconds") at most once per 3 s.
- Reduced motion: no row highlight flash for new entries; use a static "New" text badge for 5 s instead.

## 4. Data and API contracts
```ts
// apps/web/src/lib/hood.ts
export type HoodMode = "ONLY_ON_DEVICE" | "PREFER_ON_DEVICE" | "ONLY_IN_CLOUD";
export interface HoodCall {
  adapter: "runOnDevice" | "runHybrid" | "runCloud" | "runOnDeviceImage";
  mode: HoodMode;
  inferenceSource: "on_device" | "in_cloud";      // runOnDevice/Image: on_device; runCloud: in_cloud; runHybrid: response.inferenceSource
  ms: number; ok: boolean; error?: string;
  bytesSent: number;                             // UTF-8 bytes of the prompt when inferenceSource is in_cloud, else 0
  prompt?: string;                               // ONLY stored when inferenceSource is in_cloud (it is masked); never for on-device calls
  model?: string;                                // CLOUD_MODEL_FAST / CLOUD_MODEL_DEEP when in_cloud
}
export interface HoodEntry {
  id: string; at: number; surface: "web" | "extension"; site: "web" | "whatsapp" | "gmail";
  kind: "text" | "screenshot" | "second_opinion";
  stageReached: 0 | 1 | 2; source: Source; verdict?: Verdict; confidence?: number; latencyMs: number;
  signals: string[]; calls: HoodCall[];
  preview: string;                               // maskText(text, names).masked, 80 chars
  maskedPayload?: string;                        // CheckResult.sentToCloud or SecondOpinion.maskedPayload
  escalation?: { reason: "low_confidence" | "language" | "user_asked"; threshold: number };
  skipped?: { stage: 1 | 2; reason: RulesReason | "confident" | "offline" };   // RulesReason from core types.ts
  availability: ModelStatus; promptVersion: string; threshold: number;
  historyId?: string;
}
export function instrument(adapters: ModelAdapters, trace: HoodCall[], guard?: { text: string; names?: string[] }): ModelAdapters;  // wraps each method, pushes a HoodCall
export function recordCheck(entry: Omit<HoodEntry, "id" | "at">): Promise<void>;         // writes + BroadcastChannel post
export function listHood(): Promise<HoodEntry[]>;                                       // newest first
export function clearHood(): Promise<void>;
```
- Storage: IndexedDB `scamshield` store `hood` (declared in `history.md` `db.ts`), keyPath `id`, index `by-at`, capped at the newest 50 entries. Never synced.
- Usage: every check site builds a trace: `const calls: HoodCall[] = []; const out = await checkMessage(text, instrument(adapters, calls), opts); await recordCheck({ ..., calls })`. Mode is derived from which adapter was called, so no core change is needed. Core's `CheckResult` doesn't say which mode ran when `source` is `"on-device"` (it could be `ONLY_ON_DEVICE` or a `PREFER_ON_DEVICE` call that stayed local), which is why the wrapper exists.
- Model status: `useModelStatus()` (`apps/web/src/hooks/useModelStatus.ts`) / `onDeviceStatus()` from `firebase.ts`; download percent from the `downloadprogress` monitor when this page started the download.
- Extension entries (optional, via the bridge in `history.md`): the service worker keeps the same `HoodEntry` shape in `chrome.storage.session["hood"]` (newest 50, `surface: "extension"`). Message `{ type: "hood:list" }` → `{ ok: true, entries: HoodEntry[] }`. The page merges by `at`.
- Samples use a small copy of fixture texts in `apps/web/src/lib/samples.ts` (`n01`, `s03`, `s04`), all invented.

## 5. Privacy notes
- The log is local only (IndexedDB / `chrome.storage.session`), capped, and clearable.
- Raw text never enters the log: previews are masked, and prompts are stored only for cloud-bound calls, which by the privacy invariant contain only masked text. On-device prompts (which contain raw text) are never stored.
- `instrument()` also acts as a tripwire in every build: given `guard`, it computes `maskText(guard.text, guard.names).map` and, if a `runHybrid` or `runCloud` prompt `containsPii` against it, throws `PrivacyViolation` before the real call and records the failure.
- The page shows what was sent; it never adds new network calls beyond the samples the user presses.

## 6. Acceptance criteria
1. Running `n01` adds a row: "Quick look", tag "Quick look", mode "No model", "0 bytes".
2. Running `s03` with Nano available adds a row: "Verdict", tag "Checked on this laptop", mode `ONLY_ON_DEVICE`, "0 bytes", local box "Nothing left this laptop for this check."
3. Running `s04` + explain adds a row with "Second opinion", mode `ONLY_IN_CLOUD`, bytes > 0, and a cloud box whose masked text contains `[PERSON_1]`, `[PHONE_1]`, `[ACCOUNT_1]` and none of the `s04` pii values.
4. With Nano unavailable (or forced off), `s03` shows mode `PREFER_ON_DEVICE`, the SDK-reported `inferenceSource`, and the masked payload.
5. The model card reflects available / downloading (with %) / downloadable / unavailable within 5 s of a change.
6. Remote Config card shows all five keys with their source; changing a value and pressing "Refresh values" updates it.
7. A check run in another tab appears without reload; "Clear log" empties it after confirmation.
8. Works at 1280px and 375px, keyboard only, with reduced motion respected.

## 7. Test cases
- **Instrument (unit):** wrap mock adapters; run `checkMessage(s03.text)` with on-device available → `calls` = one `runOnDevice` call, `mode: "ONLY_ON_DEVICE"`, `bytesSent: 0`, no `prompt` field.
- **Hybrid provenance (unit):** on-device unavailable, mock `runHybrid` returns `ranOnDevice: true` → call `inferenceSource: "on_device"`, `bytesSent: 0`, no `prompt`; with `ranOnDevice: false` → `in_cloud`, bytes > 0, `prompt` stored.
- **Privacy (unit, tripwire):** `instrument(mocks, calls, { text: s13.text, names: ["Sara"] }).runCloud(s13.text, schema)` → throws `PrivacyViolation`; the inner mock is never called.
- **Privacy (unit, storage):** after running all fixtures with `pii` (`s04`, `s05`, `s12`, `s13`, `s15`) through the samples path, `JSON.stringify(await listHood())` contains none of their pii strings.
- **Cap (unit):** 60 `recordCheck` calls → 50 entries remain, newest first.
- **Manual:** screenshots `under-the-hood-empty.png`, `under-the-hood-samples.png`, `under-the-hood-row-expanded-cloud.png`, `under-the-hood-downloading.png`, `under-the-hood-mobile.png`.

## 8. Status

**Built (2026-11-29, web-builder). Not committed by the builder.**

Done (`apps/web/src/pages/UnderTheHoodPage.tsx`):
- Status cards: Gemini Nano (ready / downloading % with progress bar / download button / unavailable with "Prompt API: found / not found. Chrome N."), App Check mode (`appCheckMode`: reCAPTCHA Enterprise / debug / off, with the cloud model names), Remote Config (all five keys, honestly labelled "built-in defaults", since RC isn't connected yet; `prompt_version` shows core's `PROMPT_VERSION`), This session (counts + split bar).
- "How the hybrid routing works": stage 0 rules; stage 1 `ONLY_ON_DEVICE` (raw) or masked `PREFER_ON_DEVICE` with `response.inferenceSource`; stage 2 masked `ONLY_IN_CLOUD`; plus the two cloud guards.
- Try a sample (n01, s03, s04 + explain) running the real pipeline; "Open it in Check a message".
- Recent checks table (time, masked preview, furthest step with mini stamp, where it ran, SDK mode as code, time taken, bytes sent) with expandable rows: pipeline strip with skip reasons, signal chips, per-call lines (adapter · mode · inferenceSource · ms · bytes · model, failures), escalation reason, the masked payload box plus "Show the full prompt" (cloud-bound prompts only), meta line. Clear log with inline confirmation, offline banner, storage-unavailable note, "New" badge, polite announcements. Mobile rows become blocks.
- Data: instead of `lib/hood.ts` + IndexedDB (owned by the history builder), the page reads `lib/checkLog.ts` (sessionStorage, newest 50, never raw text), extended with preview, signals, reason, language, escalation, availability, threshold, prompt version and parent links. Live across tabs of the same browser via BroadcastChannel `scamshield-hood`. `lib/trackedAdapters.ts` is the spec's `instrument()`: it records adapter / mode / inferenceSource / bytes / model, keeps prompts only for calls that went to the cloud, and acts as the **privacy tripwire** (refuses any runHybrid/runCloud prompt with a value from `maskText(text, names).map`, before the real call).
- Verified: unit tests (`trackedAdapters.test.ts`: on-device call records no prompt and 0 bytes; hybrid provenance on_device vs in_cloud; tripwire refuses unmasked prompts and never calls the real adapter). In a normal Chrome tab with Nano: s03 → `ONLY_ON_DEVICE`, on_device, 14.9–18.3 s, 0 bytes; s04 → on-device verdict, then `ONLY_IN_CLOUD` second opinion (gemini-3.5-flash), 2.0 KB masked with `Person 1` / `Phone 1` / `Account 1`. In a DevTools tab (no Nano): s03 → `PREFER_ON_DEVICE` / in_cloud. Screenshots `under-the-hood-1440.png`, `under-the-hood-mobile-390.png`.

Remaining: extension entries via the bridge; "Refresh values" once Remote Config is wired; screenshot-check entries (`runOnDeviceImage`).
Known: a check run from a CDP-created tab didn't appear live in a DevTools-MCP tab (different browser contexts); tabs in the same context update live.
- QA round 2 (2026-11-29): "Sent" shows the masked message size first (same number as /check) with the whole prompt size under it; "This session" adds the count of masked requests to Gemini (and second opinions); status cards no longer stretch; without Nano the scam sample offers "Send the masked copy for a cloud verdict"; the family sample says it sends a masked, invented message.
