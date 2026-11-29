# Feature: Spot the scam practice (`/practice`)

Tier 3. Owner: `web-builder` (page) + `core-engineer` (`packages/core/src/practice.ts`). No design file of its own: compose from `docs/design/02-scan.html` (message box + verdict slip) and `base.css`.

## 1. User story

As an older relative (or someone helping one), I want to practise telling scam messages from normal ones in a calm, no-pressure game, so that I recognise the tricks when a real one arrives. Everything happens on my laptop and works without internet once the page has loaded.

## 2. Flow and UI states

Round = 10 messages, about 6 scam and 4 safe, shuffled. Scam categories rotate so a round covers at least 5 different categories. No timers, no lives, no countdowns.

| State | What the user sees (exact copy; use typographic apostrophes in the UI) |
|---|---|
| Intro | H1 "Spot the scam". Sub: "Read each message and decide if it's a scam. Nothing you do here leaves this laptop." Body: "We'll show you 10 messages. Some are scams, some are normal. There's no timer, so take your time." Primary button "Start practising". Model line below (see next rows). If a best score exists: "Your best so far: 8 out of 10." |
| Model line: available | Green `.tag.local` "Gemini Nano ready" + "New practice messages are written on this laptop." |
| Model line: downloading | "Gemini Nano is still downloading. Until it's ready, we'll use our practice set. It works the same way." |
| Model line: unavailable | "Gemini Nano isn't available on this laptop, so we'll use our practice set. It works the same way." |
| Generating | Skeleton message bubble + "Writing a practice message on this laptop…" (`aria-live="polite"`). Max 12 s, then silently use a bank item. |
| Question | Progress "Message 3 of 10" + thin progress bar; score "Score: 2". Message card with sender line, e.g. "WhatsApp from +92 311 0000482". Question "Is this a scam?". Two large buttons: "It's a scam" (primary) and "It looks safe" (ghost). Links in the message are plain text, never clickable. |
| Feedback: correct, scam | Slip with red top border, stamp "Scam". Heading "You got it right." Kind line, e.g. "Fake prize message". List "The warning signs" with numbered reasons; the same quotes are underlined and numbered in the message. Box "What to do" with the tip. Button "Next message". |
| Feedback: wrong, scam | Same slip, heading "Not quite. This one was a scam." |
| Feedback: correct, safe | Slip with green top border, stamp "Looks safe" (`.stamp.green`). Heading "You got it right." List "Why it's fine" (1–2 sentences). Box "Good habit" with the tip. |
| Feedback: wrong, safe | Same, heading "Not quite. This one was normal." Extra line: "Being careful is never wrong. If you're unsure about a real message, check it on ScamShield." |
| Provenance (every feedback) | Green `.tag.local` "Made on this laptop" (generated) or neutral tag "From the practice set" (bank). |
| Last feedback | Button reads "See my score" instead of "Next message". |
| Summary | Big serif "8 out of 10". Sentence: "You spotted 8 of 10 messages correctly." If ≥ 9: "Well done. You're hard to fool." If 6–8: "Good work. Look again at the ones you missed." If ≤ 5: "Scammers are clever. Practising again really helps." List "Messages to look at again" (one row per miss: kind label + first 60 chars; click re-opens its feedback read-only). Buttons "Practise again" (primary), "Check a real message" (ghost, to `/check`). |
| Error (should be unreachable: bank always works) | "Something went wrong loading the practice. Reload the page to try again." Button "Reload". |

Prefetch: while feedback for message N is shown, generate message N+1 in the background so "Next message" is usually instant. Leaving mid-round discards the round (no "resume" prompt).

## 3. UI spec

