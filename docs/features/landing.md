# Feature: Landing page (web `/`)

Tier 1. Owner: `web-builder`. Design: `docs/design/01-landing.html`.

## 1. User story

As someone who heard about ScamShield from a relative or a judge opening the hosted link, I want to understand in ten seconds what it does (spots scam messages), why it is safe to use (checks happen on my laptop; anything sent is masked), and what to do next (check a message now, or get the extension), without signing up.

## 2. Flow and UI states

Flow:
1. Top bar: mark "ScamShield"; nav **How it works** (anchor `#how`), **Scams this week** (`/community`), **Privacy** (`/privacy`); end: link **Check a message** (`/check`) and small button **Get the extension** (`#install`).
   Nav items for routes that don't exist yet (Tier 2) are hidden, not dead links.
2. Hero (left): h1 "Know it’s a scam before you reply." Lede: "ScamShield reads your WhatsApp and Gmail messages on your own laptop and warns you about fake prizes, “account blocked” threats and urgent money requests. Your chats stay on your laptop; if a second opinion is needed, names and numbers are masked first." CTAs: **Check a message** (primary → `/check`), **Get the Chrome extension** (ghost → `#install`). Fine print: "Free. No account needed to start."
3. Hero (right): the stamped example sheet (static illustration, invented data from the design): sender "+92 311 0000482", "Not in your contacts", bubble = fixture s01 text, red stamp "Scam" / "Fake prize message", note h3 "BISP never asks for codes or your CNIC over WhatsApp.", p "Don’t reply and don’t share the code. Anyone with it can take over your accounts.", where line "Checked on this laptop. Nothing was sent anywhere." Small caption under sheet: "Example. Names and numbers are made up."
4. `#how` "How each message gets checked": three steps exactly as the design (1 A quick look / 2 A verdict on your laptop + `.tag.local` "On this laptop" / 3 A second opinion, only if needed + `.tag.cloud` "Cloud, masked").
5. "Try it" box (`#try`): h2 "Try it with a message you got", textarea (3 rows), button **Check this message**. Submitting stores the text in `CheckSessionContext` and navigates to `/check`, which starts the check immediately. Under it: "Or try an example:" **Fake prize** (s01), **New number, send money** (s04), **Ordinary message** (n09).
6. Privacy promise (`#privacy`): three columns (copy from `docs/design/08-privacy.html`): "Stays on your laptop — Every message ScamShield reads, screenshots you check, your history, the real names and numbers behind every placeholder." / "Sent only when needed — always masked first: a message you ask to have explained, a message the laptop wasn’t sure about, scam reports you choose to share." / "Never sent — names, phone numbers and CNICs, bank, wallet and card numbers, your contact list or whole chats." Link **Read how privacy works** (`/privacy`, hidden until it exists).
7. Install (`#install`): h2 "Get the Chrome extension". Three numbered steps: "Download the ScamShield extension (.zip) and unzip it." / "Open chrome://extensions and switch on Developer mode." / "Click Load unpacked and choose the unzipped folder." Button **Download the extension** → GitHub release asset URL from `VITE_EXTENSION_ZIP_URL` (hidden if unset; show "The download link is coming soon. See the README on GitHub." with **Open on GitHub**). Note: "Needs Chrome 139 or newer on a laptop or desktop."
8. Footer: "ScamShield is open source (Apache-2.0)." link **View the code on GitHub**; "Built with Firebase AI Logic and Gemini Nano." Link **Under the hood** (`/under-the-hood`, hidden until it exists).

States:

