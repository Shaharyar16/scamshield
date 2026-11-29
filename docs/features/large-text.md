# Feature: Large text mode (web + extension)

Tier 3. Owners: `web-builder` (tokens, layout overrides, settings, top-bar control), `extension-builder` (popup, welcome tab, content-script cards). No design file: it is the existing design system at a bigger scale. Many of our users are older relatives; this must feel like the same product, only easier to read.

## 1. User story

As an older parent, I want one switch that makes all ScamShield words and buttons bigger (on the website, in the extension popup and in the warnings inside WhatsApp and Gmail), so that I can read every warning without my glasses or asking for help. The choice should stick and apply straight away.

## 2. Flow and UI states

| Place | Control and copy |
|---|---|
| Web `/privacy`, "Your choices" | New row at the end: bold "Large text", sub "Makes words and buttons bigger across ScamShield". Toggle (`role="switch"`). |
| Web top bar (end, before the model tag) | Ghost small button "Larger text" (`aria-pressed="false"`). When on it reads "Normal text" (`aria-pressed="true"`). Same setting as the `/privacy` toggle. On 375px it moves into the condensed menu as the same switch row. |
| Extension popup, below the site toggles | Row "Large text" with sub "Bigger words here and in warnings". Toggle. |
| Extension welcome tab, step 3 (choose sites) | Extra row "Large text", sub "You can change this later in the ScamShield popup." Toggle. |
| Popup "Open dashboard" | Opens the hosted app with `?text=large` or `?text=normal`, so the web app matches the extension once (see section 4). |

Behaviour (all places): change applies instantly, no reload, no confirmation, no toast. Off is the default. There is no "extra large" level; browser zoom remains available for more (never disable zoom).

States to design and check with large text on: every web route (`/`, `/check` empty/loading/result/error, `/check/explain`, `/history` empty and full, `/community`, `/privacy`, `/under-the-hood`, `/practice`, `/family`, 404), popup normal/offline/downloading, welcome tab steps 1–3, WhatsApp warning card (scam and suspicious), Gmail card, link card and click guard.

## 3. UI spec

Scale: 1.25 (16px body becomes 20px). Everything that is text, spacing around text, icons inside text, buttons and stamps scales; 1px lines and the 4–6px accent borders don't.

Web (`apps/web/src/styles/tokens.css` + page CSS):
- `html { font-size: 100%; }` and `html[data-text="large"] { font-size: 125%; }`. Using `%` also respects the user's own browser font-size preference.
- All font sizes, paddings, gaps, radii next to text, button heights, icon sizes and max-widths in `rem` (px / 16 from `base.css`, e.g. `.btn` height `2.75rem`, `.stamp .big` `2.75rem`, `.slip h2` `1.75rem`, `.tag` height `1.625rem`). Line-heights unitless. Borders/outlines in `px`.
- No fixed heights on text containers: `base.css` `.msg { height:236px }` becomes `min-height: 14.75rem`; top bar `height:68px` becomes `min-height: 4.25rem`.
- Layout overrides, because media queries in `px`/`em` do not follow the root font size: two-column grids (`/check`, `/check/explain`, `/practice`, `/family`, landing hero) stack below 1000px normally and below 1360px when `html[data-text="large"]`, e.g. `@media (max-width: 1360px) { html[data-text="large"] .check-grid { grid-template-columns: 1fr; } }`. The three-column privacy and pipeline rows become one column below 1100px in large mode. Top bar nav condenses below 1200px in large mode (below 900px normally).
- Tap targets: buttons and toggles at least 48px tall in large mode (`min-height: 3rem` holds automatically).
- Long words: `overflow-wrap: anywhere` on message bodies, masked payloads and domains so a long link can't force horizontal scroll at 375px.
- No-flash: an inline script in `apps/web/index.html` (before the bundle) reads `localStorage["scamshield.settings.v1"]` inside `try/catch` and sets `document.documentElement.dataset.text`.

Extension popup (`apps/extension/src/popup/`, plain TS, no React):
- Same rem approach with its own `html[data-text="large"] { font-size: 125%; }`. Width 380px normally, 460px in large mode (Chrome caps popups at 800 × 600). Body `max-height: 600px; overflow-y: auto`; the footer stays visible (`position: sticky; bottom: 0`).
- The split bar and the two big numbers stay on one row; the site rows wrap their sub-text under the label.

