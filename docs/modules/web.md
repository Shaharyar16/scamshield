# Module: web (`apps/web`)

The hosted React app: check a message, second opinion, landing, history, community, privacy, under the hood, practice, family. It implements the Firebase adapters that `packages/core` uses.

## Stack (installed)
React 19.3 · react-router 8.5 · Vite 8.4 + `@vitejs/plugin-react` 6 · TypeScript 7.0 (`tsc` typecheck) · Vitest 5 · firebase 13.4 · idb 8 (IndexedDB) · `@fontsource/bitter`, `@fontsource/fira-sans` (self-hosted). **No UI kit, no CSS framework, no state library.** Plain CSS built on `src/styles/tokens.css`.

## Scripts
`pnpm dev:web` (root) → http://localhost:5173 · `pnpm --filter @scamshield/web typecheck | test | build | preview`. `build` = `tsc -p tsconfig.json && vite build` → `apps/web/dist` (Firebase Hosting public dir).

## Files today (commit `10430ce`; uncommitted `src/components/{Button,Icons,Meter,SourceTag,Stamp,Toggle}.tsx` and `src/lib/{flagSegments,verdictLabels}.ts` were in progress)
| Path | Responsibility |
|---|---|
| `index.html` | `lang="en"`, meta description, title "ScamShield: know it's a scam before you reply", `#root` |
| `vite.config.ts` | React plugin, port 5173 |
| `tsconfig.json` | Extends base; `types: ["vite/client"]` |
| `src/main.tsx` | Placeholder `App`. Imports fonts (Bitter 700/800/900, Fira Sans 400/500/600) and `tokens.css` |
| `src/styles/tokens.css` | Tokens + base components copied from `docs/design/base.css` (minus the fixed 1440×900 body). Keep in sync |
| `src/lib/firebase.ts` | Firebase init, App Check, anonymous auth, AI models, `onDeviceStatus`, `adapters`, `CLOUD_MODEL_*`. See `firebase.md` |
| `src/dev/setupChecks.ts` | Dev-only setup verification (not imported by the app) |

## Proposed `src/` layout (planned; create as you build)
```
src/
  main.tsx                 createRoot + <RouterProvider>; fonts + styles imports
  App.tsx                  layout route: <TopBar/> <Outlet/> <Footer/>, providers
  routes.tsx               route table (lazy-load Tier 2/3 pages)
  pages/                   Landing, Check, Explain, History, Community, Privacy, UnderTheHood, Practice, Family, NotFound
  components/              Stamp, SourceTag, Button, Toggle, VerdictSlip, MessageWithFlags, Meter, EmptyState, ErrorState, Skeleton,
                           TopBar, Footer, MaskedText (placeholder chips), ModelStatusTag, ReportDialog, ScreenshotPins
  hooks/                   useModelStatus, useCheck, useSecondOpinion, useRemoteConfig, useSettings, useHistory, useCheckLog
  lib/                     firebase.ts, remoteConfig.ts, history.ts (idb), reports.ts, settings.ts, checkLog.ts, format.ts
  styles/                  tokens.css, base.css (focus, reduced motion, responsive), one CSS file per page/component
  dev/                     setupChecks.ts (dev only)
```

## Routes
| Path | Page | Design reference | Feature spec | Tier |
|---|---|---|---|---|
| `/` | Landing: hero + stamped example, 3-step pipeline, privacy promise, CTAs, live "try it" box | `01-landing.html` | `landing.md` | 1 |
| `/check` | Paste text → verdict slip; screenshot mode (Tier 2) | `02-scan.html`, `06-screenshot.html` | `check-message.md`, `screenshot-check.md` | 1/2 |
| `/check/explain` | Second opinion, side by side "stayed on your laptop" vs "sent to Gemini" | `03-explain.html` | `second-opinion.md` | 1 |
| `/history` | Local IndexedDB list, filters, search, delete all | compose (see design-system.md) | `history.md` | 2 |
| `/community` | "Scams this week" board from Firestore | `07-community.html` | `community-board.md` | 2 |
| `/privacy` | Stays / sent only when needed / never sent + settings toggles | `08-privacy.html` | `privacy-settings.md` | 2 |
| `/under-the-hood` | Live check log, availability, Remote Config values | compose | `under-the-hood.md` | 2 |
| `/practice` | "Spot the scam" with Nano-generated messages | compose | `practice.md` | 3 |
| `/family` | Family circle (Google sign-in, link code, masked alerts) | compose | `family-circle.md` | 3 |
| `*` | 404: plain page, link to `/check` and `/` | compose | n/a | 1 |
Nav (app pages, from the designs): Check a message · History · Scams this week · Privacy. The right side shows `ModelStatusTag`. Landing nav: How it works · Scams this week · Privacy, plus "Check a message" and an "Add to Chrome" button. Hosting rewrites every path to `index.html`, so the 404 is client-side.

