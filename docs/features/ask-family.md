# Ask family before you pay (Phase 9.3)

## User story
I got a message that ScamShield says is a scam, or says to check first. Before I pay or reply, I want to ask my son or daughter in one tap, without copying the whole message (with my name, number and the scam link) into the family chat.

## UX flow
1. A **Scam** or **Check first** verdict shows a quiet secondary button: **Ask family before you pay** / **پیسے بھیجنے سے پہلے گھر والوں سے پوچھیں**. It never appears on Safe.
2. Tap:
   - **Web app:** `navigator.share({ title, text })` when available (phones, some laptops). Otherwise WhatsApp's own share link `https://wa.me/?text=…` opens in a new tab. There is no number, so the user picks the chat. The text is also copied to the clipboard, with the toast "Copied. Paste it in a chat with someone in your family."
   - **Extension card (WhatsApp Web / Gmail):** copies the text and shows the same line (we are already inside WhatsApp, so the user pastes it into a family chat).
   - **Android:** the system share sheet (`ACTION_SEND`, `text/plain`), where WhatsApp is usually the first target.
3. If a family circle is linked, the existing masked family alert still goes out for scam verdicts, exactly as before (docs/features/family-circle.md). Nothing new is sent to Firestore by this button.

## What is shared (core `buildAskFamilyMessage`, packages/core/src/askFamily.ts)
Three lines in the UI language:
```
ScamShield says a message I got is a scam: a fake courier fee message.
It says (names and numbers hidden): “Dear [Person 1], your parcel is held. Pay Rs 350 to [Phone 1] at [link] today”
Can you help me check it before I pay or reply?
```
- The snippet is `maskText(message, names, hiddenWords)`, with links replaced by `[link]` (the relative can't tap the scam link) and cut to 160 characters on a word boundary.
- Mask tokens read as `[Person 1]` / `[Phone 1]` (`[شخص 1]` / `[فون 1]` in Urdu).
- A runtime guard throws `PrivacyViolation` if any original detail would still be in the text.

## Privacy
- Never the raw message. The text goes only where the user sends it, through their own share sheet. No cloud call, no Firestore write.
- Tripwire test: every fixture and red-team message, in both languages, keeps none of its `pii` values and no `http(s)://` link.

## Acceptance criteria
- The button appears on scam and check-first verdicts only, on web `/check`, the extension card and the Android result screen, in English and Urdu.
- The shared text equals `buildAskFamilyMessage(...)`, byte-identical on Android (parity golden).
- Keyboard reachable with visible focus; works at 390 px.

## Status
- Core helper + tests: done (8 tests).
- Web: done (e013aeb). Phones use the share sheet; laptops copy and open the WhatsApp share link.
- Extension: done (2026-11-30). Quiet ghost button on scam / check-first cards (WhatsApp, Gmail, practice pages), not on the quick "still checking" card. The text is built in the offscreen document (`offscreen:ask-family`: raw text + Gemini Nano's names + words hidden in the report preview); if the offscreen document forgot the message it is built in the content script with core `detectNames`. A refusal (PrivacyViolation) shows nothing. Copied with `navigator.clipboard.writeText`, else a hidden textarea + `execCommand("copy")`; then COPIED as `role="status"`. Files: `apps/extension/src/content/askFamily.ts`, `card.ts`, both controllers; tests `apps/extension/test/askFamily.test.ts` (14). Verified on the WhatsApp mock in dev Chrome (`docs/screenshots/ext-card-askfamily-copied.png`); the OS clipboard could not be read from the agent session.
- Needs human: on real WhatsApp Web, tap "Ask family before you pay" and paste into a chat to confirm the clipboard text.
- Android: done (2026-11-30): core `AskFamily.kt` byte-identical (850-case golden + tripwire), share-sheet button on Scam / Check first in en + ur (`AskFamilyAndWaveUiTest`, `docs/screenshots/android-askfamily-{en,ur}.png`). The real share sheet is not yet tried on a device.