Content-script shadow DOM (WhatsApp warning card, Gmail card, link card, click guard):
- `rem` inside a shadow root resolves against the page's `<html>` (WhatsApp/Gmail), not ours. So the host sets the base size and everything inside uses `em`: `:host { all: initial; font-size: 16px; }` `:host([data-text="large"]) { font-size: 20px; }`. Card sizes from `04-chat.html` converted with px / 16 (e.g. `.guard h3` `1.125em`, buttons height `2em`, card width `min(35em, 100%)`).
- In large mode the warning card's stamp column grows with `em` (110px becomes 137.5px); below a 420px-wide message column the grid becomes one column (stamp above the text). Use a container query on the host (`container-type: inline-size`).
- `@font-face` is injected once into the page `<head>` (Chrome ignores it inside shadow roots).

Accessibility: this mode exists for WCAG 1.4.4 (resize text). Also verify browser zoom at 200% with large text off and on: no lost content, no horizontal scroll at 1280px. Focus rings stay 2px and visible. Reduced motion is unaffected (no animation on switching).

## 4. Data and API contracts

Web (`apps/web/src/lib/settings.ts`, `SettingsContext` per `docs/modules/web.md`):
```ts
// localStorage["scamshield.settings.v1"] (shared with check-message / privacy-settings specs)
interface Settings { askBeforeCloud: boolean; cloudWhileDownloading: boolean; shareReports: boolean; largeText: boolean }
export function readSettings(): Settings;           // try/catch, defaults on any error or bad JSON
export function writeSettings(patch: Partial<Settings>): Settings;
export function applyTextSize(large: boolean): void; // sets/removes html[data-text="large"]
export function textParamFromUrl(search: string): boolean | undefined; // "?text=large" -> true, "?text=normal" -> false, else undefined
```
On load: if `textParamFromUrl(location.search)` is defined, write it, apply it, and remove the param with `history.replaceState` (no reload). Listen to the `storage` event so other open tabs switch too.

Extension (`apps/extension/src/lib/storage.ts`):
```ts
// chrome.storage.local["settings"] = { ..., largeText: boolean, linkCheck: boolean }
export async function getSettings(): Promise<ExtSettings>;
export async function setSettings(patch: Partial<ExtSettings>): Promise<void>;
export function onSettingsChange(cb: (s: ExtSettings) => void): () => void; // wraps chrome.storage.onChanged
```
Popup and welcome tab write the setting. Content scripts read it on start and subscribe with `onSettingsChange`, then set `host.toggleAttribute("data-text", ...)`/`host.dataset.text = "large"` on every live card host (keep a `Set<HTMLElement>` of hosts). No service-worker message is needed (content scripts can use `chrome.storage` directly).

Web and extension settings are separate stores (different origins). The only bridge is the `?text=` param on "Open dashboard".

## 5. Privacy notes

- The setting is a single boolean stored locally (`localStorage` / `chrome.storage.local`). It is never sent to Firestore, Remote Config, analytics or any server, and never tied to the user's uid.
- The `?text=` param carries only `large` or `normal`, and is removed from the address bar immediately.

## 6. Acceptance criteria

1. Turning large text on makes the web `body` computed font-size 20px (from 16px) and the popup body 20px, with no reload.
2. The setting survives reload and browser restart in both web and extension; the web page shows no flash of normal-size text on load.
3. Switching in the popup updates every visible WhatsApp/Gmail card and link card within 1 s, without reloading the chat.
4. With large text on, every route and state in section 2 has no horizontal scroll at 375px and at 1280px, and no clipped or overlapping text (stamps, buttons, tags, top bar).
5. Two-column pages stack at 1280px in large mode; at 1440px they stay two columns.
6. Popup in large mode is 460px wide, scrolls inside 600px height, footer visible.
7. `/privacy` toggle, top-bar button and `?text=` param all control the same setting; `aria-pressed` / `aria-checked` reflect it.
8. Browser zoom 200% works with large text on and off.

## 7. Test cases

