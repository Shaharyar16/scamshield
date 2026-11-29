# Feature: Screenshot check (Tier 2)

Route: `/check` (image mode). Design: `docs/design/06-screenshot.html`. Related: `check-message.md`, `history.md`, `under-the-hood.md`.

## 1. User story
As someone selling a phone on OLX, when a buyer sends me a "Transfer successful" screenshot and asks me to hand the phone to their driver, I want to drop that screenshot into ScamShield and be told, in plain words, whether it looks edited and what to do, without the picture (which shows names, amounts and account digits) ever leaving my laptop.

## 2. Flow and UI states
Entry points: "Check a screenshot" button on `/check` (02-scan.html), drag-and-drop anywhere on `/check`, Ctrl+V / Cmd+V of an image while `/check` is focused, or `/check?mode=screenshot`.

**Cloud policy (decided, non-negotiable): screenshots never go to the cloud.** Images cannot be masked, so there is no `runHybrid` or `runCloud` path for images, no "Explain in detail" button, and no automatic escalation. If the on-device model can't take images, the user is offered a text-only check instead.

| State | Trigger | Copy (exact) |
|---|---|---|
| Empty | No image yet | Title "Check a payment screenshot". Sub "Someone sent you proof of payment before you hand over a phone? Drop the screenshot here. It's checked on this laptop and never uploaded." Drop zone: "Drop a screenshot here" / button "Choose a screenshot" / hint "PNG or JPEG, up to 10 MB. You can also paste it with Ctrl+V." |
| Dragging over | `dragenter` with a file | "Let go to check this screenshot" |
| Wrong type | Not `image/png` or `image/jpeg` | "That file isn't a PNG or JPEG picture. Try a screenshot from your phone." |
| Too large | > 10 MB | "That picture is too big. Try a screenshot under 10 MB." |
| Paste blocked | `navigator.clipboard.read()` rejected (only when the user clicks a "Paste" button) | "Your browser didn't let us paste. Press Ctrl+V on this page, or choose the file instead." |
| Loading, stage 1 | Decoding + downscaling | "Reading the picture on this laptop…" |
| Loading, stage 2 | On-device call running | "Looking for signs of editing…" (skeleton findings list, 3 rows). Tag "Checked on this laptop" shown greyed until done. |
| Result: suspicious or scam | `verdict !== "safe"` | Amber stamp "Check first" + small "Looks edited" (scam) or "Can't confirm" (suspicious). H2 = `advice` from the model, or fallback "Don't hand anything over until the money shows in your own account." Numbered findings (`finding` + small `why`). Advice box: "**Do this instead:** open your own wallet or bank app and check your balance. A screenshot is never proof of payment." |
| Result: safe | `verdict === "safe"` | Still amber stamp "Check first" + small "No edits found". H2 "We didn't find signs of editing, but a screenshot is never proof of payment." Same advice box. **A screenshot never gets a green "Looks safe" stamp.** |
| Where line (all results) | | Green icon + "Image checked on this laptop by Gemini Nano in {s} s. It never left your device." |
| Model downloading | `onDeviceImageStatus() === "downloading"` | "Gemini Nano is still downloading ({pct}%). Screenshots are only checked on this laptop, so we'll check this one as soon as it's ready." Buttons "Check when it's ready" (auto-runs on `available`, image kept in memory only) and "Type what it says instead". |
| Model downloadable | `"downloadable"` | "Gemini Nano needs a one-time download before screenshots can be checked on this laptop." Button "Download Gemini Nano" (needs the click for user activation) and "Type what it says instead". |
| Unavailable | `"unavailable"` (no Prompt API, hardware too small, or image input not enabled) | Title "This laptop can't check screenshots privately". Body "Screenshots can show names, amounts and account numbers, so ScamShield never sends them to the cloud. You can type what the screenshot says instead, and we'll check that." Buttons "Type it instead" (switches to text mode with the box focused) and "Choose another screenshot". Footer advice box (same "Do this instead" copy). |
| Offline | `navigator.onLine === false` | No blocking state. Small note "You're offline. Screenshot checks still work on this laptop." |
| Error | Model threw, or JSON unparseable after `parseJson` | "We couldn't read this screenshot. Try a clearer screenshot, or type what it says instead." Buttons "Try again", "Type it instead". |