- Tokens and pieces only from `base.css`: `.msg` box (use `min-height`, not fixed height), `.from` sender line, `.slip` with `border-top:6px solid var(--red)` or `var(--green)`, `.stamp` / `.stamp.green`, `mark.flag` + `<sup>` numbers, `.flags` list, `.do` box, `.btn` / `.btn.ghost`, `.tag.local`. Neutral tag: `background:var(--sunk); color:var(--ink-2)`.
- Answer buttons: height 56px, font 17px, min width 200px. Same neutral colours for both so the colour gives no hint.
- 1280px: grid `1fr 460px`, gap 48px, page padding `40px 48px 0 96px` like `/check`. Left: H1, progress, message card. Right: question panel, which becomes the feedback slip in place.
- 375px: one column, 16px side padding. Order: progress, message, buttons (full width, stacked), feedback slip below the message. After answering, scroll the slip into view (`behavior: "auto"` when reduced motion).
- Message text 18px / 1.75 like `/check`; with large text mode it scales (see `large-text.md`).
- Stamp entry: 160 ms "press" (scale 1.12 to 1, opacity 0 to 1). Under `prefers-reduced-motion: reduce`: no animation.
- A11y: answer buttons are `<button>`. After answering, focus moves to the feedback heading (`tabindex="-1"`) and a polite live region says e.g. "You got it right. This was a scam. 3 warning signs." Each `mark.flag` has visually hidden text "warning sign 1". Progress bar has `role="progressbar"` with `aria-valuenow`. Color is never the only signal: stamps carry text, headings say right or wrong.
- Nav: add "Practice" to the web top bar (or footer if the web shell spec says nav is full). Page title "Spot the scam – ScamShield".

## 4. Data and API contracts

New file `packages/core/src/practice.ts` (pure TS, exported from `index.ts`). Replace the existing text-only `practicePrompt` in `prompts.ts` with the JSON version below (keep the name).

```ts
export type PracticeKind = "scam" | "safe";
export interface PracticeItem {
  id: string;                 // "bank-07" | "gen-<timestamp>"
  kind: PracticeKind;
  category: ScamCategory;     // "none" when kind === "safe"
  sender: string;             // "+92 311 0000482", "Ammi", "Office group"
  text: string;               // 20..320 chars
  redFlags: RedFlag[];        // 1..4 for scam (quotes appear verbatim in text); [] for safe
  whySafe: string[];          // [] for scam; 1..2 sentences for safe
  tip: string;                // one plain next step, <= 25 words
  origin: "on-device" | "bank";
}
export const practiceSchema;  // JSON schema below
export function practicePrompt(kind: PracticeKind, category: ScamCategory, scenarioHint: string): string;
export function validatePracticeItem(raw: unknown, kind: PracticeKind, category: ScamCategory): PracticeItem | null;
export function planRound(rng?: () => number): { kind: PracticeKind; category: ScamCategory }[]; // 10 slots
export function pickBankItem(slot, usedIds: Set<string>, rng?): PracticeItem;
export const PRACTICE_BANK: PracticeItem[];   // >= 24 items
export async function generatePracticeItem(slot, models: Pick<ModelAdapters, "isOnDeviceAvailable" | "runOnDevice">, usedIds, rng?): Promise<PracticeItem>;
```

`practiceSchema` (small on purpose; kind and category are chosen by the client, not the model):
```json
{ "type":"object", "properties": {
  "sender": {"type":"string"}, "text": {"type":"string"},
  "redFlags": {"type":"array","items":{"type":"object","properties":{"quote":{"type":"string"},"reason":{"type":"string"}},"required":["quote","reason"]}},
  "whySafe": {"type":"array","items":{"type":"string"}}, "tip": {"type":"string"} },
  "required": ["sender","text","redFlags","whySafe","tip"] }
```

`practicePrompt` text (for kind `scam`; the `safe` variant asks for an ordinary message, empty `redFlags`, and 1–2 `whySafe` sentences):
```
Write one realistic practice message for a scam-awareness game. Players are ordinary people in Pakistan, often older relatives.
Type: a SCAM message of type "{category}" ({categoryDescription}). Scenario idea: {scenarioHint}.
Rules:
- text: a WhatsApp or SMS message, max 45 words, English or English mixed with Roman Urdu.
- Use invented names only. Every phone or account number must contain "0000" (like 0311 0000482). Links must be made-up addresses.
- sender: who it appears to come from (an invented number, name or group).
- redFlags: 2 to 4 warning signs. "quote" MUST be copied exactly from text (a short phrase). "reason" is one plain sentence a parent understands.
- whySafe: empty list.
- tip: one plain next step, max 20 words. Never invent helpline numbers, websites or statistics.
Return only JSON.
```
`scenarioHint` is picked at random from a local list per category (e.g. fake_prize: "a lucky draw on a mobile network", "a government payout"), to get variety without relying on sampling options.

