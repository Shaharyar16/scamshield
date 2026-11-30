# Security and privacy

ScamShield reads people's private chats so that it can warn them about scams. This page explains what we protect, how we protect it, and what we know is still weak. Last review: 2026-11-29 (Phase 5 security pass).

## What we protect, in plain words

1. **Your messages.** The message you check, and every WhatsApp or Gmail message the extension reads, stays on your laptop. Gemini Nano checks it there.
2. **Your personal details when the cloud is used.** Sometimes a message needs a second opinion from Gemini in the cloud. Before anything leaves the laptop, names, phone numbers, CNICs, account and card numbers, IBANs and emails are swapped for placeholders like `[PHONE_1]`. The real values never leave. They are put back into the answer on your laptop only.
3. **Your history.** Past checks are kept in your browser (IndexedDB). They are never uploaded. Even this local copy is masked. You can delete one check, or all of them.
4. **What other people can see.** Others only ever see what you chose to share:
   - a masked scam report on "Scams this week"
   - a masked family alert, which only your family circle can read
5. **The project's cloud quota.** App Check makes sure Gemini calls come from our own web app or extension, not from someone's script.

## Who we defend against

| Who | What they might try | What stops them |
|---|---|---|
| A scammer whose message is being checked | Hiding HTML or script in the message so it runs inside the warning card | The web app renders text through React, which escapes it. The extension escapes every string before building card HTML (`esc()` in `apps/extension/src/content/card.ts` and `linkCard.ts`). Message links are never made clickable. |
| A scammer, through the model | Prompt injection: the message tells Gemini to call it "safe", or to tell the reader to contact a number | The model only returns JSON that must match a fixed schema. Red flags are kept only if their quote really appears in the message (`router.ts`). Phone numbers, emails and links that the model mentions but that aren't in the original message are removed from its advice (`sanitize.ts` `stripUnverifiedContacts`). The model can't make network calls or read other data. **Limit:** an injected message *can* still get a wrong "safe" verdict; nothing leaks. |
| Anyone on the internet | Reading other people's data in Firestore | Security rules deny everything by default. Reports can be read publicly but can never be edited or deleted. Families and alerts can only be read by their members. Join codes can only be fetched by their exact code, never listed. |
| Anyone on the internet | Writing personal data or junk into public reports | Rules allow exactly six fields with fixed values. Text must "look masked": no run of 7 or more digits, even with spaces, dots or dashes between them, and no email address. Length is capped at 500 characters. `uid` must be the caller's own uid. The server sets the time. |
| A stranger with a family join code | Joining a family, or reading its alerts | A code joins only its own family. It expires within 24 hours, and it only works while the person who made it is still a member. The joining laptop can add only itself. The guardian sees every linked laptop and can remove one. |
| A family member | Taking over the family, or faking another laptop's alert | Only the owner can rename the family or remove laptops. `ownerUid` and `createdAt` can never change. An alert must carry the sender's own uid and their own laptop name. Alerts can't be edited or deleted. |
| A web page (WhatsApp, Gmail or any site) | Messaging the extension to run checks or read its stats | There is no `externally_connectable`, so web pages can't message the extension. The service worker and offscreen document accept messages only from the extension itself (`sender.id`). Each message type is allowed only from the right kind of sender. |
| Someone with the repo | Finding keys or tokens | No secrets are committed (see "Secret sweep" below). Firebase web config lives only in gitignored `.env.local` files. `scripts/check-no-secrets.mjs` blocks a hosting deploy if the App Check debug token is in the build. The extension's `package` script refuses to zip a build that contains the dev token. |

## How each layer works

- **Privacy gate (core).** Before stage 1, `packages/core/src/router.ts` checks whether the on-device model is available. If it isn't, the text is masked first, because `PREFER_ON_DEVICE` falls back to the cloud silently. `ONLY_IN_CLOUD` calls always get masked text.
  - Unit tests fail if a cloud adapter ever receives a PII string from the fixtures.
  - The Playwright demo test (`e2e/demo-path.spec.ts`) checks every real request body sent to the cloud for those strings too.
- **App Check.**
  - Hosted web app: reCAPTCHA Enterprise.
  - Local dev and the extension: a registered debug token.
  - The release zip has its own debug token, which can be revoked on its own.
  - AI Logic enforcement is **on**.