| State | What shows |
|---|---|
| Default | All sections above. Top bar end shows model status tag only on `/check`, not here. |
| Model ready (optional enhancement) | Under the CTAs: `.tag.local` "Gemini Nano is ready on this laptop". |
| Model downloading | Neutral line "Gemini Nano is downloading on this laptop. You can still check messages now; names and numbers are masked first." |
| Model unavailable (e.g. phone, other browser) | Neutral line "This browser can't run Gemini Nano. Checks will use the cloud with names and numbers masked." |
| Try box empty | **Check this message** disabled, hint "Paste a message first". |
| Offline | Static page still renders (hosting cache); try box works on-device if Nano ready; else navigates and `/check` shows its offline state. |
| Fonts/JS slow | Hero is plain HTML/CSS; no layout shift (fonts self-hosted with `font-display: swap` and matching fallback metrics). |
| 404 (other routes) | Shared NotFound page: h1 "We couldn't find that page", button **Go to the home page**. |

No error state needed beyond the try box (handled by `/check`).

## 3. UI spec

Match `docs/design/01-landing.html`: `.hero` (grid `1fr 560px`, gap 72px), `.hero h1` 68px/800, `.lede` 19px, `.ctas .btn` 52px, `.fine`, `.sheet`, `.who`, `.av`, `.bub`, `.sheet .stamp` (rotate −9deg, absolute), `.note` (2px red top line), `.how` grid `200px 1fr 1fr 1fr`, `.step .n` circles. Reuse `Stamp`, `SourceTag`, `Button`.
New sections (try, privacy, install, footer) use the same quiet system: `--surface` cards with 1px `--line`, h2 Bitter 28px, body Fira 16px `--ink-2`, `.step .n` numbering reused for install steps.

- 1280px: hero padding `64px 48px 0`, h1 60px; sheet 520px wide; stamp must not overlap the bubble text (place below the bubble, right aligned).
- 375px: hero one column; h1 40px; CTAs stacked full width (48px tall); sheet below CTAs, static height (no fixed 440px), stamp inline after the bubble (no absolute positioning), `.how` steps stack; nav collapses to **Menu** (disclosure button with `aria-expanded`).
- A11y: one h1; sections have headings in order; the example sheet is `role="img"`-free real text with `aria-label="Example of a scam message ScamShield caught"` on the wrapper; anchor links move focus to the section heading (`tabindex="-1"`); skip link "Skip to main content"; contrast AA (ink-3 text only ≥ 14px on paper).
- Motion: optional stamp "thump" on first view (IntersectionObserver, once); none under `prefers-reduced-motion`. No parallax, no gradients.
- Meta: `<title>ScamShield — know it’s a scam before you reply</title>`, description, Open Graph image `public/og.png` (screenshot of the hero).

## 4. Data and API contracts

- `useModelStatus()` (Phase 1 hook, uses `onDeviceStatus()` from `apps/web/src/lib/firebase.ts`) for the optional status line. Landing must not import heavy Firebase AI code eagerly: lazy-load `/check` route and the Firebase module so the landing paints fast (Lighthouse target ≥ 90 performance).
- Try box: `CheckSessionContext.start(text)` then `navigate("/check")`. `/check` sees `pendingText` and runs `checkMessage`.
- Env: `VITE_EXTENSION_ZIP_URL` (optional, public URL), `VITE_REPO_URL` (default `https://github.com/Shaharyar16/scamshield`). Document both in `.env.example`.
- No Remote Config, no Firestore on this page in Tier 1. (Tier 2 may read `community_enabled` to show/hide the "Scams this week" nav item.)

## 5. Privacy notes

- The landing page sends nothing about the user. No analytics in Tier 1.
- The example sheet uses invented data only (number with `0000` block, fixture s01).
- Copy must stay honest: never "your chats never leave your device" without the masked-cloud qualifier, never "works offline" without "once Gemini Nano is ready".
- Text in the try box is kept in memory only and handed to `/check`; not put in the URL.

## 6. Acceptance criteria