## Shared components (Phase 1). Props are suggestions; match the design classes
| Component | Wraps | Key props |
|---|---|---|
| `Stamp` | `.stamp(.amber/.green)(.mini)` | `verdict: Verdict`, `size: "big"\|"mini"`, `small?: string`. Text: Scam / Check first / Looks safe |
| `SourceTag` | `.tag.local` / `.tag.cloud` / rules variant | `source: Source`, `latencyMs?`. "Checked on this laptop" / "Cloud, masked" / "Quick check (no AI)" |
| `Button` | `.btn(.ghost)(.sm)` | `variant`, `size`, `icon?`; real `<button>` or `<Link>` |
| `Toggle` | `.toggle(.on)` | `checked`, `onChange`, `label`. Use `<button role="switch" aria-checked>` |
| `VerdictSlip` | `.slip` (02-scan) | `result: CheckResult`, actions |
| `MessageWithFlags` | `mark.flag` + `<sup>n</sup>` | `text`, `redFlags`. Underlines each quote's first match, numbered in order |
| `Meter` | `.meter > i` | `value 0..1`, `tone`, label ("How sure we are … Very sure") |
| `MaskedText` | `.mask` / `.pii` | `masked`, `map?`. Renders `[PERSON_1]` as the chip "Person 1" |
| `EmptyState`, `ErrorState`, `Skeleton` | compose | title, body, one action |

## State approach (keep it simple)
- React state + small hooks + 2–3 contexts: `ModelStatusContext` (availability, polled or event-driven), `SettingsContext` (privacy toggles, large text; persisted to `localStorage` with try/catch), `CheckSessionContext` (the current message, `CheckOutput` incl. `names`, any `SecondOpinion`).
- `/check` → `/check/explain`: pass data via context, **not the URL**. A raw message must never go in a query string or in history state that syncs. On a hard reload of `/check/explain` with no session, show the empty state with a link back to `/check`.
- History (`idb`, DB `scamshield`, store `checks`): local only, never synced. It may hold the message text because it stays on the device (08-privacy: "Your history of verdicts" stays on your laptop).
- `useCheck()`: calls `checkMessage(text, adapters, opts)` with opts from Remote Config + settings. Then, if `shouldEscalate` is true, it runs `secondOpinion` automatically. Tracks `idle | checking | done | error` and appends to the in-memory check log (for `/under-the-hood`). Catch `PrivacyViolation` separately: "We couldn't hide personal details, so nothing was sent."

## Model status hook
`useModelStatus()` → `{ status: "available"|"downloadable"|"downloading"|"unavailable", progress?: 0..1, startDownload() }`.
- Read status with `onDeviceStatus()` from `lib/firebase.ts`. Re-check every few seconds while `downloading`.
- `startDownload()` must run from a click handler. Use `model.initializeDeviceModel(p => …)` on the ONLY_ON_DEVICE model (needs a user gesture; see firebase.md).
- Top bar tag: green "Gemini Nano ready" · neutral "Getting Gemini Nano ready… 62%" · "Gemini Nano not available on this device (checks use the cloud, masked)".

## Conventions
- Match `docs/design/*.html` exactly. Reuse the base classes; page CSS goes next to the page. Tokens only, no new hex values.
- Every verdict shows a `SourceTag` + latency and ends with one plain next step. The "0 bytes sent" stat must be honest: compute it from `result.sentToCloud`.
- Copy: plain English, sentence case, buttons say what they do, no "→", no emoji, no invented helplines or statistics.
- Layout: works at 1280px and down to 375px. Two-column grids stack under ~1000px; the top bar condenses on mobile.
- Accessibility: visible `:focus-visible`, labels on inputs, `aria-live="polite"` for the verdict, stamps carry text, honour `prefers-reduced-motion`.
- Screenshots: `docs/screenshots/<page>-<state>.png` at 1440 and 390 widths.

