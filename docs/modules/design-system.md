# Module: design system

Source of truth: `docs/design/base.css`, `docs/design/0*.html` (1440×900 static mockups), `docs/design/ScamShield-UI-Designs.pdf`. Implementation: `apps/web/src/styles/tokens.css` is a copy of base.css minus `html,body{width:1440px;height:900px;overflow:hidden}`. Keep the two in sync; the extension gets its own copy.

## Tokens (`:root`)
| Token | Value | Use |
|---|---|---|
| `--paper` | `#EEF1EC` | Page background, the "What to do" box, popup footer |
| `--surface` | `#FFFFFF` | Cards, slips, message box |
| `--sunk` | `#E4E8E2` | Meter/progress tracks, avatars, screenshot drop zone, popup backdrop |
| `--ink` / `--ink-2` / `--ink-3` | `#1B2A35` / `#4A5A66` / `#7F8C97` | Text: primary / secondary / hints and meta |
| `--line` / `--line-2` | `#D3D9D3` / `#C2CAC3` | 1px dividers / input and ghost-button borders, toggle off |
| `--red` / `--red-wash` / `--red-line` | `#C4162A` / `#FBEAEC` / `#F0C3C9` | **Scam only**: stamp, slip top border, flag numbers / red tag bg / flag underline, card border |
| `--amber` | `#A86F00` | Text-safe amber. **Defined but unused in every design file.** Use it for amber text |
| `--amber-ink` | `#E3A21A` | "Check first" stamp colour, screenshot pins, rings, finding numbers |
| `--amber-wash` | `#FDF3DC` | Offline banner, screenshot advice box |
| `--green` / `--green-wash` | `#1E7A4C` / `#E3F1E8` | On-device / safe: `.tag.local`, stamp green, "where" icon, privacy "stays" column |
| `--cloud` / `--cloud-wash` | `#2F6DB5` / `#E7EFF9` | Cloud / masked: `.tag.cloud`, `.mask` chips, sent-to-Gemini box, privacy "ask" column |
| `--serif` | `'Bitter', Georgia, serif` | Headlines, verdicts, big numbers, stamps |
| `--sans` | `'Fira Sans', system-ui, sans-serif` | UI and body |
One-off hex values in the mockups (use them as-is or promote them to tokens; don't invent others): bubble `#F3F5F4`; cloud dashed border `#9DB9DD`; `.pii` highlight `#FFF0C2`; amber banner border `#F1DDA8`; amber text `#5E4700` and bold `#4A3800`; privacy column dividers `#C4E1CF` (green) and `#C8D8EE` (blue).
Fonts are self-hosted with `@fontsource`. Weights loaded: Bitter 700/800/900, Fira Sans 400/500/600. **No remote fonts** (the extension can't load them).

## Type scale (as used in the mockups)
| px / weight | Where |
|---|---|
| 68 / 800 serif, ls -.025em, lh 1.04 | Landing hero h1 |
| 44 / 800 | Privacy h1 · stamp `.big` (900, uppercase, ls .08em) |
| 40 / 800 | Community h1; popup big numbers (800) |
| 34 / 800 | Explain and screenshot h1 |
| 30 · 28 · 24 / 700 | Answer h2 · verdict slip h2 · screenshot verdict h2 |
| 26 / 700 serif | `.prov` stat numbers; community counts 22 |
| 22 · 21 · 19 / 700 | Section h2/h3 (how-it-works, popup setup, privacy columns, cards, landing note) |
| 19 / 400 sans | Landing lede (ink-2, lh 1.55) |
| 18 / lh 1.75 | Message text in `/check` |
| 17 · 18 / 700 serif | Community kind names · WhatsApp card title |
| 16 | Body default (lh 1.5) |
| 15–15.5 | Buttons, nav, lists, bubbles |
| 14–14.5 | Secondary copy, `.where`, labels |
| 13–13.5 | Tags, hints, meta, table heads |
| 11–12.5 | Flag `<sup>` numbers (600, red), timestamps |
Sans section headings (e.g. "What to do", step titles) use Fira Sans 600 at 15–17px with `letter-spacing:0`.

## Spacing, radius, borders, elevation
- Page gutters: top bar `0 48px`. Content `padding: 36–40px 96px 0` (landing hero `64px 48px 0 96px`). Column gaps 48–72px. Inner card padding 18–34px.
- Radius: buttons 8 (`.sm` 7); inputs, message box and boxes 12; cards 14; drop zone 16; landing sheet 18; slip `6 6 12 12`; pills `.tag` 13, `.chip` 16; WhatsApp card `4 12 12 12` (bubble-shaped).
- Borders: 1px `--line` everywhere. Accent edges are reserved for verdict surfaces: slip `border-top: 6px solid --red`, WhatsApp card `border-left: 5px solid --red` + `--red-line` border, landing note `border-top: 2px solid --red`.
- Elevation: flat by default. Shadows only on things floating over foreign UI: popup (`0 20px 50px rgba(27,42,53,.18)`), the WhatsApp card (`0 6px 18px rgba(27,42,53,.10)`), the phone mockup.

## Components in base.css (markup patterns)
| Class | Markup |
|---|---|
| `.bar` (68px top bar) | `<div class="bar"><div class="mark">…</div><div class="nav">…</div><div class="end">…</div></div>` |
| `.mark` + `.seal` | `<div class="mark"><span class="seal"><svg check stroke=#C4162A/></span>ScamShield</div>`. Double red ring logo |
| `.nav`, `a.on` | Current page: ink, 500, 2px ink underline via box-shadow |
| `.btn`, `.btn.ghost`, `.btn.sm` | Ink-filled 44px / transparent with `--line-2` border / 36px. Icon `svg` 16px. Text-only variant: ghost with transparent border |
| `.stamp` (+ `.amber`, `.green`, `.mini`) | `<span class="stamp"><span class="big">Scam</span><span class="small">Very likely</span></span>`. Rotated -7deg, 4px border + 2px outline at 5px offset, uppercase serif 900, multiply blend, SVG-noise ink-grain mask. `.mini` = 17px, thinner, no `.small` |
| `.where` | `<div class="where"><svg green laptop/>Checked on this laptop in 0.4 s. Nothing was sent.</div>` |
| `.tag.local` / `.tag.cloud` / `.tag.red` | 26px pill with 14px icon: "On this laptop" / "Checked on this laptop" (laptop icon), "Cloud, masked" / "Second opinion from Gemini" (cloud icon) |
| `mark.flag` + `<sup>` | `<mark class="flag">BLOCKED in 2 hours<sup>1</sup></mark>`. Underline drawn with a hard-stop linear-gradient (the one allowed "gradient": it's an underline, not a fill) |
| `.mask` | Blue chip for placeholders: `<span class="mask">Person 1</span>` |
| `.pii` | Yellow highlight on the real value that stayed local |
| `.toggle`, `.toggle.on` | 38×22 switch. Needs `role="switch"` + `aria-checked` + label in React |

## Page-level patterns (defined inline in the mockups; promote to shared CSS)
- **02-scan (`/check`, result state):** `.lbl` (label + hint), `.msg` (message box with `.from` line and flags), `.row` (actions + `.where`), `.prov` (3 big stats: warning signs, "0 bytes" sent, reports this week), `.slip` (stamp, `.kind` category, h2 next step, `.sure` + `.meter`, numbered `.flags` list, `.do` "What to do", `.acts` buttons + `.hint`).
- **03-explain:** `.back` text link, `.box.local` (real text with `.pii`), `.arrow` "Masked on your laptop before sending", `.box.cloud` (dashed, `.mask` chips), `.legend`, `.answer` (cloud tag + mini stamp, h2, p, `ol.steps` with ink number circles, `.report` ghost buttons, `.foot` "swapped back in on your laptop").
- **04-chat:** `.guard` WhatsApp card (110px stamp column + body, `.acts`, `.meta`), struck-through `.link`, extension badge.
- **05-popup** (3 states): normal, "No internet" (amber `.banner`), "First time setup" (`.dl` with `.prog` bar + checklist). Parts: `.ph` header, `.today` big numbers, `.split .barx` (green `i` / blue `u`), `.site` rows with toggles, `.pf` footer.
- **06-screenshot:** `.drop` zone with the image, `.ring` + `.pin` (amber numbered), `.verdict` (amber stamp "Check first / Looks edited" + h2), `.find` numbered list with `small` why-line, `.advice` amber box, `.where`.
- **07-community:** `.filters` `.chip(.on)`, `table` (kind / masked example / count with `.up` red or `.down` green trend / `svg.spark` polyline), aside `.card` with `.hb` horizontal bars, "Report a scam" CTA.
- **08-privacy:** `.cols` with `.col.stay` (green), `.col.ask` (blue), `.col.never` (white, red heading), `.set` settings with `.opt` rows and toggles.
- **01-landing:** `.hero` (h1, `.lede`, `.ctas`, `.fine`), `.sheet` stamped example (`.who`, `.av`, `.bub`, stamp, `.note`), `.how` 3 `.step`s with `.n` circles and tags.

## Verdict language
| Verdict | Stamp | Colour | Example `.small` |
|---|---|---|---|
| scam | "Scam" | red | "Very likely", or the category ("Fake prize message") |
| suspicious | "Check first" | amber (`--amber-ink`) | "Looks edited", "Be careful" |
| safe | "Looks safe" | green | "No warning signs" |
Category labels: fake_prize "Fake prize message", account_blocked "Fake “account blocked” message", family_emergency "Family emergency scam", courier_fee "Fake courier fee", fake_job "Fake job offer", fake_payment "Fake payment proof", investment "Fake investment", phishing_link "Dangerous link".

## Rules (from CLAUDE.md, non-negotiable)
- **One loud element: the stamp.** Everything else is quiet: flat surfaces, 1px lines, no gradients, no glassmorphism, **no emoji**, **no all-caps outside stamps**, **no "→" on buttons**.
- Red means scam only. Green means on-device/safe. Blue means cloud/masked. Amber means check first.
- Every verdict shows **where it was checked** (tag or `.where` + latency). Red flags are **underlined in the message and numbered**, matching the numbered list. Every verdict ends with **one plain next step**.
- Copy: plain English, sentence case, active voice, written for a worried parent. Buttons say exactly what they do. Don't invent helplines or statistics.

## Accessibility
- Visible keyboard focus everywhere: add `:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px }` (it's not in tokens.css yet). Stamps and tags always carry text; colour is never the only signal.
- Contrast to watch (computed): `--amber-ink` on white is ~2.2:1 and fails even large text. Use it only for fills and strokes. Pins and finding numbers with white text on amber fail, so use ink text or `--amber`. The amber stamp needs a darker tone or must not be the only carrier (the h2 next to it carries the meaning). `--amber` is ~4.2:1 on white: large/bold text only. `--ink-3` on paper is ~3.0:1 and fails AA for the 13–14px hints, so prefer `--ink-2` for anything that must be read. Red (~6:1), green (~5.3:1) and cloud blue (~5.3:1 on white, ~4.5:1 on its wash) pass.
- `prefers-reduced-motion: reduce` turns off the stamp "thump", meter fills and any transitions.
- Large text mode (Tier 3): a root class (e.g. `html.large`) scales the base size to ~19–20px and bumps the small sizes. Layouts must not clip.

## Responsive
Mockups are 1440 wide. The app must work at 1280 and down to **375px**. Below ~1000px, two-column grids (`/check`, explain, community, screenshot, hero) stack, with the verdict slip first after a check. Below ~640px: gutters 16–20px, hero h1 ~40px, top bar collapses the nav (menu button or horizontal scroll), `.prov` stacks, tables become cards.

## New screens: compose from existing pieces
- **History (`/history`):** top bar (History on) · h1 34/800 + sub · `.filters` chips (verdict, source, site) + search input (`.msg`-style border `--line-2`, radius 12) · rows like the community `table` or `.flags` rows: mini stamp, first line of the message, `SourceTag`, site, time · "Delete all history" ghost button with a confirm. Empty state: plain sentence + "Check a message" button.
- **Under the hood (`/under-the-hood`):** h1 + sub "What happened for each check". A table per check: stage reached (0/1/2), source tag, mode (`ONLY_ON_DEVICE` etc. as a neutral `.tag`), latency, masked payload in a `.box.cloud`, or "0 bytes sent". Aside `.card`s: model availability, Remote Config values (key/value rows like `.opt`), privacy invariant note.
- **Family (`/family`):** `.cols`-style cards for "Your circle" (members, link code in serif 26) and an alerts list styled as `.guard`-lite rows: mini stamp + "Ammi's laptop blocked a fake prize message at 10:42" + masked snippet in `.mask` chips. No chat content.
- **Practice (`/practice`):** a `.sheet` with the generated message in a `.bub`, two big buttons ("It's a scam" / "It looks safe"), then reveal the stamp + numbered flags exactly like the slip. Large type by default; green "Made on this laptop" tag.
- **Onboarding (extension welcome tab):** full-page version of popup `.dl`: 3 numbered `.step`s (landing style), `.prog` bar with %, site `.site` toggles, primary `.btn` "Start protecting my chats".
- **Gmail card:** same `.guard` card but full width of the message body (no bubble radius: use 12), placed above the message body.