Generation path: `generatePracticeItem` calls `models.runOnDevice(prompt, practiceSchema)` only (web: `adapters.runOnDevice` from `apps/web/src/lib/firebase.ts`, `InferenceMode.ONLY_ON_DEVICE`). It must never call `runHybrid` or `runCloud`. If `isOnDeviceAvailable()` is false, the call throws, times out (12 s) or `validatePracticeItem` returns null twice in a row, it returns `pickBankItem(...)`.

`validatePracticeItem` rejects when: text length outside 20..320; any run of 7+ digits (spaces/dashes ignored) that does not contain `0000`; text contains `http`-scheme links or an `@` email; scam with fewer than 1 flag whose quote is in text (case-insensitive, same rule as `cleanFlags` in `router.ts`); safe with any red flag or no `whySafe`; tip empty or > 25 words. It trims and keeps at most 4 flags.

Fallback bank: `PRACTICE_BANK`, 24+ invented items: 14+ scam covering all 8 scam categories (`fake_prize, account_blocked, family_emergency, courier_fee, fake_job, fake_payment, investment, phishing_link`), 10+ safe (including tricky safe ones: a relative asking a normal favour, a class group notice, a delivery update with no fee and no link). Same rules as the validator (every bank item must pass `validatePracticeItem`). No real brand names as senders; generic ("Courier service", "Wallet support"). Do not copy test fixtures verbatim.

Storage (browser only, never Firestore): `localStorage["scamshield.practice.v1"] = { bestScore: number, roundsPlayed: number, lastPlayedAt: number }`. Round state lives in React state only.

## 5. Privacy notes

- No user text is involved: messages are generated or bundled. Still, the feature must be fully local: generation only through `runOnDevice` (ONLY_ON_DEVICE), no Firestore reads or writes, no cloud fallback, no analytics events with message text.
- Scores stay in `localStorage`; nothing about wrong answers is sent anywhere.
- Generated numbers must contain `0000` so a model can't produce a real-looking phone number that someone might call.

## 6. Acceptance criteria

1. `/practice` renders the intro with the correct model line for each availability state (`available`, `downloading`, `downloadable`/`unavailable`).
2. A round has exactly 10 messages, 5–7 scams, at least 5 distinct scam categories, no repeated bank item.
3. With Nano available, messages show "Made on this laptop"; with Nano unavailable the full round still works from the bank and shows "From the practice set".
4. Every scam feedback underlines and numbers each red-flag quote in the message, with the matching numbered reason.
5. Score counts correct answers; summary shows "N out of 10" and the right encouragement line; `bestScore` updates only when beaten.
6. With DevTools set to Offline after the page has loaded, a full round completes with no errors.
7. Zero network requests are made from pressing "Start practising" to the summary (DevTools Network panel, filter: all).
8. Keyboard-only: every control reachable, focus visible, focus lands on the feedback heading after answering.
9. Works at 1280px and 375px without horizontal scroll; stamp animation absent under reduced motion.

## 7. Test cases

- Unit (`packages/core/test/practice.test.ts`):
  - Every `PRACTICE_BANK` item passes `validatePracticeItem` for its own kind/category.
  - `planRound` with 100 seeded rngs: always 10 slots, 5–7 scam, ≥ 5 distinct scam categories.
  - Validator rejects: `"call 0123456789"` (7+ digits without 0000; deliberately not a valid Pakistani mobile), a scam flag quote not in text, a safe item with flags, a 400-char text.
  - `generatePracticeItem` with a mock `runOnDevice` returning invalid JSON twice returns a bank item with `origin: "bank"`.
  - **Privacy:** pass a mock adapters object whose `runHybrid` and `runCloud` throw `"must not be called"`; generate 20 items with on-device available and unavailable; neither is called.
- Manual / DevTools MCP:
  - Fresh profile with Nano unavailable: play a full round; screenshot `practice-intro.png`, `practice-question.png`, `practice-feedback-scam.png`, `practice-feedback-safe.png`, `practice-summary.png` (1280) and `practice-question-375.png`.
  - **Privacy:** Network panel recording during a full round shows 0 requests; `localStorage` key contains only the three numeric fields.
  - Offline toggle after load: round completes.