Actions on a result: "Check another screenshot" (clears image + result), "Check a message instead". No report button for screenshots in Tier 2 (a report needs masked text; images can't be masked).

## 3. UI spec
Match `06-screenshot.html`: left column = image stage (`--sunk` background, radius 16px), right column = title, verdict row (amber `.stamp` + H2), `.find` numbered list with amber number badges, `.advice` amber-wash box, `.where` line.
- The user's real image replaces the mock phone. Rendered with `object-fit: contain` inside the stage; pins and rings are absolutely positioned **in percent of the rendered image box**, so they scale.
- Pin placement: if a finding has a valid `box`, draw `.ring` (2.5px amber, radius 8px) around it and the numbered `.pin` at its top-right. If not, show the pin in a vertical "pin rail" on the image's right edge, in order, each with a small area label ("Amount", "Time", "Date", "Name", "Reference", "Phone clock", "Logo", "Layout", "Other").
- 1280px: `grid-template-columns: 440px 1fr; gap: 48px; padding: 32px 48px`. Stage height `min(740px, calc(100vh - 140px))`.
- 375px: single column, 16px side padding; stage first with `max-height: 60vh`; verdict stamp scales to `.stamp` with `.big` 32px; findings below.
- A11y: drop zone is a real `<label>` for `<input type="file" accept="image/png,image/jpeg">` with visible focus ring; the image has `alt="The screenshot you chose"`; pins and rings are `aria-hidden="true"` (the numbered list carries the meaning); result region is `aria-live="polite"` and announces "Check first. Looks edited. 3 things to look at."; stamp has real text; amber is never the only signal (stamp text + numbers).
- Reduced motion: no stamp "thump" animation and no pin pulse under `prefers-reduced-motion: reduce`; results simply appear.

## 4. Data and API contracts
**Core additions** (`packages/core`, no DOM):
```ts
// types.ts
export type ScreenshotArea = "amount"|"time"|"date"|"name"|"reference"|"status_bar"|"logo"|"layout"|"other";
export interface ScreenshotFinding { finding: string; why: string; area: ScreenshotArea; box?: [number, number, number, number] } // x,y,w,h in % of image (0..100)
export interface ScreenshotResult { verdict: Verdict; confidence: number; findings: ScreenshotFinding[]; advice: string; source: "on-device"; latencyMs: number; stage: 1 }
export interface ImageInput { mimeType: "image/png" | "image/jpeg"; base64: string }
// ModelAdapters gains an OPTIONAL method (absent = images unsupported):
runOnDeviceImage?(prompt: string, image: ImageInput, schema: object): Promise<{ text: string }>;
isOnDeviceImageAvailable?(): Promise<boolean>;
// router.ts
export class ScreenshotUnavailable extends Error {}
export async function checkScreenshot(image: ImageInput, models: ModelAdapters, opts?: CheckOptions): Promise<ScreenshotResult>;
```
`checkScreenshot` uses `screenshotPrompt()` + `screenshotSchema`, calls **only** `runOnDeviceImage`, throws `ScreenshotUnavailable` if the adapter is missing or `isOnDeviceImageAvailable()` is false, keeps at most 4 findings, drops a `box` unless all 4 numbers are in 0..100 and w,h ≥ 2, maps unknown `area` to `"other"`, and clamps confidence like `normalizeVerdict`. It must never call `runHybrid`, `runCloud` or `redact`.
- Schema change: add optional `box: { type: "array", items: { type: "number" } }` to `screenshotSchema.findings.items.properties` (not in `required`). If Nano's boxes prove useless in testing, remove it and rely on the pin rail; log the decision.

**Web adapter** (`apps/web/src/lib/firebase.ts`): a separate cached `ONLY_ON_DEVICE` model whose `createOptions` are `{ expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }], expectedOutputs: [{ type: "text", languages: ["en"] }] }`, and `onDeviceImageStatus()` calling `LanguageModel.availability()` with **the same** options. Call shape: `generateContent([prompt, { inlineData: { mimeType, data: base64 } }])`. Verify the part shape and on-device image mime types against the hybrid docs before coding. Needs Chrome flag `prompt-api-multimodal-input` on the dev profile.

**Image preprocessing** (`apps/web/src/lib/image.ts`): `prepareImage(file: Blob): Promise<ImageInput & { width: number; height: number; objectUrl: string }>`: decode with `createImageBitmap`, downscale so the longest edge ≤ 1024 px, re-encode via `OffscreenCanvas.convertToBlob({ type: "image/png" })` (this also strips EXIF/GPS). `objectUrl` is revoked when the result is cleared.

**Records:** on success, write a `HistoryRecord` with `kind: "screenshot"`, `preview: "Payment screenshot"`, no image data (see `history.md`), and a `HoodEntry` with `kind: "screenshot"`, `mode: "ONLY_ON_DEVICE"`, `bytesSent: 0` (see `under-the-hood.md`).

## 5. Privacy notes
- The image bytes exist only in memory and an object URL; they are never written to IndexedDB, localStorage, Firestore, logs or analytics.
- No cloud path exists for images. `checkScreenshot` cannot reach `runHybrid`/`runCloud`; the adapter uses `ONLY_ON_DEVICE`, so the SDK throws rather than falling back.
- "Type it instead" sends the typed text through the normal text pipeline, which masks before any cloud call.
- EXIF (location, device) is dropped by re-encoding, even though nothing leaves the device.

## 6. Acceptance criteria
1. Dropping, choosing or pasting a PNG/JPEG on `/check` starts a screenshot check; other types and files > 10 MB show the exact error copy.
2. With Nano available and image input enabled, a result shows an amber stamp, 1–4 numbered findings, the advice box and the where line with a real latency.
3. A `safe` verdict still shows the amber "Check first" stamp with "No edits found"; no green stamp ever appears in image mode.
4. Pins on the image use the same numbers as the findings list; findings without a valid box appear on the pin rail.
5. With the model `downloading`, `downloadable` or `unavailable`, the matching state appears and **no network request** goes to `firebasevertexai.googleapis.com` (checked in DevTools Network).
6. "Type it instead" switches to text mode with the textarea focused.
7. Nothing about the image is stored: after a check, IndexedDB `checks` holds a record with `preview: "Payment screenshot"` and no binary field.
8. Layout matches 06-screenshot.html at 1440px, works at 1280px and 375px without horizontal scroll; keyboard-only users can choose a file and read results.

## 7. Test cases
- **Core, privacy:** `checkScreenshot` with adapters whose `runHybrid`/`runCloud`/`runOnDevice` throw `"must not be called"` and a `runOnDeviceImage` mock returning the design's three findings → resolves with 3 findings, `source: "on-device"`; the throwing mocks were never called.
- **Core, unavailable:** adapters without `runOnDeviceImage` → rejects with `ScreenshotUnavailable`; `runCloud` spy call count is 0.
- **Core, normalisation:** mock returns 6 findings, one with `area: "banner"`, one with `box: [90, 10, 30, 5]` → 4 findings kept, area becomes `"other"`, box beyond 100% dropped.
- **Core, junk:** mock returns "```json {verdict:" (broken) → rejects with a parse error; UI shows the error state.
- **Web:** `prepareImage` on a 3000×6000 JPEG returns ≤ 1024 px longest edge and `mimeType: "image/png"`.
- **Manual (DevTools MCP):** recreate the 06 design receipt as a PNG (Rs 25,000, time 14:72, phone clock 9:41, all invented); expect ≥ 2 findings including the impossible time; screenshot to `docs/screenshots/screenshot-result.png`. Force `onDeviceImageStatus` to `"unavailable"` → `docs/screenshots/screenshot-unavailable.png`, Network tab shows no AI request.
- **Fallback text:** in the unavailable state click "Type it instead", paste fixture `u04` → normal text check runs (masked if it goes to the cloud).

## 8. Status
**Web done 2026-11-29 (web-builder).**
- `apps/web/src/lib/firebase.ts`: `onDeviceImageCreate` (text + image in), `onDeviceImageStatus()` (same options), a cached `ONLY_ON_DEVICE` image model, `adapters.isOnDeviceImageAvailable` / `runOnDeviceImage` (availability checked right before the call, part shape `{ type: "inlineData", inlineData: { mimeType, data } }` per the hybrid docs and `@firebase/ai` typings, response discarded unless `inferenceSource` is on-device). Images have no hybrid or cloud path.
- `apps/web/src/lib/image.ts`: `prepareImage` (createImageBitmap → ≤1024 px → PNG via OffscreenCanvas, drops EXIF), `fileProblem`, `fitWithin`, drop/paste helpers.
- `apps/web/src/lib/screenshotCheck.ts`: `runScreenshotCheck` (never throws; `not-ready` for downloading/downloadable/unavailable), history record (`kind: "screenshot"`, preview "Payment screenshot", findings masked, no image data), Under the hood entry (`ONLY_ON_DEVICE`, 0 bytes), pin placement. Tests `screenshotCheck.test.ts` (no cloud adapter ever called, not-ready states, junk JSON → error, no image data stored, fit/size/type rules).
- `apps/web/src/pages/check/ScreenshotCheck.tsx` + `screenshot.css` (06-screenshot.html): stage with the real image (fitted with ResizeObserver so % boxes line up), rings + numbered pins for boxed findings, pin rail with area labels otherwise, amber "Check first" stamp with Looks edited / Can't confirm / No edits found (never green), findings list, "Do this instead" box, where line with real latency. All states from §2 incl. dragging, wrong type, too large, decode error, downloading/downloadable (auto-runs when ready), unavailable with "Type it instead" (back to text mode, textarea focused), offline note, error with Try again.
- `/check`: "Check a screenshot" button (editing row and result row), `/check?mode=screenshot`, drag-and-drop anywhere on /check, Ctrl+V of an image in the text box or on the screenshot view. Label hint is now "Paste text or drop a screenshot" (02-scan).
- Verified: real Gemini Nano in a normal tab (tab-eval) read the invented receipt `docs/screenshots/fixtures/fake-payment.png` on-device in ~38 s (Nano shared with the core eval) and returned a parsed result. In the DevTools tab (no Nano): unavailable state, and no request to `firebasevertexai.googleapis.com`; simulated downloadable state; wrong-type paste copy.
- Screenshots: `screenshot-empty.png`, `screenshot-unavailable.png`, `screenshot-unavailable-mobile-390.png`, `screenshot-checking.png` (real Nano tab, model busy with the core eval: still running after 300 s), fixture `fixtures/fake-payment.png`. **Remaining:** `screenshot-result.png` once Nano is free: run `node <scratch>/shot-ui.mjs` equivalent (open `/check?mode=screenshot` in a normal tab, paste the fixture, wait for the verdict). After 60 s the loading view offers "Type it instead".
- Known: a file set with CDP `DOM.setFileInputFiles` in the normal dev tab showed the decode error, while a pasted file and the MCP upload decoded fine; check a real file pick by hand once.
- Known issue (core prompt quality): on the fixture Nano answered `safe` with one odd finding ("Date ... in the future") and missed the impossible time 14:72 and the 9:41 phone clock. The UI still shows amber "Check first / No edits found" and the advice. Needs prompt tuning in `screenshotPrompt()` (core-engineer). Boxes: Nano returned none, so the pin rail is what users see.
- Dev-only: `?simulate-image=unavailable|downloadable|downloading` forces a model state (stripped from prod).

Earlier: Core done 2026-11-29 (`packages/core/src/screenshot.ts`, tests `test/screenshot.test.ts`): `checkScreenshot`, `ScreenshotUnavailable` (`reason: "on_device_unavailable"`), `normalizeScreenshot`, `normalizeBox`, `screenshotSupported`, optional `runOnDeviceImage` / `isOnDeviceImageAvailable` on `ModelAdapters`, `box` in `screenshotSchema`, new `screenshotPrompt()`. Additions to the contract: `ScreenshotResult.stamp: "check_first"` and `editSignal: "looks_edited" | "cant_confirm" | "no_edits_found"` (use with core `screenshotStamp()` and `SCREENSHOT_AREA_LABEL` for the pin rail). Boxes given in 0..1 are scaled to percent. If `isOnDeviceImageAvailable` is absent, `isOnDeviceAvailable` is used. GIF/other types throw `TypeError`. Web UI and image adapter not started.
Notes: needs core `checkScreenshot` + optional `runOnDeviceImage` adapter and the `box` schema field (core-engineer), then web UI (web-builder).
- Visual QA 2026-11-29: the result stamp now sets "Check first" on two lines as in 06-screenshot.html (`.shot-side .verdict .stamp .big{white-space:normal;width:min-content}`); /history and Under the hood now show the same amber "Check first" mini stamp for screenshot checks (`shownVerdict()` in `lib/verdictLabels.ts`), and the history "Check first" filter finds them.
- QA round 2 (2026-11-29): without Gemini Nano the page says so before upload ("This browser can't run Gemini Nano") and offers "See an example result": an invented receipt (`apps/web/public/examples/fake-payment-example.png`, copied from `docs/screenshots/fixtures/fake-payment.png`) with the design's three findings, rings/pins on the picture, the amber "Check first / Looks edited" stamp, labelled "Example" and not saved to history or the log.
- QA round 3 (2026-11-29): "Try it with our example screenshot" is always offered. With Gemini Nano it fetches `/examples/fake-payment-example.png` and runs the real on-device check; without Nano it shows the recorded, labelled example. The empty right column lists "What we look for". Pins sit beside the highlight (left of right-edge values) and never cover the evidence.
- QA round 4 (2026-11-29):
  - A failed check says "We couldn't check this screenshot on this laptop. Nothing was sent…" (not "try a clearer screenshot"), with "See the example result".
  - A Nano timeout has its own state, "Gemini Nano took too long on this laptop" with Try again / Type it instead. `runScreenshotCheck` returns `{ kind: "timeout" }`.
  - The image status is asked only when text Nano isn't "unavailable", so there's no extra Prompt API warning.
  - e2e/prod-csp.spec.ts runs the example through the real on-device path (fake Prompt API) under the production CSP read from firebase.json. Removing `data:` from connect-src makes it fail.
- QA round 5 (2026-11-29, QA5-P2-02):
  - On the bundled example, findings with no box get rings and pins on the real rows. The measured regions live in `pages/check/pins.ts` (`EXAMPLE_REGIONS`, by area), and findings on the same row share one ring.
  - On user pictures, findings with no box appear in a key UNDER the picture (`.pin-legend`), never over it.
  - Labels carry the value ("Time 14:72", "Phone clock 9:41") and are merged when repeated.
  - Unit tests are in `pins.test.ts`; e2e coverage is in `e2e/prod-csp.spec.ts`.
- QA round 6 (2026-11-29): no nested live regions. One hidden status line announces each stage once (the start, then the result). The seconds counter is `aria-hidden` and focus moves to the result heading.
