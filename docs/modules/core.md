# Module: core (`packages/core`)

The detection engine. Pure TypeScript: it decides what runs where. The apps supply the model adapters.

> Snapshot of commit `10430ce`. Uncommitted work was in progress while this was written: `src/names.ts` (a stage-0 name detector addressing the "names unknown before masking" gotcha) and `src/redact.ts` (Urdu/Arabic-Indic digits, landline and catch-all account patterns). Update the Files table and Gotchas when that lands.

## Purpose and hard rules
- Turn a message into a `CheckResult` (stage 0 rules, then stage 1 model) and, on request, a `SecondOpinion` (stage 2 cloud).
- Owns the **privacy invariant**: raw text only goes to `runOnDevice`; anything that can reach the cloud gets `redact()`ed text and passes a `containsPii` guard first.
- **Zero runtime dependencies. No DOM, no Firebase, no `chrome.*` imports.** (`tsconfig.base.json` includes the DOM lib, so the compiler won't stop you. This is a convention you have to keep yourself.) Globals used: `performance.now()` only.
- Consumed **as source**: `package.json` `main`/`exports` → `src/index.ts`. No build step (`build` just echoes).
- Imports use explicit `.ts` extensions (`allowImportingTsExtensions`). This is needed by the Node runner. **Avoid TS-only runtime syntax** (`enum`, `namespace`, parameter properties): `--experimental-strip-types` can't run it. Use `as const` objects and union types instead.

## Files
| Path | Responsibility |
|---|---|
| `src/index.ts` | Re-exports everything below |
| `src/types.ts` | `Verdict`, `ScamCategory`, `Language`, `Source`, `RedFlag`, `CheckResult`, `SecondOpinion`, `ModelAdapters`, `CheckOptions` |
| `src/heuristics.ts` | Stage 0: `analyzeHeuristics`, `findLinks`, `domainOf` |
| `src/redact.ts` | `redact`, `unmask`, `containsPii`, `PiiKind`, `Redaction` |
| `src/schema.ts` | `CATEGORIES`, `verdictSchema`, `secondOpinionSchema`, `screenshotSchema` (plain JSON Schema objects) |
| `src/prompts.ts` | `PROMPT_VERSION`, `verdictPrompt`, `secondOpinionPrompt`, `screenshotPrompt`, `practicePrompt` |
| `src/router.ts` | `checkMessage`, `shouldEscalate`, `secondOpinion`, `parseJson`, `normalizeVerdict`, `PrivacyViolation`, `CheckOutput` |
| `test/core.test.ts` | 8 tests; runs under Vitest **and** plain Node |
| `test/fixtures/messages.json` | 31 invented, labelled messages (15 scam, 4 suspicious, 12 safe) |
| `vitest.config.ts` | `globals: true`, include `test/**/*.test.ts` |
| `src/screenshot.ts` | **planned**: `checkScreenshot(image, adapters)` using `screenshotSchema` (on-device only) |
| `src/practice.ts` | **planned**: practice-message generation helpers (Tier 3) |

## Types (contract with the apps)
```ts
type Verdict = "safe" | "suspicious" | "scam";
type ScamCategory = "fake_prize"|"account_blocked"|"family_emergency"|"courier_fee"|"fake_job"|"fake_payment"|"investment"|"phishing_link"|"other"|"none";
type Language = "en" | "roman_urdu" | "urdu" | "other";
type Source = "rules" | "on-device" | "cloud";
interface RedFlag { quote: string /* exact substring of the message */; reason: string }
interface CheckResult { verdict; confidence /*0..1*/; category; redFlags: RedFlag[] /*≤4*/; advice /*one next step*/;
  language; source: Source; latencyMs; signals: string[] /*stage-0 ids*/; stage: 0|1|2; sentToCloud?: string /*masked text that left, if any*/ }
interface SecondOpinion { title; explanation; steps: string[] /*≤5*/; reportTo: string[] /*≤3*/; maskedPayload /*the MASKED text sent*/; latencyMs }
interface CheckOptions { escalationThreshold?; cloudEscalationEnabled?; extraKeywords?: string[]; askBeforeCloud?; now?: () => number }
interface CheckOutput { result: CheckResult; names: string[] /*from on-device model; keep client-side for masking*/ }
```

## ModelAdapters (implemented in `apps/*/src/lib/firebase.ts`)
| Method | SDK mode | May receive raw text? | Notes |
|---|---|---|---|
| `isOnDeviceAvailable()` | none (`LanguageModel.availability(createOptions)`) | n/a | true only when `"available"` |
| `runOnDevice(prompt, schema)` | `ONLY_ON_DEVICE` | **Yes, the only one** | SDK throws instead of falling back. Returns `{ text }` |
| `runHybrid(prompt, schema)` | `PREFER_ON_DEVICE` | **No, masked only** | SDK may silently go to the cloud. `ranOnDevice` from `response.inferenceSource` |
| `runCloud(prompt, schema)` | `ONLY_IN_CLOUD` | **No, masked only** | Second opinions |

`schema` is passed by reference. The web adapter caches models in a `WeakMap` keyed by schema object, so always pass the exported constants.

## Pipeline, stage by stage (`router.ts`)
**`checkMessage(message, models, opts)`**
1. `analyzeHeuristics(message, opts.extraKeywords)`. If `!needsModel`, return `safe`, confidence 0.9, `source:"rules"`, `stage:0`, advice "Looks like a normal message."
2. If `await isOnDeviceAvailable()`: `runOnDevice(verdictPrompt(raw, signals), verdictSchema)`. If it throws, fall through. Success means `source:"on-device"`.
3. No on-device text yet:
   - `cloudEscalationEnabled === false` or `askBeforeCloud` → `rulesOnlyVerdict` (score ≥0.6 scam, ≥0.25 suspicious, else safe; confidence `min(0.85, 0.4+score/2)`; no redFlags; `source:"rules"`, `stage:0`).
   - Otherwise `redact(message)` (**no names**), `containsPii` guard (throws `PrivacyViolation`), then `runHybrid(verdictPrompt(masked))`. `source` = `ranOnDevice ? "on-device" : "cloud"`. `sentToCloud = masked` only if it ran in the cloud.
4. `normalizeVerdict(parseJson(text), message)` → `stage:1`.

**`shouldEscalate(result, opts)`**: false if cloud disabled or askBeforeCloud; false unless `source === "on-device"`; true if language is `urdu`/`other`; else `verdict !== "safe" && confidence < (escalationThreshold ?? 0.6)`.

**`secondOpinion(message, first, names, models, opts)`**: `redact(message, names)` → guard → `runCloud(secondOpinionPrompt(masked, first.verdict, first.category), secondOpinionSchema)` → unmask `title`, `explanation`, `steps` on the client (`reportTo` is not unmasked). Returns `maskedPayload` = masked text. It does **not** set `stage: 2` on the first result; the app does that.

**`normalizeVerdict`**: unknown verdict → `suspicious`; unknown category → `none` (if safe) or `other`; unknown language → `other`; `clamp01` (values >1 read as percent); red flags kept only if `quote` appears (case-insensitive) in the **original** message, max 4; empty advice gets a default line.
**`parseJson`**: strips ```` ``` ```` fences, falls back to the first `{`…last `}`, else throws `"Model did not return JSON"`.
**`PrivacyViolation`**: `class PrivacyViolation extends Error`. Apps must catch it and show an error state. Never retry unmasked.

## Heuristics (`heuristics.ts`)
Each rule fires once and adds its weight. The score is capped at 1 and rounded to 2 decimals.
| Signal | W | Signal | W | Signal | W |
|---|---|---|---|---|---|
| credential_ask | .35 | cnic_ask | .30 | prize | .30 |
| threat_block | .30 | new_number | .30 | money_request | .25 |
| dont_call | .25 | fee_to_release | .25 | job_easy_money | .25 |
| fake_payment | .25 | investment | .25 | urgency | .20 |
| money_need | .20 | upfront_fee | .20 | too_good | .20 |
| scarcity | .15 | impersonate_official | .15 | verify_update | .15 |
Links: `has_link` +.1; per link `short_link` +.2 (shortener list), `suspicious_domain` +.25 (TLD list), `lookalike_domain` +.2 (2+ digits or `-verify/-secure/-update/-login/-claim`). Remote Config keywords: `keyword:<k>` +.15 each. Rules include Roman Urdu terms (inaam, qurandazi, band ho, foran, bhejein, …).
- `script`: `latin` / `arabic` / `mixed` (Arabic block U+0600–06FF).
- `needsModel`: always true for non-Latin script. Otherwise false when there are no signals and the text is under 40 characters or starts with an ordinary phrase (`ok`, `thanks`, `salam`, `khana kha liya`, …).

## Redaction (`redact.ts`)
- Placeholders: `[KIND_n]`, numbered per kind in order of appearance. Kinds: `PERSON, PHONE, CNIC, ACCOUNT, CARD, EMAIL, IBAN`. The same value (spaces and dashes removed, lowercased) reuses one placeholder.
- Order: links are protected first, then EMAIL → IBAN (`PK..`) → CNIC (`12345-1234567-1` or 13 digits) → CARD (13–19 digits, **Luhn-checked**) → PHONE (PK mobile `+92/0092/0` + `3xx`) → PHONE (generic `+cc`) → ACCOUNT (`dddd dddd dddd[ dddd]` or 10–20 digits) → names (longest first, Unicode word boundaries, ≥2 chars).
- Links: the domain stays as evidence. Output is `[link: domain]` or `[link: domain/…]`; the path and query are dropped.
- `unmask(text, map)`: swaps placeholders back. **Client only.**
- `containsPii(text, map)`: normalized substring check of every map value with length ≥4. It only knows values that were masked; it can't catch missed PII.
- The UI shows placeholders as friendly chips ("Person 1", "Phone 1"; see 03-explain.html). Core keeps the bracket form.

## Schemas and prompts
- `verdictSchema` (stage 1, same on-device and cloud): verdict, confidence, category, redFlags[{quote,reason}], advice, names[], language. All required. Keep it small for Nano.
- `secondOpinionSchema`: title, explanation, steps[], reportTo[].
- `screenshotSchema`: verdict, confidence, findings[{finding, why, area ∈ amount|time|date|name|reference|status_bar|logo|layout|other}], advice. Not wired yet.
- Prompts are short and plain English for an older parent. They say "never invent phone numbers or statistics". `PROMPT_VERSION = "v1"` (Remote Config `prompt_version` may pin it later). Bump it when you change a prompt.

## Fixtures and test data
`test/fixtures/messages.json`: `[{ id, label: "scam"|"suspicious"|"safe", category, lang: "en"|"roman_urdu", text, pii?: string[] }]`. Ids: `sNN` scam, `uNN` suspicious, `nNN` safe. `pii` lists every name, number and account in the text. The tests use it to prove masking.
**All test data is invented.** Phone and account numbers contain a `0000` block (`0321 0000917`, `+92 311 0000482`). Names are common first names. Never paste real chats or numbers.

## Tests (`test/core.test.ts`)
Covered: ordinary chat skips the model; every scam needs the model with score ≥0.3; scam average beats safe average by 0.3; redact removes all fixture PII, keeps link domains, and unmask restores; cloud never sees numeric PII when on-device is unavailable, and the name never reaches the second-opinion prompt; on-device path keeps only red flags that quote the message and sets no `sentToCloud`; an on-device crash mid-call makes the hybrid fallback get only masked text; `parseJson` handles wrappers.
The file registers cases via global `it` if present, otherwise runs its own loop. Keep this dual mode.

## Run
- `pnpm --filter @scamshield/core test` (Vitest 5, globals) · `pnpm --filter @scamshield/core test:node` (`node --experimental-strip-types`, Node ≥22) · `pnpm --filter @scamshield/core typecheck`.

## Gotchas and known limitations (fix candidates)
- **Names are unknown before masking on the hybrid path.** Names come from the on-device model, so when Nano is unavailable `redact(message)` masks numbers but not names. `Bilal` reaches the cloud in stage 1. The current test only asserts numeric PII for stage 1. To fix: a stage-0 name extractor (salutation patterns like "it's me X", "main X", "this is X", capitalised words after greetings), or user-confirmed masking.
- **Emails are not masked (P0 privacy bug).** `LINK_RE` runs before the EMAIL pattern and eats the domain. `redact("ali.khan@gmail.com")` gives `[link: ali.khan]@[link: gmail.com]` with an empty map, so the local part leaks and `containsPii` can't notice. Run EMAIL before link protection.
- `verdictPrompt`'s built-in example contains the literal name "Bilal". A PII test that scans stage-1 prompts must strip the template first, or use a different fixture name.
- On the hybrid path, red-flag quotes are checked against the **original** message, but the model saw masked text. Quotes containing placeholders or `[link: …]` get dropped. `names` returned there are meaningless.
- Short Latin messages (<40 chars) with no rule hit skip the model. Example: "send 5000 to this number" (the money regex needs `Rs`/`PKR`/comma-grouped digits). Watch for false negatives when adding fixtures.
- The stage-0 `safe` result always reports `language: "en"`, even for Roman Urdu. Rules-only maps non-Latin to `urdu`.
- `shouldEscalate` never escalates a cloud-sourced stage-1 result. With `askBeforeCloud`, `checkMessage` returns rules-only, so the app should offer an explicit "Ask Gemini (masked)" button.
- The `types.ts` doc comment on `SecondOpinion.maskedPayload` says "after placeholders were swapped back". That's wrong: it's the masked payload.

## Accuracy
_To be filled in Phase 1 (fixture expansion to ~50 plus an all-fixtures run through mocked adapters). Target ≥85% of fixtures classified correctly by heuristics plus mocked model paths; redaction 100%._
| Date | Fixtures | Heuristics-only acc. | Mocked pipeline acc. | Redaction | Notes |
|---|---|---|---|---|---|
| | | | | | |