## Gotchas
- `lib/firebase.ts` initializes App Check and anonymous auth **on import**. Import it once (lazily on pages that need it is fine). Await `ready` before Firestore writes.
- **Never deploy a build made with the dev `.env.local`.** It embeds the App Check debug token (see firebase.md).
- There is no `vite-env.d.ts` with a typed `ImportMetaEnv` yet. Add one when touching env usage.
- `tokens.css` has no `:focus-visible`, reduced-motion or responsive rules yet. Add them in `styles/base.css` (Phase 1 shell task).
- The Prompt API may need a flag or origin trial on the web for judges (unverified). Design the "not available" state as a full product state: checks run in the cloud, masked, with the blue tag.
- DevTools-MCP-attached tabs may report `unavailable` even when Nano is downloading in that profile. Don't "fix" the app for this.
- `src/dev/` must never be imported by app code (it writes test docs to Firestore).

## Streamed early verdict (Phase 8)
- `/check` passes `onEarlyResult` to the core router. Gemini Nano's verdict, confidence and category show on the slip about 6 s in (median 6.4 s, versus about 15 s before), while the red flags and advice are still loading (`result.partial`).
- The final result replaces the early one; the early verdict matched the final verdict and category on 101 of 101 on-device checks. See docs/eval/phase8-speed.md and docs/modules/core.md ("speed").
- Raw text still goes only through `ONLY_ON_DEVICE`; no privacy change.

## UI language: English and Urdu (Phase 9.1)
- **Switch:** `layout/LanguageSwitch.tsx`, "English | اردو" in the top bar (hidden below 480px) and in the phone menu. Two buttons with `aria-pressed` in a labelled group; each name carries its own `lang`/`dir`. English is the default.
- **State:** `i18n/lang.ts` (localStorage `scamshield.lang.v1`, guarded; memory fallback). `?lang=ur|en` is applied once on load and removed from the address bar (`applyLangParam()` in `main.tsx`). Applying a language sets `<html lang dir>`. index.html is untouched on purpose: its inline script is pinned by a CSP hash in firebase.json, and `#root` is empty until main.tsx runs, so nothing paints in the wrong direction.
- **Strings:** ONE file, `src/i18n/strings.ts`: `export const STRINGS = { en: {...}, ur: {...} } as const`, flat dot keys, strings only, `{slot}` placeholders, no imports (scripts/urdu-review.mjs imports it with `--experimental-strip-types`). Built from per-area sections (`shell`, `parts`, `landing`, `labels`, `check`, `explain`, `reportPrivacy`, `judges`, `history`, `community`, `uth`, `practice`, `family`, `shot`). Compile-time check at the bottom (`URDU_COMPLETE` / `ENGLISH_COMPLETE`) fails naming any missing key; `strings.test.ts` checks keys, Urdu script, matching slots, no arrows or emoji. `UR_NOTES` holds translator notes.
- **Hooks:** `i18n/index.tsx`: `useI18n()` → `{ lang, t, tx, L, dir, setLang }`. `t(key, vars)` plain string; `tx(key, { slot: <node/> })` for links, `<code>`, `<b>` inside a sentence; `L = labelsFor(lang)` from core for stamps, categories, next steps, warning signs, latency (`L.formatLatencyIn` = "in 2.1 s" / "2.1 سیکنڈ میں"), mask chips, site and community labels, the family alert headline. Pure `translate()` (no React) lives in `i18n/translate.ts` for lib code.
- **Not translated on purpose:** model outputs (Gemini Nano / cloud reasons, titles, explanations, steps, and Gemini Nano–generated practice items) are shown as returned, with `dir="auto"`. Fixed English rule sentences that reach the UI inside results (rule flags, `reconcileFlags` labels) are swapped for core's Urdu by `localFlagReason()` (lib/verdictLabels.ts). Example messages stay English (they are sample inputs); their button labels are translated. The Under-the-hood log's internal `note` strings and Remote Config keys stay English. `/try/*` practice pages and the dev gallery stay English. The fixed practice set has Urdu copies (`packages/core/src/practice.ur.ts`, `practiceItemFor(item, lang)`).
- **Layout:** CSS uses logical properties everywhere (`margin-inline`, `padding-inline`, `inset-inline-*`, `text-align:start`, `border-inline-start`); 4-value physical shorthands were split into block + inline. `BackIcon` carries `.flip-rtl`; chips' arrow keys follow the reading direction. The stamp keeps its -7deg rotation. Numbers, links, code and mask chips are isolated (`dir="ltr"` / `unicode-bidi:isolate`); pasted messages get `dir="auto"` and `lang="en"` when they are Latin script inside the Urdu UI (`messageTextProps`).
- **Font:** `@fontsource/noto-nastaliq-urdu` 400 + 700, arabic subset only (`styles/fonts.css`), used only under `html:lang(ur)` via `--sans`/`--serif` (Latin falls through to Fira Sans / Bitter). `styles/urdu.css`: root 106.25%, body line-height 2, headings 1.7 and text blocks 1.95 (`!important` over page CSS tuned for Latin), letter-spacing 0 (it breaks joining), buttons/tags/chips grow (`min-height` instead of `height`), smaller display sizes for Nastaliq. `@fontsource/noto-naskh-arabic` was not needed: Nastaliq did not clip after the fixes above.
- **Tests:** `e2e/urdu.spec.ts` (switch on /check, masked cloud check stubbed, `dir`/`lang`, Urdu stamp from `labelsFor("ur")`, no overflow at 390/1280, axe; landing via `?lang=ur`; second opinion; every page in Urdu at 1280 and 390). `URDU_SHOTS=1 npx playwright test e2e/urdu.spec.ts` writes docs/screenshots/urdu-*.png.