## 8. Status

Core done 2026-11-29 (`packages/core/src/practice.ts`, tests `test/practice.test.ts`): `practicePrompt` (moved here from `prompts.ts`; the old text-only version is gone), `practiceSchema`, `validatePracticeItem`, `planRound`, `pickBankItem`, `generatePracticeItem` (opts `{ timeoutMs = 12000, now }`), `PRACTICE_BANK` (28 items: 16 scam covering all 8 categories, 12 safe, English and Roman Urdu), `SCENARIO_HINTS`, `seededRng`, and scoring helpers `isCorrect`, `feedbackHeading`, `summarizeRound` (headline, sentence, encouragement, misses), `updatePracticeStats`. Web page not started.
Notes: depends on `adapters.runOnDevice` (exists) and the shared Stamp/Slip/MessageWithFlags components from Phase 1.

**Web page done 2026-11-29 (web-builder):** `apps/web/src/pages/PracticePage.tsx`, `pages/practice/{PracticeViews.tsx, practice.css}`, `apps/web/src/lib/practice.ts` (+ `practice.test.ts`, 6 tests).
- `createRound(models, opts)`: plans 10 slots (core `planRound`); each slot is generated with `generatePracticeItem` through `runOnDevice` only (the page passes just `{ isOnDeviceAvailable, runOnDevice }`; tests pass adapters whose `runHybrid`/`runCloud` throw). Generation runs one at a time in slot order; the next message is prefetched as soon as the current one is shown. A waiting user waits at most 12 s, then gets a practice-set message for that slot (a late model answer is dropped). With Nano not `available` at Start, the round uses the practice set instantly with no model call. `recordRound` stores only `{ bestScore, roundsPlayed, lastPlayedAt }`.
- UI: intro with model line per status + best score + 3-step card; question (progress bar `role=progressbar`, score, message card with origin tag, "Is this a scam?" panel, two equal neutral 56px buttons); feedback slip (stamp with 160–180 ms land animation off under reduced motion, right/wrong heading focused, numbered warning signs matching underlined + numbered quotes, "Why it's fine", "What to do"/"Good habit", "Made on this laptop" / "From the practice set" tag, "Next message" / "See my score"); summary ("N out of 10", encouragement, misses re-open read-only, "Practise again", "Check a real message"). Polite live region announces each result.
- Verified in Chrome (bank path, the MCP tab reports Nano unavailable): full rounds, review of misses, focus, 390px layout, and **zero network requests from "Start practising" to the summary** (resource timing + wrapped fetch/XHR/WebSocket/beacon; the two font weights the round needs are preloaded on the intro). Screenshots: `practice-start.png`, `practice-question.png`, `practice-feedback.png`, `practice-summary.png`, `practice-mobile-390.png`.
- **Known issue / needs human:** on-device generation could not be verified tonight. In a normal tab (`scripts/dev/tab-eval.mjs`) `LanguageModel.availability()` says `available`, but even a raw `LanguageModel.create()` and the tiny SDK warm-up prompt time out after 90 s (console: "Unable to create a text session because the service is not running"), so the practice prompt never returned in 170 s and the round correctly fell back to the practice set. Re-test after restarting the dev Chrome; expect ~10–20 s per message on this CPU laptop, which the prefetch hides.
- Remaining: nav entry ("Practice" is in the footer only); offline toggle test was replaced by the zero-request check (DevTools offline emulation reloads the tab). Web Prompt API may be gated on judges' Chrome (see HANDOFF risks), so the bank path must be fully polished, not a stub. Verify that `ONLY_ON_DEVICE` calls make no network request (e.g. App Check token fetch); if they do, criterion 7 becomes "no request carries message text" and log the finding in PROGRESS.md.
- QA round 2 (2026-11-29): **QA2W-P1-04 fixed.** The feedback slip's top row wraps, so "From the practice set" / "Made on this laptop" drops under the wide LOOKS SAFE stamp instead of overflowing the card (measured inside the slip at 1440 and 390). Screenshots: `docs/screenshots/practice-feedback-safe-1440.png`, `practice-feedback-safe-390.png`.
