# Feature: For judges tour (/judges)

PLAN 6g, demo readiness. A calm, 2-minute guided tour that makes the hybrid inference obvious. It has no design file of its own and uses the inner-page system: PageHeader, white cards, numbered circles, source tags.

## 1. Content
1. **Check a scam on this laptop.** "Check the example message" starts the invented s03 "account blocked" message and opens /check. It uses the same mechanism as the landing try box. The card says what to look for: the green "Checked on this laptop" tag, 0 bytes sent and `ONLY_ON_DEVICE`. It also describes the path without Nano: quick look, then ask first, then a masked check tagged "Cloud, masked".
2. **See exactly what was sent.** Links /check/explain (side-by-side view; one masked cloud request).
3. **Watch every step.** Links /under-the-hood (`ONLY_ON_DEVICE` / `PREFER_ON_DEVICE` / `ONLY_IN_CLOUD`, `inferenceSource`, Remote Config, App Check).
4. **Try the Chrome extension.** Shows `EXTENSION_ZIP_URL`, or GitHub if that isn't set, plus 4 install steps and links to /try/chat.html and /try/email.html.
5. **Other things to try.** Screenshot check (with its example result), Spot the scam, Scams this week, the Family circle example, and the Larger text switch.

Aside:
- "Gemini Nano on this browser": `ModelStatusChip` (with its Get Gemini Nano button) plus one status-specific line.
- "What's real and what's an example".

Linked from:
- the landing hero, as "For judges: a 2-minute tour" under the CTAs
- the footer, the More menu and the phone menu (`MORE_NAV`)

## 2. Privacy
The page itself sends nothing. Step 1 runs the normal check, so ask-before-cloud and masking apply as usual.

## 8. Status
**Done 2026-11-29 (web-builder).**
- Files: `apps/web/src/pages/JudgesPage.tsx` and `judges.css`. Also changed: the route in `router.tsx`, the title in `layout/AppShell.tsx`, `MORE_NAV` in `lib/links.ts`, and the landing link (`LandingPage.tsx`, `landing.css`).
- The footer grid now keeps the text column at least 20rem wide, with links wrapping on the right.
- Screenshots: `docs/screenshots/judges-1440.png` and `judges-390.png`.
- Tests: an axe case in `e2e/a11y.spec.ts` (at 1280 and 390), and a demo-path test that goes landing link → /judges → "Check the example message" → quick look with numbered flags and 0 cloud calls.
- QA round 3 (2026-11-29): the tour example is now s04 "Family emergency" (a name, a phone and an account to mask), so step 2 shows yellow and blue. Step 1 is titled "Check a scam". The status line uses the chip's words ("Gemini Nano is not on this laptop…"). At 390 a one-line Nano status sits under the header. The h1 uses a non-breaking hyphen ("2‑minute"). The family example "shows made-up alerts".
- QA round 4 (2026-11-29):
  - Step 2 depends on Nano status. Without Nano it says to press "Open the second opinion" (or "Check with Gemini in the cloud", then "Explain in detail").
  - Step 3 has no stray spaces inside the parentheses.
  - "Quick check" wording.
  - e2e/prod-csp.spec.ts loads /judges and runs the example check under the production CSP.