## Read this to me (Phase 9.2)
- **Where:** a ghost "Read this to me" button (speaker icon) under the heading of every verdict: `<VerdictSlip>` (the /check text result; off on the early slip while Gemini Nano is still writing), the screenshot result (`ScreenshotCheck.tsx`, under the stamp) and the second-opinion answer (`ExplainPage.tsx` `Answer`, under Gemini's title). Component: `components/ReadAloud.tsx`; speech: `lib/readAloud.ts`.
- **Words:** core `spokenSummary(input, lang, { online, names })` (packages/core/src/spoken.ts): the stamp in words, the small stamp line as shown (`stampLabelKey` so "Quick check" also works in English), the category, the heading (the one next step), then "Warning signs:" and "One: …" for each sign as shown (`localFlagReason`, plus rules signs without a quote via `extraSigns`). Second opinion: title, explanation, "What to do:" + steps. Mask tokens are read as "a name" / "a number", never brackets. Built per language, so "Read in English instead" reads English fixed texts.
- **Voice:** core `pickVoice(speechSynthesis.getVoices(), lang)`: voices on this device (`localService`) first, then ur-PK / en-PK, en-IN, en-GB, en-US, then the default. Rate 0.9, one utterance per sentence (Chrome cuts long ones). Waits up to 1.5 s for `voiceschanged` on first use.
- **Privacy:** nothing is sent by ScamShield. If the only voice for the language is an online one (Chrome's "Google …" voices), the button shows "Uses your browser’s online voice. Names and numbers are hidden first." and every caller-provided line is masked on the device (`maskText` + known names) before the browser gets it.
- **States:** toggles to "Stop reading" (focus stays); one reader per page; stops on unmount (navigation, new check) and on a language switch. No Urdu voice: a calm note ("No Urdu voice is installed on this device…") with "Read in English instead" (if an English voice exists). No voice at all: same note in general words. No `speechSynthesis`: no button.
- **Tests:** `lib/readAloud.test.ts` (stubbed synth: one utterance per sentence, voice and rate, stop, take-over, errors, no Urdu voice); `e2e/read-aloud.spec.ts` (stubbed `speechSynthesis` via init script: reads the slip in order, Stop reading, ends by itself, stops on navigation, online-only note and no PII, Urdu with/without an Urdu voice, hidden when unsupported). `READ_SHOTS=1` writes docs/screenshots/read-aloud-web.png and read-aloud-no-urdu-voice.png.
- **Checked in real Chrome (Windows):** local voices are Microsoft David / Mark / Zira (en-US); Chrome's Google voices are online and there is no Urdu voice by default, so Urdu users see the note unless they add Urdu speech in Windows language settings.