- Unit (`apps/web/src/lib/settings.test.ts`): `readSettings()` returns defaults when `localStorage.getItem` throws or holds `"{bad"`; `writeSettings({largeText:true})` keeps other keys; `textParamFromUrl("?text=large") === true`, `("?text=normal") === false`, `("?text=huge") === undefined`.
- Unit (extension, mocked `chrome.storage`): `onSettingsChange` fires once per change and unsubscribes cleanly.
- DevTools MCP script per route at 1280 and 375 with `data-text="large"`: assert `document.documentElement.scrollWidth <= window.innerWidth`, and no element with text whose `scrollWidth > clientWidth` under `overflow:hidden`. Screenshots `<page>-large.png` and `<page>-large-375.png` (e.g. `check-result-large.png`, `popup-normal-large.png`, `whatsapp-card-large.png`).
- Live switch: open WhatsApp Web test chat with a card, toggle in popup, screenshot before/after; card height grows and no reload occurred (`performance.navigation` / page timeOrigin unchanged).
- **Privacy:** with the Network panel recording, toggle large text 5 times on web and in the popup: zero network requests; Firestore emulator shows no writes; `localStorage["scamshield.settings.v1"]` and `chrome.storage.local["settings"]` contain only boolean values.

## 8. Status

**Web done 2026-11-29 (web-builder).**
- All web CSS converted px → rem (sizes, spacing, radii, positions, grid tracks); borders, outlines, shadows, underline offsets and ≤2px hairlines stay px. `.bar` and `.msg` use `min-height`. Normal mode is pixel-identical (1rem = 16px).
- `html{font-size:100%}` / `html[data-text="large"]{font-size:125%}` in `styles/app.css`, plus large-mode layout overrides: top bar condenses into the menu below 1560px; two-column pages (check, explain, screenshot, landing hero, practice, family, community) stack below 1360px; three-column rows (privacy columns, pipeline, install steps, stats, Under the hood cards) go to one column below 1100px; phone gutter stays 16px; long words wrap.
- Setting: `lib/settings.ts` `applyTextSize` sets `data-text="large"`; `textParamFromUrl` + `applyTextParam` handle `?text=large|normal` (saved, then removed with `history.replaceState`); `storage` event keeps other tabs in sync. No-flash inline script in `apps/web/index.html`. `/privacy` row "Large text" / "Makes words and buttons bigger across ScamShield".
- Quick toggle: "Larger text" / "Normal text" (`aria-pressed`) in the top bar's "More" menu and in the phone menu (`layout/TextSizeButton.tsx`). It doesn't fit as a separate top-bar button at 1280px next to the model tag and install button.
- Verified: body 20px in large mode; every route (/, /check, /check/explain, screenshot mode, /history, /community, /privacy, /under-the-hood, /practice, /family, 404) at 1280 and 390 has no horizontal scroll and no clipped text (iframe sweep via DevTools MCP). Tests: `textParamFromUrl`, settings keep other keys.
- Screenshots: `large-text-check-result-1280.png`, `large-text-check-result-390.png`, `large-text-landing-1280.png`, `large-text-privacy-390.png`.
- Not checked: browser zoom 200% (manual).

**Extension done 2026-11-29 (extension-builder); web still to do.**
- Setting `chrome.storage.local["settings"].largeText` (spec section 4; not sync), helpers `getSettings` / `setSettings` / `onSettingsChange` / `applyTextSize` in `apps/extension/src/lib/settings.ts`.
- Popup and welcome: CSS in `rem` (`base.css`, `popup.css`, `welcome.css`), `html[data-text="large"] { font-size: 125% }`; popup 380px, or 460px in large mode, scrolls inside 600px with a sticky footer. Toggles: popup row "Large text" / "Bigger words here and in warnings"; welcome step 3 row "Large text" / "You can change this later in the ScamShield popup.". "Check a message" opens the hosted app with `?text=large|normal`.
- In-page cards (WhatsApp, Gmail, link card, click guard): the host sets 16px or 20px (`data-text="large"`); warning-card sizes use `calc(N * var(--u))` with `--u` 1px or 1.25px (1px lines, accent borders, outlines and shadows stay fixed); link card and guard use `em`. Controllers keep every live card in sync.
- Verified: live switch on the Gmail mock grew the card from 210 to 262px with no reload (same `performance.timeOrigin`). Screenshots `ext-popup-large.png`, `ext-welcome-step3-large.png`, `ext-gmail-card-normal-text.png`, `ext-gmail-card-large.png`.
- Tests: `onSettingsChange` fires once per change and unsubscribes; link card host attribute.

Earlier note: cheapest if tokens are written in `rem`/`em` from Phase 1 (shell and shared components); retrofitting px later is the main cost. The `largeText` key is already reserved in `check-message.md`; the toggle row belongs to `privacy-settings.md` too, keep both in sync.