1. [ ] Visual match with `01-landing.html` at 1440 (hero, sheet, stamp, three steps), screenshot `landing-default.png`; plus `landing-mobile.png` at 375 with no horizontal scroll.
2. [ ] **Check a message** goes to `/check`; try box with s01 lands on `/check` and the check starts without a second click.
3. [ ] Every visible link/button works; no links to routes that don't exist.
4. [ ] Install section renders with and without `VITE_EXTENSION_ZIP_URL`.
5. [ ] Keyboard: skip link, nav, CTAs, anchors, try box all reachable with visible focus.
6. [ ] Lighthouse (hosted): performance ≥ 90, accessibility ≥ 95.
7. [ ] No emoji, no "→", no all-caps outside the stamp, no invented statistics.

## 7. Test cases

- Component: renders h1 text exactly; three steps with tags "On this laptop" and "Cloud, masked".
- Component: try box disabled when empty; submitting s04 calls `start()` with the exact text and navigates to `/check`.
- Component: install section shows fallback copy when `VITE_EXTENSION_ZIP_URL` is unset.
- **Privacy:** after submitting the try box with s04, `location.href`, `localStorage` and `sessionStorage` contain neither "0321 0000917" nor "Bilal".
- **Privacy (static):** grep the built `dist/index.html` + landing chunk for 11-digit numbers without a `0000` block → none.
- Manual: 1280 and 375 screenshots compared with the design; reduced-motion on → no stamp animation.

## 8. Status

**Built (2026-11-29, web-builder). Not committed by the builder.**

Done:
- Landing top bar variant (01-landing): How it works (`/#how`), Scams this week, Privacy; end: "Check a message" link + "Get the extension" button; no model chip on `/`. The mobile menu has the same items.
- Hero with the honest lede ("Your chats stay on your laptop; if a second opinion is needed, names and numbers are masked first."), CTAs **Check a message** / **Get the Chrome extension**, fine print "Free. No account needed to start.", and a model status line (ready / downloading / not downloaded / unavailable).
- Example sheet: invented s01 data, stamp lands once (reduced-motion aware), where line without a latency claim, caption "Example. Names and numbers are made up." At 1280 the stamp sits fully below the bubble; at 375 it is inline.
- `#how` three steps ("once it's downloaded it keeps working offline"). `#try` box: textarea + **Check this message** (disabled hint "Paste a message first", Ctrl+Enter) + examples Fake prize (s01), New number, send money (s04), Ordinary message (n09). Submitting loads the check session lazily, starts the check and opens `/check` (no text in the URL). `#privacy` promise (shared `PrivacyColumns`) + "Read how privacy works". `#install` with the three steps, **Download the extension** from `VITE_EXTENSION_ZIP_URL` or the fallback "The download link is coming soon. See the README on GitHub." + **Open on GitHub**, and "Needs Chrome 139 or newer on a laptop or desktop." Footer: "ScamShield is open source (Apache-2.0). Built with Firebase AI Logic and Gemini Nano." + "View the code on GitHub".
- Anchor links focus the section heading. Firebase stays out of the landing chunk (loaded lazily by the status line and the try box).
- Verified in Chrome: 1440 and 390 (no horizontal scroll); try box with the courier message landed on `/check` with the check running; `/#try` focuses the heading. Screenshots `landing-1440.png`, `landing-mobile-390.png`, `landing-tryit.png`.

Deviations: privacy test "sessionStorage contains no s04 values" no longer holds, because the orchestrator decided the current check is kept in sessionStorage (this tab only). The privacy columns add "Messages checked while Gemini Nano isn't ready on this laptop" to "Sent only when needed", plus a note that an unusual name can be missed.

Remaining: `VITE_EXTENSION_ZIP_URL` / `VITE_REPO_URL` need documenting in the root `.env.example` (outside the web scope); `public/og.png`; Lighthouse run on the hosted build; component tests.
- QA round 2 (2026-11-29): install section links the practice pages ("Installed it? Try it on a practice chat or a practice inbox"); "6‑digit" uses a non-breaking hyphen; one extension label everywhere ("Get the extension"); footer says masked text goes to the cloud "only when it's needed".
