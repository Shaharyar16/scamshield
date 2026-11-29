# Feature: Link check on hover (WhatsApp Web)

Tier 3. Owners: `core-engineer` (`packages/core/src/links.ts` + tests), `extension-builder` (content script tooltip, click guard, offscreen handler). No design file: compose from the warning card in `docs/design/04-chat.html` and `base.css`.

## 1. User story

As someone reading WhatsApp Web, when I rest my mouse on (or tab to) a link, I want an instant, plain-language read of whether the address looks dangerous, so that I don't open a fake wallet or courier page. The check happens on my laptop; the link is never opened, fetched or sent anywhere unless I ask.

## 2. Flow and UI states

1. Pointer rests on an `a[href]` inside the conversation panel for 300 ms, or the link receives keyboard focus.
2. Rules run instantly in the content script (`analyzeLink`). Card appears with the rules result.
3. If the result is `check` (unsure) and Gemini Nano is available, an on-device read runs in the offscreen document (max 3 s). The card updates in place if it changes.
4. Pointer leaves link and card for 300 ms, or Esc: card closes.
5. Clicking a `high` link that isn't already disabled (scam messages already have links disabled by the WhatsApp feature) opens the click guard instead of the page.

| State | Card copy |
|---|---|
| High | Title "This link looks dangerous". Domain line (bold): `wallet-verify-pk.top`. Up to 3 reasons. Next step: "Don't open it. If it claims to be your bank or wallet, open their app yourself." |
| Check | Title "Check this link first". Reasons. Next step: "Only open it if you were expecting it from someone you know." |
| Low | Title "No warning signs in this address". Line: "That doesn't prove it's safe. Only open links you were expecting." |
| Checking on device | Under the reasons: "Taking a closer look on this laptop…" (replaced by the model's reason or removed on timeout). |
| Link in a scam message | Title "We've turned off this link". Line: "The message it came in looks like a scam." Reasons as above. |
| Can't read link | (e.g. `javascript:` or malformed) Title "This link looks dangerous". Reason: "This isn't a normal web address." |
| Cloud opinion (optional, user asks) | Ghost button "Ask Gemini about this address". Hint: "Only the address {domain} is sent. Nothing from your chat." While waiting: "Asking Gemini…". Result replaces the next-step line; tag switches to "Cloud, masked". Failure: "Couldn't reach Gemini. The check above still stands." Hidden when "Ask me before getting a second opinion" is on, `cloud_escalation_enabled` is false, offline, or the domain has a run of 7+ digits. |
| Footer (always) | Green `.tag.local` "Checked on this laptop" + "in 4 ms" (or blue `.tag.cloud` "Cloud, masked" after a cloud answer). |
| Click guard dialog | Title "This link looks dangerous". Reasons. Buttons "Don't open it" (primary, default focus) and "Open anyway" (ghost). "Open anyway" opens with `noopener` and suppresses the guard for that domain for the rest of the tab session. |

Reason copy (`LinkReason` → text; `{x}` filled from the URL):
- `shortener`: "It's a short link, so you can't see where it really goes."
- `odd_tld`: "The address ends in “{tld}”, an ending often seen in scam links."
- `ip_host`: "The address is a string of numbers, not a website name."
- `punycode`: "It uses look-alike letters that can imitate a real website."
- `mixed_script`: "It mixes letters from different alphabets to look like a real name."
- `lookalike_brand`: "It uses the name “{brand}” with extra words. Scam sites copy real names like this."
- `digit_swap`: "It swaps letters for numbers, like “{sample}”, to look like a real name."
- `scam_words`: "The address has words like “{word}” that scam sites use to look official."
- `text_mismatch`: "The link shows one address but opens a different one: {target}."
- `at_sign`: "The real address is hidden after an “@” sign."
- `app_download`: "It downloads an app file. Only install apps from the Play Store."
- `many_subdomains`: "The address has many parts, which can hide the real website."
- `odd_port`: "The address uses an unusual port number."
- `no_https`: "The link isn't secure (it starts with http, not https)."

## 3. UI spec

- One shadow-DOM host (`<scamshield-link-card>`, `attachShadow({ mode: "open" })` like the warning card) appended to `document.body`, `position: fixed`, placed 8px below the link's `getBoundingClientRect()`, flipped above when there's no room, clamped 8px inside the viewport. Fonts: bundled fontsource files; `@font-face` is injected once into the page `<head>` (Chrome ignores it inside a shadow root, see `docs/modules/extension.md`).
- Card: width `min(320px, 100vw - 16px)`, `--surface`, 1px `--line`, radius 12px, left border 5px (`--red` high, `--amber-ink` check, `--green` low), shadow as `.guard` in 04-chat. No stamp (the stamp is reserved for message verdicts). Status as a `.tag`: `.tag.red` "Dangerous", amber tag "Check first" (`--amber-wash` / `--amber`), `.tag.local` "No warning signs".
- Title Bitter 700 17px; domain 15px Fira Sans 600 with `word-break: break-all`; reasons 14px `--ink-2`, `<ul>` max 3 items; footer 12.5px `--ink-3` with top 1px line, like `.guard .meta`.
- Click guard: same card styled as a centered `<dialog>` 400px wide over a 40% ink scrim, focus trapped, Esc = "Don't open it".
- A11y: the card's text is mirrored into a visually hidden `aria-live="polite"` region inside the host ("Link check: this link looks dangerous. 2 warning signs.") because `aria-describedby` cannot cross the shadow boundary. Hover card has no required interaction; the cloud button is also reachable in the click guard. Visible focus ring 2px `--ink`.
- Reduced motion: card appears without fade/slide (default is a 120 ms fade).
- Large text mode: card uses `em` sizes from the host font-size (see `large-text.md`), width `min(400px, 100vw - 16px)`.
- WhatsApp Web is desktop only; no 375px layout needed for the card, but it must not overflow a 600px-wide window.

## 4. Data and API contracts

Core (`packages/core/src/links.ts`, pure, exported from `index.ts`). Export `SHORTENERS` and `SUSPICIOUS_TLDS` from `heuristics.ts` and reuse them (no second list).
```ts
export type LinkRisk = "low" | "check" | "high";
export type LinkReason = "shortener"|"odd_tld"|"ip_host"|"punycode"|"mixed_script"|"lookalike_brand"|"digit_swap"
  |"scam_words"|"text_mismatch"|"at_sign"|"app_download"|"many_subdomains"|"odd_port"|"no_https"|"bad_url";
export interface LinkCheck {
  domain: string;          // host only, lowercased, no port
  risk: LinkRisk;
  reasons: { id: LinkReason; detail?: string }[];  // detail fills {tld}/{brand}/{word}/{target}/{sample}
  score: number;           // 0..1
  source: "rules" | "on-device" | "cloud";
  modelReason?: string;    // one sentence from the model, if any
  latencyMs: number;
}
export function analyzeLink(href: string, visibleText?: string): LinkCheck;
export function linkPrompt(domain: string, reasons: LinkReason[]): string;
export const linkSchema: { type:"object", properties:{ risk:{type:"string",enum:["low","check","high"]}, reason:{type:"string"} }, required:["risk","reason"] };
export function mergeModelRisk(rules: LinkCheck, model: { risk: LinkRisk; reason: string }): LinkCheck; // model may raise risk, never lower it
```
Rule weights (sum, cap 1): `bad_url`/`javascript:`/`data:` 1.0; `punycode` (`xn--`), `mixed_script`, `ip_host`, `at_sign`, `text_mismatch` 0.5; `lookalike_brand`, `digit_swap`, `app_download` (`.apk`) 0.45; `odd_tld` 0.35; `shortener` 0.3; `scam_words` (verify, secure, update, login, claim, reward, bonus, kyc in the host) 0.2; `odd_port`, `many_subdomains` (≥ 4 labels) 0.15; `no_https` 0.1. Risk: score ≥ 0.5 high, ≥ 0.25 check, else low. Brand tokens (local list): bisp, ehsaas, nadra, fbr, pta, jazzcash, easypaisa, hbl, ubl, meezan, mcb, tcs, leopards, daraz, whatsapp, google, facebook, paypal. `lookalike_brand` fires when the registrable domain contains a token but is not exactly `{token}.com`, `.pk`, `.com.pk`, `.gov.pk` or `.org.pk` (registrable domain from a small built-in 2-level suffix list: com.pk, gov.pk, org.pk, net.pk, edu.pk, co.uk). This list is only used to avoid false alarms; UI copy never claims a domain is official.

`linkPrompt` (on-device only): "You judge web addresses for scam risk for ordinary people in Pakistan. Address: {domain}. Warning signs already found: {reasons}. Answer risk low, check or high and one plain sentence (max 20 words) a parent understands. Never invent facts about companies." Only the domain is in the prompt, never the path, query or the message.

Extension messages (content script ↔ service worker ↔ offscreen):
```ts
{ type: "link-model-check", domain: string, reasons: LinkReason[] }
  -> { ok: true, risk: LinkRisk, reason: string, latencyMs: number } | { ok: false, error: "unavailable" | "timeout" | "failed" }
{ type: "link-cloud-check", domain: string }   // only on the user's button press
  -> { ok: true, risk: LinkRisk, reason: string, latencyMs: number, sent: string } | { ok: false, error: string }
```
Offscreen uses `adapters.runOnDevice(linkPrompt(...), linkSchema)` for model checks and `adapters.runCloud(...)` for the cloud button, the latter only after `redact(domain)` and a check that `domain` has no 7+ digit run and no `@`. `runHybrid` is never used here.

Content script: event delegation on the conversation panel (`#main`, `[role="application"]`, message rows by `data-id`/`role`; never obfuscated classes); `pointerover`/`focusin` on `a[href]`. In-memory LRU cache `Map<domain, LinkCheck>` (200 entries) per tab. Setting `chrome.storage.local["settings"].linkCheck: boolean` (default `true`), toggle in the popup under the site toggles: "Check links when I point at them".

## 5. Privacy notes

- The URL is never opened, prefetched, resolved (no DNS) or used to load a favicon. No network request results from hovering.
- Rules and the on-device model see only the host. Paths and query strings (which often hold phone numbers, tokens or names) are dropped before anything leaves the content script.
- Cloud is only on explicit button press, sends only the masked domain, and respects "ask before cloud" and `cloud_escalation_enabled`.
- Nothing about hovered links is stored beyond the per-tab memory cache; no history, no Firestore.

## 6. Acceptance criteria

1. Hovering a link for 300 ms (or focusing it) shows the card in under 50 ms from rules alone.
2. `analyzeLink` classifies the table in section 7 exactly as listed.
3. A `check` link with Nano available gets an on-device reason within 3 s or keeps the rules card; the model never lowers the risk.
4. Clicking a `high` link opens the click guard; "Don't open it" keeps the user in the chat; "Open anyway" opens the link in a new tab once.
5. Turning "Check links when I point at them" off removes all link listeners without reload.
6. Card stays inside the viewport at any link position and closes on Esc, pointer leave (300 ms) and scroll.
7. The cloud button is absent when ask-before-cloud is on, RC `cloud_escalation_enabled` is false, or offline.

## 7. Test cases

- Unit (`packages/core/test/links.test.ts`):
  - `bit.ly/3x0000` → check (`shortener`); `wallet-verify-pk.top/update` → high (`odd_tld`, `scam_words`); `http://192.168.0.10/login` → high (`ip_host`); `xn--jzzcash-0ya.com` → high (`punycode`); `jazzcash-bonus.site` → high (`lookalike_brand`, `odd_tld`); `g00gle.com` → check (`digit_swap`, 0.45); `https://user@evil.example` → high (`at_sign`); visible text `jazzcash.com.pk` with href `jazz-pay.xyz` → high (`text_mismatch`); `https://www.google.com/maps` → low; `https://web.whatsapp.com` → low; `javascript:alert(1)` → high (`bad_url`).
  - `mergeModelRisk(high, {risk:"low"})` stays high.
  - **Privacy:** for `https://bisp-inaam.site/claim?cnic=3520200000001&phone=03110000482&name=Bilal`, `linkPrompt(analyzeLink(url).domain, ...)` contains none of `3520200000001`, `03110000482`, `Bilal`, `claim`.
- Extension (DevTools MCP on a local test page that mimics WhatsApp's link markup, plus real WhatsApp Web when available):
  - **Privacy:** with the Network panel recording, hover 10 links including the URL above: zero requests to any of those hosts; the `link-model-check` message payload (logged in offscreen dev mode) has only `domain` and `reasons`.
  - Mock `runCloud` in a dev build: hovering never calls it; only the button does, and its prompt contains only `bisp-inaam.site`.
  - Screenshots `link-card-high.png`, `link-card-check.png`, `link-card-low.png`, `link-guard.png`.

## 8. Status

Core done 2026-11-29 (`packages/core/src/links.ts`, tests `test/links.test.ts`, all section 7 cases pass): `analyzeLink`, `linkPrompt`, `linkSchema`, `mergeModelRisk(rules, model, source = "on-device")`, `LINK_WEIGHTS`, `BRAND_TOKENS`, `registrableDomain`, `riskFromScore`, plus `linkReasonText(reason)` (section 2 copy), `LINK_CARD` (title + next step per risk) and `canAskCloudAboutDomain(domain)` (gate for the cloud button). `SHORTENERS` / `SUSPICIOUS_TLDS` are now exported from `heuristics.ts`. 3-letter brand tokens (pta, hbl, tcs, ...) only match a whole hyphen part, so `dubliner.com` is not a `ubl` lookalike. Notes: depends on the WhatsApp content script and offscreen messaging from Tier 1.

**Extension done 2026-11-29 (extension-builder), on WhatsApp Web and Gmail (opened emails only).**
- Files: `apps/extension/src/content/{linkWatcher,linkCard,siteSettings}.ts` (wired in `whatsapp.ts` / `gmail.ts`); protocol `link-model-check` / `link-cloud-check` (+ `offscreen:link-model` / `offscreen:link-cloud`) in `src/lib/messages.ts` with a host-only guard (`isDomain`: no `/ ? # @ :` or spaces); offscreen routes in `src/offscreen/handler.ts`; popup row "Check links when I point at them" (`settings.linkCheck`, default on).
- Behaviour: 300 ms hover or keyboard focus shows the rules card; Esc, scroll and pointer leave (300 ms) close it; `check` links get an on-device read (`runOnDevice`, domain + rule ids only, 3 s budget, one in flight, cached per domain, may only raise risk); the click guard is a `<dialog>` (Esc = "Don't open it", "Open anyway" opens with `noopener` and suppresses that domain for the tab); links in scam messages show "We've turned off this link" and no guard; the cloud button appears only when ask-before-cloud is off, Remote Config `cloud_escalation_enabled` is on (read from the stored snapshot), you're online, and `canAskCloudAboutDomain`. Offscreen re-checks those gates, masks the domain (core writes a bare host as `[link: host]`; the host is unwrapped for the prompt) and uses `runCloud`. Card and guard size in `em` (large text 20px host).
- Verified in dev Chrome on the WhatsApp mock (invented links `wallet-verify-pk.top/update`, `https://g00gle.com/forms`, `https://www.google.com/maps`): high / check / low cards with the exact copy; card shown about 240 ms after the 300 ms hover delay (including CDP overhead); 0 network requests to any link host while hovering and clicking; guard opens on click, Esc closes it, no tab opened. The on-device read never finished inside 3 s on this CPU-only laptop (rules card kept, as specified).
- Tests: `apps/extension/test/links.test.ts` (card copy, hover/focus/Esc, domain-only payload with a phone number in the query, model raises risk, cloud button gating, guard stay / open / suppress, scam-message links, stop() removes listeners, offscreen gates: privacy / ask_first / cloud_disabled / timeout / unavailable).
- Screenshots: `docs/screenshots/ext-link-card-{high,check,low}.png`, `ext-link-guard.png` (spec names `link-card-*.png`; the `ext-` prefix is the extension convention).
- **Needs human:** hover links on real WhatsApp Web and Gmail; confirm the cloud button result once the Gemini free-tier daily quota resets (see remote-config / PROGRESS: 429).