- **Firestore rules.** See `firestore.rules`. There are 99 rules test cases in `scripts/rules-tests/README.md`; all of them passed on the emulator.
- **Web hosting headers** (`firebase.json`, added in this pass): a Content Security Policy plus `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and `Cross-Origin-Opener-Policy`. See below.
- **Extension.**
  - Permissions: only `storage`, `offscreen` and `notifications` (`notifications` is for a background scam alert with fixed text and no message content, with an off switch).
  - Host access: only `https://web.whatsapp.com/*` and `https://mail.google.com/*`.
  - It uses the MV3 default extension CSP (no remote code, no `eval`). Fonts are self-hosted.
  - Inference runs in an offscreen document, never in the page.
  - When you press "It's not a scam", the offscreen document forgets the text.

## Content Security Policy (hosted web app)

```
default-src 'self';
script-src 'self' 'sha256-0dM+r4x4Uo+w+D5wRi8DvDQK/4GJCi5uZLf+fFiAP1c=' https://apis.google.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/;
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https://www.gstatic.com/recaptcha/;
font-src 'self';
connect-src 'self' https://firestore.googleapis.com https://firebasevertexai.googleapis.com https://firebaseappcheck.googleapis.com https://content-firebaseappcheck.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseinstallations.googleapis.com https://firebaseremoteconfig.googleapis.com https://firebaseremoteconfigrealtime.googleapis.com https://www.google.com/recaptcha/;
frame-src https://scamshield-drgth.firebaseapp.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/;
worker-src 'self' blob:;
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

Why each part is there:
- The reCAPTCHA hosts come from Google's reCAPTCHA FAQ ("I'm using Content-Security-Policy").
- `apis.google.com` and the `firebaseapp.com` frame are for the Google sign-in popup on /family.
- The `connect-src` list is every Firebase endpoint the bundle calls.
- The sha256 hash allows the one inline script in `apps/web/index.html`, which sets large text before the first paint.
- `style-src 'unsafe-inline'` is needed for React `style` attributes. Scripts don't get `unsafe-inline`.

**How it was checked (2026-11-29).**
- Built the production web bundle and served it with these exact headers on `localhost:5055`. The Firebase Hosting emulator in CLI 15.37 did not apply `headers`, so a tiny Node server was used that does the same rewrite and sends the headers.
- Clicked through it in Chrome with no CSP violations in the console:
  - landing
  - /check: quick look, plus a dropped screenshot, which shows as a `blob:` preview
  - /community: reCAPTCHA Enterprise loaded, App Check exchange 200, anonymous sign-in, live Firestore listen
  - /family: "Sign in with Google" opened the auth popup and loaded the `firebaseapp.com` auth iframe and `apis.google.com`
  - /practice and /under-the-hood
  - `?text=large`: the hashed inline script ran
- Fetch probes: `firebasevertexai.googleapis.com` and `securetoken.googleapis.com` passed the CSP (they reached the network). `generativelanguage.googleapis.com` and `example.com` were blocked, as intended.
- No real Gemini call was made.

**Watch out:** if anyone edits the inline `<script>` in `apps/web/index.html`, its hash changes. The browser will then block it: the page still works, but large text applies a moment later, after React loads. After any edit to that script, recompute the hash (`sha256` of the exact script text, base64) and update `firebase.json`.

## Decision: the anonymous uid on public reports (QA1-P2-23)

**Accepted for the hackathon, with reasons.** Each public report carries `uid`: the Firebase anonymous id of the browser install that shared it.
- It is a random string. It is not your name, email or phone, and nobody else can turn it into those.
- Its value: the rules can prove a report came from a real signed-in app (`uid == request.auth.uid`). And if someone floods the board with junk, an admin can remove all of that install's reports in one go.
- What it does reveal: someone can tell that two public reports came from the same install.
  - There is one more case. A guardian who signs in with Google on /family keeps the same uid (we link the accounts). That uid is also visible inside their own family's documents, and in join codes they created. Only family members and people holding a live code can see those.
  - Both kinds of document contain only masked text, so we judged the risk small. "Nobody can see who reported it" stays true in the sense that matters: nobody can see *who you are*.
- **After the hackathon:** move the uid into a private, write-only `reportOwners/{reportId}` document (or a Cloud Function that writes the report), so the public doc has no reporter field at all.

## Known limits (honest list)

1. **Masking can miss things.** Names are found with patterns and word lists; an uncommon name can slip through. In one dev check the name "Zorawar" stayed in a local history preview.
   - Rules only catch digits and emails. A number split with `/`, `_` or commas (`0321/000/0917`) passes. We allow those separators because dates and amounts ("30/11/2026", "Rs 25,000") use them.
   - The safety net is the masked preview: the user sees exactly what will be sent or shared before sending it.
2. **Firestore and Auth App Check are not enforced yet.** Only AI Logic is enforced, so someone with a script could still write junk reports (they would still have to look masked). **Needs human:** turn on enforcement for Cloud Firestore in Firebase console > App Check, after checking that the metrics show the app's requests as verified.
3. **No rate limits in rules.** A client can create many reports or alerts. App Check enforcement (above) is the planned fix; a per-uid counter document or a Cloud Function would be next.
4. **Join codes can be guessed in theory.** There are 31^6 ≈ 887 million codes; each lasts at most 24 hours, and any signed-in user can try `get`. Guessing one would take many millions of reads and would hit the free quota first.
   - A joiner sees the family name before agreeing, and the guardian sees every laptop that joins.
   - Expired codes are not deleted automatically. **Needs human:** add a Firestore TTL policy on `joinCodes.expiresAt`.
5. **The release extension zip contains a debug token.** Anyone who unpacks it can get App Check tokens, and that token is meant to be revoked after judging (PROGRESS "Needs human"). The plain `vite build` output (`apps/extension/dist`) carries the dev token. It is gitignored and must not be shared; only share zips made by `pnpm --filter @scamshield/extension package`.
6. **The extension lets WhatsApp and Gmail pages load its font files and content-script chunks** (`web_accessible_resources` with `use_dynamic_url: false`), so those two sites could detect that ScamShield is installed. No secrets are in those files (checked). A future fix is `use_dynamic_url: true`.
7. **The Firebase web API key is public by design.** It sits in the hosted bundle, as every Firebase web app's does. Access is controlled by rules and App Check, not by the key. **Recommended (human):** in Google Cloud console > Credentials, limit the key to the Firebase APIs this app uses.
8. **Members can read all of their family's alerts,** including alerts from other laptops in the circle. Any member can make a join code. This is by design for a family.

## Secret and PII sweep (2026-11-29)

These were scanned:
- 420 git-tracked files, plus the full git history.
- `apps/web/dist` (production build).
- `apps/extension/dist`, both the production build and the release build.

Values from the gitignored `.env.local` files were compared without printing them.

- **Clean:**
  - no App Check debug token in any tracked file or in git history
  - no `.env.local` ever committed
  - no private keys, no service-account JSON, no other Google API keys
  - no source maps in the web build
  - none of the dev-only preview or demo code in the web build
- **Expected:**
  - The public Firebase web config is in the web and extension bundles (API key, app id, sender id).
  - The project id, app id and sender id also appear in docs.
  - The reCAPTCHA Enterprise *site* key is in the web bundle and in `docs/PROGRESS.md:35`. Site keys are public.
  - The release extension build contains only the release debug token.
- **Test data to tidy** (core-owned, not secrets):
  - Real-looking numbers without a `0000` block: `packages/core/test/practice.test.ts:25` (a real-looking mobile number), `:33` (a real-looking +92 number), and `docs/features/practice.md:124`. These are deliberate "validator must reject" inputs, but they break the "0000 in every number" rule.
  - Real-looking email at a real provider: a real-provider email address in `packages/core/test/redact.test.ts:27,30,31,78` and `scripts/rules-tests/README.md:25`.
  - Every other email in the repo is a placeholder (`.example`, `x.pk`, `0000`) or a public organisation address used as an example.

## Privacy re-audit after QA rounds 3 to 5 (2026-11-29)

An independent review of every change since v1.0.0 (`git diff 3c6c5fe..HEAD`), with failing tests written first for each real gap (`apps/web/src/lib/privacyAudit.test.ts`, `apps/extension/test/privacyAudit.test.ts`).

**Held:** no unmasked text reaches a cloud call on any branch (timeout, error, late on-device answer, calibration). The extension never calls the cloud without the user's tap, and the masked preview it shows is exactly what is sent. Every card string is escaped. `connect-src data: blob:` cannot reach the network. The release zip contains only the revocable release App Check token; no secrets are tracked or in history.

**Fixed:**
- **(High) Links in scam messages.** A scam verdict now disables every link. Before, links rated low by the host-only link check (Google Forms, Google Sites, redirect links, plain look-alike domains) stayed clickable.
- **(Medium) Words the user chose to hide.** A word hidden with "Hide it" was kept out of the cloud prompt but still reached the local check log, local history and the family alert written to Firestore. Hidden words now go to every masker, and the report sheet starts with them hidden.
- **(Low)** "It's not a scam" now also drops a late on-device answer; an unset "ask before cloud" setting means ask everywhere; the local log's safety net re-masks known names; screenshot findings are masked before they are saved to local history.

## How to report a security problem

Please don't open a public issue for a security or privacy bug. Instead, use **GitHub's private vulnerability reporting**: on the repository page, go to **Security > Report a vulnerability**. Tell us:
- what you found
- how to reproduce it
- what data it could expose

Use invented data only: no real phone numbers, CNICs or chats. We aim to reply within a few days.
