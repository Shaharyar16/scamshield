# Module: core (`packages/core`)

The detection engine. Pure TypeScript: it decides what runs where. The apps supply the model adapters.

## Purpose and hard rules
- Turn a message into a `CheckResult` (stage 0 rules, then stage 1 model) and, on request, a `SecondOpinion` (stage 2 cloud).
- Owns the **privacy invariant**: raw text only goes to `runOnDevice`. Anything that can reach the cloud is masked with `maskText()` (numbers + names from the local detector + any known names) and passes a `containsPii` guard first.
- **Zero runtime dependencies. No DOM, no Firebase, no `chrome.*` imports.** (`tsconfig.base.json` includes the DOM lib, so the compiler won't stop you. This is a convention you have to keep yourself.) Globals used: `performance.now()` only.
- Consumed **as source**: `package.json` `main`/`exports` → `src/index.ts`. No build step (`build` just echoes).
- Imports use explicit `.ts` extensions. This is needed by the Node runner. **Avoid TS-only runtime syntax** (`enum`, `namespace`, parameter properties) and import types with `import type`: `--experimental-strip-types` can't run the rest.

## Files
| Path | Responsibility |
|---|---|
| `src/index.ts` | Re-exports everything below |
| `src/types.ts` | `Verdict`, `ScamCategory`, `Language`, `Source`, `RedFlag`, `CheckResult`, `RulesReason`, `SecondOpinion`, `ModelAdapters`, `CheckOptions`, `ImageInput`, `ScreenshotArea`, `ScreenshotFinding`, `ScreenshotResult` |
| `src/heuristics.ts` | Stage 0: `analyzeHeuristics`, `rulesVerdict`, `stage0Verdict`, `guessCategory`, `RULE_THRESHOLDS`, `findLinks`, `domainOf`, `pickByPriority`, `HARD_EVIDENCE`, `STRONG_SIGNALS`, `NOT_WARNING_SIGNALS`, `SHORTENERS`, `SUSPICIOUS_TLDS` (re-exported from `src/linkLists.ts`, which `links.ts` also imports, so heuristics can call `analyzeLink` without an import cycle) |
| `src/sanitize.ts` | `stripUnverifiedContacts`, `stripUnverifiedList`, `GENERIC_REPORT_TO`: remove model-invented phone numbers, short codes, URLs, emails |
| `src/names.ts` | `detectNames` (local person-name detector, Latin + Urdu script), `mergeNames`, `residualNameRisk` |
| `src/redact.ts` | `redact`, `maskText`, `unmask`, `containsPii`, `looksMaskedForUpload`, `truncateMasked`, `asciiDigits`, `PiiKind`, `Redaction` |
| `src/schema.ts` | `CATEGORIES`, `verdictSchema`, `warmupSchema`, `secondOpinionSchema`, `screenshotSchema` (plain JSON Schema objects) |
| `src/prompts.ts` | `PROMPT_VERSION` (`"v7"`; must match `prompt_version` in `remoteconfig.template.json`), `CATEGORY_GUIDE`, `warmupPrompt`, `verdictPrompt`, `secondOpinionPrompt`, `screenshotPrompt` |
| `src/router.ts` | `checkMessage`, `earlyVerdictFields`, `modelCanChangeVerdict`, `secondOpinion`, `shouldEscalate`, `cloudGate`, `rulesOnlyVerdict`, `normalizeVerdict`, `calibrateVerdict`, `hasRuleFloor`, `FLOOR_*`, `CALIBRATED_MAX_CONFIDENCE`, `reconcileFlags`, `addMissingRuleFlags`, `MUST_SHOW_SIGNALS`, `tidySentence`, `reconcileLanguage`, `parseJson`, `PrivacyViolation`, `CloudDisabled`, `CheckOutput` |
| `test/harness.ts` | Dual-mode `test()` (Vitest global `it` or a Node queue), `assert`/`eq`, `fixtures`, `redteam`, `leaks()`, `messageBlock()`, mock `recorder()` adapters |
| `test/eval.ts` | `evaluateStage0` (confusion matrix, precision/recall), `evaluateMasking` (PII recall without the model) |
| `test/*.test.ts` | 22 files (one per module + `privacy`, `accuracy`, `fixes`, `qa2`–`qa4`, `speed`, `i18n`, `redteam`): 220 tests |
| `test/run-node.ts` | Imports every test file and runs the queue under plain Node |
| `test/fixtures/messages.json` | 120 invented, labelled messages (the Android parity golden is built from it: don't change it lightly) |
| `test/fixtures/redteam.json` | RT1 red team: 171 invented scams typed the way people type + 100 tricky safe messages (`rt-sNNN`, `rt-nNNN`) |
| `scripts/accuracy.ts` | Prints the confusion matrix, precision/recall and PII masking recall, then the red-team matrix. Exits 1 below 90%, on any leak, on a red-team scam the rules call safe or a red-team safe they call a scam |
| `../../scripts/dev/nano-eval.mjs` | Real Gemini Nano eval over CDP (dev Chrome :9222, page localhost:5173): fixtures → `checkMessage` with the web adapters, on-device only (hybrid/cloud wrapped to throw + Gemini endpoints blocked). `--sample N`, `--limit N`, `--ids a,b`. Writes `docs/eval/nano-eval-<date>*.json` |
| `vitest.config.ts` | `globals: true`, include `test/**/*.test.ts` |
| `src/labels.ts` | UI copy shared by web + extension (mirrors `apps/web/src/lib/verdictLabels.ts` exactly), placeholder chips, signal, community, site, screenshot labels |
| `src/links.ts` | Link check: `analyzeLink`, `linkPrompt`, `linkSchema`, `mergeModelRisk`, reason copy |
| `src/screenshot.ts` | `checkScreenshot` (on-device image only), `ScreenshotUnavailable`, `normalizeScreenshot`, `normalizeBox`, `plausibleFinding`, `hasImpossibleTime`, `hasImpossibleDate`, `MAX_SCREENSHOT_FINDINGS` |
| `src/practice.ts` | Spot the scam: `practicePrompt`, `practiceSchema`, validator, round planner, 28-item bank, generator, scoring |
| `src/family.ts` | `buildFamilyAlert`, `alertHeadline`, `alertTimePhrase`, `CATEGORY_PHRASE`, join codes |
| `src/report.ts` | `buildReport`, `toReportFields`, `reportProblem`, `validateReportDoc` |
| `src/community.ts` | `aggregateReports`, `trendFor`, `sitePercents`, `sparklinePoints` |
| `src/i18n.ts` | UI language (Phase 9.1): `UiLang`, `labelsFor(lang)`, `CORE_STRINGS` (en + ur tables), `UR_NOTES`, `UI_LANG_META`, `isUiLang` |

## Types (contract with the apps)
```ts
type Verdict = "safe" | "suspicious" | "scam";
type ScamCategory = "fake_prize"|"account_blocked"|"family_emergency"|"courier_fee"|"fake_job"|"fake_payment"|"investment"|"phishing_link"|"other"|"none";
type Language = "en" | "roman_urdu" | "urdu" | "other";
type Source = "rules" | "on-device" | "cloud";
type RulesReason = "ordinary" | "on_device_unavailable" | "cloud_not_allowed" | "model_error" | "model_timeout";
interface RedFlag { quote: string /* exact substring of the ORIGINAL message */; reason: string }
interface CheckResult { verdict; confidence /*0..1*/; category; redFlags: RedFlag[] /*≤4*/; advice /*one next step*/;
  language; source: Source; latencyMs; signals: string[] /*stage-0 ids*/; stage: 0|1|2;
  sentToCloud?: string /*masked text that left, if any*/; reason?: RulesReason /*set only when source is "rules"*/;
  calibrated?: { from: Verdict; to: Verdict; reason: "no_rule_evidence" | ... } /*core moved the model's verdict*/;
  partial?: true /*Phase 8: only on the early result given to onEarlyResult*/ }
interface SecondOpinion { verdict; confidence; category /*the cloud's own judgement*/; title; explanation;
  steps: string[] /*≤5*/; reportTo: string[] /*≤3*/; maskedPayload /*the MASKED text sent*/; stage: 2; latencyMs }
interface CheckOptions { escalationThreshold?; cloudEscalationEnabled?; extraKeywords?: string[]; askBeforeCloud?;
  userConfirmed? /*user agreed to THIS cloud call; overrides askBeforeCloud, never cloudEscalationEnabled===false*/;
  onDeviceRetryDelayMs? /*default 300*/; onDeviceTimeoutMs? /*default 90000*/; cloudAfterTimeout? /*default false*/; extraNames?: string[] /*words the user chose to hide; always masked on cloud-capable paths*/;
  onEarlyResult?: (early: CheckResult) => void /*Phase 8: Nano's verdict before its details; needs runOnDeviceStream*/;
  now?: () => number }
interface CheckOutput { result: CheckResult; names: string[] /*client-only, for masking later*/ }
class PrivacyViolation extends Error {}                      // masking guard failed. Never retry unmasked
class CloudDisabled extends Error { reason: "disabled" | "needs_confirmation" }
interface ImageInput { mimeType: "image/png" | "image/jpeg"; base64: string }
interface ScreenshotResult { verdict; editSignal: "looks_edited"|"cant_confirm"|"no_edits_found"; stamp: "check_first";
  confidence; findings: { finding; why; area: ScreenshotArea; box?: [x, y, w, h] /*% 0..100; v7 prompts don't ask for it*/ }[] /*≤3*/; advice /*fixed SCREENSHOT_FALLBACK_ADVICE unless an old answer had one*/; source: "on-device"; latencyMs; stage: 1 }
class ScreenshotUnavailable extends Error { reason: "on_device_unavailable" | "timeout" }
```
`reason` values: `ordinary` (plain chat, no model needed); `on_device_unavailable` (Nano not ready and Remote Config has the cloud off); `cloud_not_allowed` (Nano not ready and the user wants to be asked: offer "Check in the cloud (masked)" and re-run with `userConfirmed: true`); `model_error` (Nano or hybrid failed, or returned unusable JSON); `model_timeout` (Nano didn't answer within `onDeviceTimeoutMs`; nothing was sent).

## ModelAdapters (implemented in `apps/*/src/lib/firebase.ts`)
| Method | SDK mode | May receive raw text? | Notes |
|---|---|---|---|
| `isOnDeviceAvailable()` | none (`LanguageModel.availability(createOptions)`) | n/a | true only when `"available"` |
| `runOnDevice(prompt, schema)` | `ONLY_ON_DEVICE` | **Yes** (with `runOnDeviceStream`, the only ones) | SDK throws instead of falling back. Returns `{ text }` |
| `runOnDeviceStream?(prompt, schema, onText)` | `ONLY_ON_DEVICE`, `generateContentStream` | **Yes** | **Optional (Phase 8).** Same guards as `runOnDevice` (availability right before the call, lazy model, every chunk's `inferenceSource` must be on-device). `onText(textSoFar)` after every chunk. Used by `checkMessage` only when `onEarlyResult` is set |
| `runHybrid(prompt, schema)` | `PREFER_ON_DEVICE` | **No, masked only** | SDK may silently go to the cloud. `ranOnDevice` from `response.inferenceSource` |
| `runCloud(prompt, schema)` | `ONLY_IN_CLOUD` | **No, masked only** | Second opinions |
| `runOnDeviceImage?(prompt, image, schema)` | `ONLY_ON_DEVICE` + image input | Image, on-device only | **Optional.** Absent = screenshots unsupported. No cloud path for images, ever |
| `isOnDeviceImageAvailable?()` | none | n/a | **Optional.** Same `createOptions` as the image model; if absent, `isOnDeviceAvailable` is used |

`schema` is passed by reference. The web adapter caches models in a `WeakMap` keyed by schema object, so always pass the exported constants.

## Pipeline, stage by stage (`router.ts`)
**`checkMessage(message, models, opts)`**
1. `analyzeHeuristics(message, opts.extraKeywords)`. If `!needsModel`, **or `!modelCanChangeVerdict(h)`** (Phase 8: no warning sign, no Remote Config keyword, not Urdu script, and only `reassurance` and/or `low_risk_link`, so calibration would turn any model verdict into `safe`; a test proves it over every fixture and every answer), return `safe`, confidence 0.9, `source:"rules"`, `stage:0`, `reason:"ordinary"`, language from heuristics. No model call, nothing sent.
1b. **Early verdict (Phase 8).** With `opts.onEarlyResult` and `models.runOnDeviceStream`, stage 1 streams the same prompt and schema. `earlyVerdictFields(textSoFar)` reads verdict, confidence and category once all three values are complete (they come first in the schema, so after about 20 tokens). The early result goes through the same `normalizeVerdict` → `calibrateVerdict` → `reconcileFlags` as the final one, so its verdict, confidence, category and calibration are **identical** to the final result's (tested over every fixture and six kinds of answer). Its red flags are the quick look's and its advice is `nextStepFor(category)`, marked `partial: true`. `onEarlyResult` is called once; a listener that throws is ignored. If the stream breaks, stalls past `onDeviceTimeoutMs`, or ends in unusable JSON **after** the early verdict, that verdict (without `partial`) is the result: no retry, nothing sent. Before it, the usual retry / timeout / masked fallback applies.
2. `detected = detectNames(message)`. If `await isOnDeviceAvailable()`: `runOnDevice(verdictPrompt(raw, signals), verdictSchema)`. If it throws, wait `onDeviceRetryDelayMs` (300 ms) and retry **once** (still ONLY_ON_DEVICE); if that fails too, fall through. Each attempt races `onDeviceTimeoutMs` (`DEFAULT_ON_DEVICE_TIMEOUT_MS` = 90 s; long emails took ~50 s on CPU): a timeout is **not** retried and returns rules-only `model_timeout` (with stage-0 red flags) unless `cloudAfterTimeout: true`, in which case the masked path below runs (still gated). `checkScreenshot` throws `ScreenshotUnavailable("timeout")`.
3. No on-device text yet: `cloudGate(opts)`.
   - Gate closed → `rulesOnlyVerdict` with `reason`: `model_error` if Nano was available but failed, else `on_device_unavailable` (Remote Config off) or `cloud_not_allowed` (askBeforeCloud without userConfirmed).
   - Gate open → `maskText(message, detected)` → `containsPii` guard (throws `PrivacyViolation`) → `runHybrid(verdictPrompt(masked))`. If it throws → rules-only, `model_error`. `source` = `ranOnDevice ? "on-device" : "cloud"`. `sentToCloud = masked` only if it ran in the cloud.
4. `parseJson` (failure → rules-only, `model_error`) → `normalizeVerdict(raw, message, map)` → `calibrateVerdict(v, h)` → `reconcileFlags` (non-safe only) → `stage:1`. On the masked path, quotes and advice are unmasked **on the client** before checking quotes against the original; advice also goes through `stripUnverifiedContacts`.
   - **Calibration** (`calibrateVerdict`; small models over-flag). Sets `calibrated: { from, to, reason }`. In order:
     0. **Floor** (`hasRuleFloor`, QA3-P1-01, QA4-P1-01): a money demand (`upfront_fee` / `fee_to_release` / `money_request` / `money_to_number`) **and** a scam-looking link (`suspicious_domain` / `lookalike_domain`); or a secret ask (`credential_ask` / `cnic_ask`) **and** a scam-looking link or `threat_block`, never with `safety_notice` → a model `suspicious` becomes `scam` (`rule_floor`; category `other`/`none` replaced by `guessCategory`; confidence raised to at least the rules' own). The only upgrade; a `safe` is never touched. Fires on scam fixtures only (s03 and others; tested over all fixtures).
     0b. **Harmless links** (`low_risk_link`, QA4-P1-03): every link rated `low` by `analyzeLink` and no other warning sign → `safe`.
     Every step down caps confidence at `CALIBRATED_MAX_CONFIDENCE` (0.7, "Fairly sure"), so the meter never says "Very sure" next to a verdict calibration changed.
     A. `reassurance` (stage 0: money already moved / nothing to pay — "paid you back", "No payment is due", "card was used for Rs …", "جمع ہو گئے" — and no link, ask or code request): no other warning sign → `safe`; otherwise a `scam` becomes `suspicious`.
     B. `safety_notice` (genuine "never share this code" notice): `scam` → `suspicious` in any script and at any confidence; `suspicious` → `safe` when the only other signals are the code/verify/urgency/bank words such notices contain.
     C. **A `scam` needs hard evidence** (`HARD_EVIDENCE`: an ask for money, a code, an ID, a fee, a link, a fake-payment claim, a new number, a loan/job/investment pitch). Without one → `suspicious` (`weak_evidence`). Every scam fixture has one.
     D. No rule evidence at all (score < 0.2, no `STRONG_SIGNALS`, no Remote Config keyword) and model confidence ≤ 0.8: one step down. Latin script, or any script when stage 0 found nothing at all.
   - **Red flags** (`reconcileFlags`, QA3-P1-03, QA4-P1-02), client-side: a model flag whose quote overlaps a rule match (its quote, or the rule's whole match `span`) becomes that rule's sign, with the rule's exact quote and `signalLabel` (most important rule if several). Model wording stays only where no rule matched; flags on low-risk links and quotes not in the message are dropped; one flag per rule, no overlapping quotes. Then the `MUST_SHOW_SIGNALS` (`credential_ask`, `cnic_ask`, `money_to_number`, `fee_to_release`, `upfront_fee`, `suspicious_domain`, `lookalike_domain`, `short_link`) are added, and the quick look's picks fill up. Max 4 via `pickByPriority` (hard evidence, strong, the model's own flags, the rest), numbered by position. (`addMissingRuleFlags` is the older append-only helper, kept exported.)
   - **Language** = `reconcileLanguage(model, h)`: stage 0 decides the script. Urdu-script text is `urdu`; Latin text is `en` or `roman_urdu` (a model's `other`/`urdu` for Latin text falls back to stage 0).
5. `names`: on-device path = model names that really occur in the message, merged with `detected`. Masked path = `detected` only (the model saw placeholders).

**`cloudGate(opts)`** → `"disabled"` if `cloudEscalationEnabled === false`; `"needs_confirmation"` if `askBeforeCloud && !userConfirmed`; else `"ok"`.

**`shouldEscalate(result, opts)`** (automatic escalation): false if cloud disabled or `askBeforeCloud` (even with `userConfirmed`); false unless `source === "on-device"`; true if language is `urdu` (stage-0 decided; `other` never escalates); else `verdict !== "safe" && confidence < (escalationThreshold ?? 0.6)`.

**`secondOpinion(message, first, names, models, opts)`**: throws `CloudDisabled(gate)` unless `cloudGate` is `"ok"` → `maskText(message, names)` → guard → `runCloud(secondOpinionPrompt(masked, first.verdict, first.category), secondOpinionSchema)` → normalize the cloud's verdict/confidence/category like stage 1 → unmask `title`, `explanation`, `steps`, `reportTo` on the client (non-strings dropped) → `stripUnverifiedContacts` on every field: phone numbers, short codes (`8866`, `*786#`), URLs and emails that are not in the user's own message are removed with their lead-in ("by dialing"); money (`Rs 500`), percents and years stay. Items left meaningless are dropped; if every `reportTo` item goes, `GENERIC_REPORT_TO` is used. Returns `stage: 2`. It does **not** mutate the first result: the app sets `result.stage = op.stage` when it shows the second opinion.

**`normalizeVerdict`**: unknown verdict → `suspicious`; unknown category → `none` (if safe) or `other`; unknown language → `other`; `clamp01` (values >1 read as percent); red flags kept only if `quote` appears (case-insensitive) in the original message, max 4; reasons and advice go through `tidySentence` (first clause of a semicolon chain, capital letter, full stop); empty advice gets a default line.
**`parseJson`**: strips ```` ``` ```` fences, falls back to the first `{`…last `}`, else throws.

## Heuristics (`heuristics.ts`)
Each rule fires once (English/Roman Urdu regex **or** its Urdu-script twin) and adds its weight. The score is clamped to 0..1.
| Signal | W | Signal | W | Signal | W |
|---|---|---|---|---|---|
| credential_ask | .35 | cnic_ask | .30 | prize (incl. "payment approved"; .15 when weak, see below) | .30 |
| whatsapp_code (RT1; with credential_ask the pair is .35) | .30 | | | | |
| threat_block | .30 | new_number | .30 | money_to_number ("send 5000 to this number") | .30 |
| money_request | .25 | dont_call | .25 | fee_to_release | .25 |
| job_easy_money | .25 | fake_payment | .25 | investment | .25 |
| urgency | .20 | money_need | .20 | upfront_fee | .20 |
| payment_claim ("I have transferred") | .20 | too_good | .20 | scarcity | .15 |
| impersonate_official | .15 | verify_update | .15 | unknown_contact | .15 |
| details_ask ("send me your bank details", CNIC copy, اکاؤنٹ کی تفصیل) | .30 | loan_offer ("loan approved", قرض منظور) | .30 | stranger_friendly ("hi dear") | .10 |
| account_alert ("unusual activity") | .10 | | | | |
- Links: +.1 for any link; per link `short_link` +.2, `suspicious_domain` +.25 (TLD list), `lookalike_domain` +.2. **One link = one sign** in `signals` (QA3-P2-05): the first specific one that fired (short → scam-site ending → lookalike); `has_link` only when none did and some link isn't rated `low` by `analyzeLink`; when every link is low (google.com/maps, daraz.pk) the signal is `low_risk_link` (not a warning sign, no underline). The score still counts +.1. `money_request` is folded into `money_to_number`, and into a `fee_to_release` whose underline is the same payment (QA4-P2-03). Emails are not links. Remote Config keywords: `keyword:<k>` +.15 each.
- **`whatsapp_code` (RT1)**: an ask to hand over a code / OTP / PIN that came by WhatsApp, SMS or phone (`findCodeAsk`). Forms in priority order: (1) hand-over verb + us/me + code ("tell us the code", "send me the otp"); (2) verb + code + "to me/us"; (3) "reply (me) with the code"; (4) verb + OTP-type word without us/me ("share the otp", not "...with the rider"); (5) code first then a tell/send verb within 40 chars, with no na/mat/nahi/never/not/don't/rider/driver/courier/cashier/guard in between ("jo code aya hai wo bata do"; not after wifi/gate/door/promo/delivery/lab/assignment... "ka/ki/ke"); (6) descriptive "code ... sent/came/aya ... whatsapp/phone/number/mobile/sms" and (7) "code ... by mistake/galti se" (both need a hand-over verb somewhere); (8) "whatsapp ... code" either order (no verb needed); then Urdu script: (9) کوڈ / او ٹی پی then بتا / بھیج / شیئر / فارورڈ (no نہ / مت / نہیں / کبھی between) and (10) واٹس ایپ near کوڈ. Forms 6–8 and 10 never fire with a `SAFETY_NOTICE`. A plain "code"/"kod" (no OTP/PIN/verification/n-digit) needs `CODE_CONTEXT` in the message (whatsapp, sms, phone, number, sent, got, came, aya, mistake, galti, digit, verify, account...), except before a bata-form ("code bata dein"). A negation earlier in the same clause (split on . ! ? newline , ; ۔ ،) cancels a hit. "pin" is never a map pin (location/drop/maps). Underline: the whole match for 1–4 and 6–8, the code word only for 5 and 9 ("4-digit PIN", "کوڈ"). When it fires, `credential_ask` is folded in (signal and underline dropped; score counts .35 for the pair). It is in `HARD_EVIDENCE`, `STRONG_SIGNALS`, `MUST_SHOW_SIGNALS`, `FLOOR_SECRET_SIGNALS` and the reassurance blockers, and it switches `safety_notice` off ("tell us the code, don't share it with anyone else"). No category of its own (like credential_ask): the next step is the generic one ("Don't send money or codes yet...").
- **prize (RT1)** also fires on "you/u (have/'ve/just) won ..." (not "you won the/that/it/again/2nd/first/place/medal..." nor a bare "you won!" or "you won yaar/bro/lol/gg"), "won" + an amount (not after I/we/he/she/they/maine/hum/team), Roman Urdu "aap/ap/tum ... jeete/jeeta", Urdu "آپ ... جیت". Weight .30 only when `PRIZE_STRONG` (a claim aimed at you, "has won", "winner of", "you're the winner", "approved", jackpot, lottery, "inaam nikla", qurandazi + jeet/nikla, prize/inaam/reward within 25 chars of an amount, "your number/sim ... won/selected") or its Urdu twin matches; otherwise the prize words are weak: `PRIZE_WEAK_WEIGHT` .15 ("Eid mubarak", "hum match jeet gaye", "office lucky draw tomorrow" stay safe).
- **AMOUNT (RT1)** also matches "10000rs", "10,000 rs", "500 rupay", "10k", "10 hazar/hazaar/hzr/hajar/lakh/lac/thousand", "das/bees/... hazar". Wallet pay verbs accept a space ("easypaisa kar do"). `upfront_fee` also: "security deposit", "<amount> advance". `investment` also: bitcoin, usdt, "pakka/rozana/daily/guaranteed ... munafa". `job_easy_money` also "part time kaam/work". `credential_ask` no longer fires on "location pin", "wifi (ka) password" or "وائی فائی کا کوڈ". `SAFETY_NOTICE` also "don't share it / this / the code / your|ur otp" (straight or curly apostrophe).
- `safety_notice` −.35: "never share / never ask" (also "kisi ko na batayein", "کسی کو مت بتائیں", "…نہیں مانگتا") with no link and no money ask (genuine OTP and wallet notices).
- `money_to_number` needs a phone- or account-shaped number (0xxx xxxxxxx, +92…, 4-4-4 groups, 10+ digits) or "this/is number/account"; amounts ("Rs 1,450") and years never count. Advance payments ("pay advance", "Rs 50,000 advance", ایڈوانس) are an `upfront_fee`.
- Wallet transfers count as a pay verb ("JazzCash karein 0312…"); Urdu-script twins exist for investment (منافع، سرمایہ کاری), fake payment (اسکرین شاٹ) and "آج ہی" urgency.
- `language`: `urdu` if Urdu script dominates, `roman_urdu` if ≥2 Roman Urdu function words, else `en`. `script`: `latin`/`arabic`/`mixed`.
- `needsModel`: longer non-Latin text always goes to a model. Otherwise false when there are no risk signals and the text is under 40 characters or starts with an ordinary phrase.
- `matches`: first match per signal (a rule may name a more specific phrase to prefer: "new number" over "phone fell", "4-digit PIN", "pay Rs 500", "verification"/"Update now" over "biometric", the payment "Pay Rs 1,450" / "Rs 350 delivery charges" for `fee_to_release`) as an exact substring of the message. **Max 4, chosen by priority** (QA3-P1-04): `HARD_EVIDENCE`, then `STRONG_SIGNALS`/keywords, then the rest; heavier first, then earlier; skip any overlapping one already chosen; then ordered by position for numbering. Never `NOT_WARNING_SIGNALS` (`safety_notice`, `reassurance`, `low_risk_link`). `candidates` (optional field) holds every quoted sign before the pick, with `index` and, when narrower than the rule's match, `span`. The link is quoted once, under its link sign. `HARD_EVIDENCE` and `STRONG_SIGNALS` live in `heuristics.ts` (still exported from the package). `rulesOnlyVerdict` turns them into `redFlags` with `signalLabel` reasons (none for a safe verdict), so rules-only results underline and number warning signs like model verdicts.
- `rulesVerdict`: score ≥0.6 scam, ≥0.2 suspicious, else safe; confidence `min(0.85, 0.4+score/2)`; category from `guessCategory(signals)`. `rulesOnlyVerdict` advice = `nextStepFor({ verdict, category })` (the category's one next step, same copy as the web's "What to do"), never a generic line.
- The stage-0 "ordinary" result happens only when no warning signal fired (`safety_notice` / `reassurance` are not warning signals); a test checks every fixture.

## Redaction (`redact.ts`, `names.ts`)
- Placeholders: `[KIND_n]`, numbered per kind. Kinds: `PERSON, PHONE, CNIC, ACCOUNT, CARD, EMAIL, IBAN, HIDDEN`. `HIDDEN` is a word the user chose to hide (`extraNames`, `maskText(text, names, hiddenWords)`, `buildReport(..., hiddenWords)`, `redact(text, names, hidden)`): neutral, shown as "Hidden word n", unmasked locally like names, masked before names. Hidden words are not returned in `CheckOutput.names`; apps pass `extraNames` again for the second opinion. The same value reuses one placeholder.
- Order: EMAIL → links protected (`[link: domain]` or `[link: domain/…]`; the domain stays as evidence) → IBAN → CNIC (5-7-1, dashes/spaces or 13 digits) → CARD (Luhn) → PK mobile → international `+cc` → ACCOUNT (4-4-4[-4] or 10–20 digits) → landline (`0[2-9]x…`) → catch-all: any 7+ digit run (any script, spaces/dots/dashes allowed between: `29-11-2026`, `ID0000123`) as ACCOUNT; commas and slashes break runs, so `Rs 25,000` and `29/11/2026` stay → names (longest first, whole word, case-insensitive).
- Digits include Urdu `۰-۹` and Arabic-Indic `٠-٩`.
- `maskText(text, knownNames)` = `redact(text, knownNames + detectNames(text))`. Caller names are always masked (even "YES" typed into "Anything else to hide?"); only detector guesses pass the stopword filter. **Use this for anything that leaves the device** (hybrid, cloud, Firestore).
- `truncateMasked(text, max)`: cut at a word boundary, never inside `[...]`, with "…" (reports 500, alerts 120, history 200, hood 80).
- `detectNames`: greetings ("Dear/Hi/Salam/Assalam o alaikum X"), sign-offs ("Regards, X", "- X" at line end), kinship ("X bhai/baji/sahab", "Uncle/Mr X"), self-intro ("I am / this is / it's me / mera naam X", "main X," / "main X bol raha"), Urdu ("میں X بول رہا", "X بھائی"), plus capitalised common first names and surnames (a few hundred Pakistani and English, Latin and Urdu script), plus **runs of 2+ Capitalised words** ("Jibran Malik", "Contact Shamim Akhtar", "Sarah Johnson") with known non-name words trimmed from both ends. Titles (Mr, Mrs, Dr, Sahib, Syed, …) are never masked, so "Dear Mr. Qureshi" → "Dear Mr. [PERSON_1]". A large allowlist (brands, institutions, places, months, religious words, Title Case SMS words, Roman Urdu sentence words) prevents over-masking; a lone unknown word at a sentence start is left alone unless it's a known name. Surnames that are English words (Hall, Cook, Turner, …) only count next to a first name; lower-case words are never masked by the lists.
- Also masked even when unknown, if Title Case and not a known non-name word: a word before a kinship word ("Zorawar bhai", "... beta", "... ji"), after "from / to / with" ("from Zorawar"), and "X here" at a sentence start. `CheckOptions.extraNames` (the user's "Anything else to hide?" words) are added to the masked verdict and the second opinion.
- **Names we recognise, not every name.** Rules can't guarantee every name. `residualNameRisk(masked)` returns Capitalised words left in masked text that aren't at a sentence start and aren't known words: possible missed names. `ReportDraft.residualNames` carries them; apps should show them in any preview ("Anything else to hide?") before sharing.
- Link domains with 7+ digits (ignoring `.`/`-`) get those digits shown as `x` (`bisp-xxxxxxx.site`), so masked text always passes the upload rule.
- `looksMaskedForUpload(text, maxLen = 500)` mirrors the Firestore `looksMasked` rule exactly: 1..maxLen chars; strip `[\t\n\f\r .-]` (RE2's `\s`), then no `\p{Nd}{7,}`; nothing email-shaped. A test checks every fixture passes after `maskText`.
- `unmask(text, map)`: **client only.** `containsPii(text, map)`: names are checked as whole words; other values by normalized substring (≥4 chars).
- The UI shows placeholders as friendly chips ("Person 1", "Phone 1"; see 03-explain.html). Core keeps the bracket form.

## Speed (Phase 8)
What the SDK does per on-device call (`@firebase/ai` 3.1.0 source, `ChromeAdapterImpl`): `LanguageModel.create(createOptions)` for **every** call, then `session.prompt(contents, promptOptions)` (or `promptStreaming` for `generateContentStream`); the previous session is destroyed after the new one exists, so Nano stays loaded and `create()` costs ~1–3 ms when warm. Measured on the CPU-only dev laptop (u02, warm): ~3.4 s to the first token (prefill of ~370–410 tokens incl. the schema Chrome injects), then ~9 tokens/s.
- **Kept: streaming** (`generateContentStream` through Firebase AI Logic, ONLY_ON_DEVICE). Same prompt and model call, so the verdict can't change because of it (Nano itself still varies run to run); the verdict is on screen ~2 s after the first token instead of after the whole JSON.
- **Kept: skip the model when it can't change the verdict** (`modelCanChangeVerdict`, above). 9 of 120 fixtures (all safe; 2 more qualify but are Urdu script) now answer instantly.
- **Kept: `warmupSchema`** (one boolean) for `warmupPrompt`: the warm-up answer costs 1.3 s of Nano time instead of 5.7 s (it wrote a whole verdict before).
- Result: first verdict on screen median 6.1 s / p90 8.3 s on-device (was 13.3 / 25.5 s), full result unchanged (12.3 / 27.3 s). Not under 5 s for model verdicts on this CPU-only laptop; the quick look stays instant.
- **Dropped: `initialPrompts`** (reachable via `onDeviceParams.createOptions`): the SDK creates a new session per call, so the system prompt is prefilled again inside every `create()` (2.7–3.8 s each, no cross-session cache): same total. Session reuse / `clone()` (which did skip the prefill) isn't reachable through the SDK without patching `LanguageModel.create`, so it wasn't used.
- **Dropped: `omitResponseConstraintInput: true`** (reachable via `promptOptions`): ~1 s less prefill, but Nano then writes pretty-printed JSON (more tokens, slower in total) and once answered `"confidence": 9.0`.
- **Not kept: a shorter two-pass prompt** (see the eval notes in docs/eval/): a second prefill makes the full result slower and doubles Nano calls in the extension's one-at-a-time queue, while streaming already gives the verdict early with the proven v7 prompt.

## Schemas and prompts
- `verdictSchema` (stage 1, on-device and cloud): verdict, confidence, category, redFlags[{quote,reason}], advice, names[], language. All required.
- `secondOpinionSchema`: verdict, confidence, category, title, explanation, steps[], reportTo[]. All required.
- `screenshotSchema` (v7): verdict, confidence, findings[{finding, why, area}] with `maxItems: 3`. No `box` (Nano guessed them; the web shows box-less findings in its pin rail) and no `advice` (fixed copy). Nano writes ~5 tokens/s on CPU, so every output field costs seconds. `screenshotPrompt()` (under 700 chars) describes the checks **abstractly** (a time or date that cannot exist, the phone's clock vs the payment time, a different font/size/alignment, a missing logo/header/reference) with **no example values**: v6's "14:72" / "31 Feb" were parroted back as findings. Finding and why: max 12 words each.
- `verdictPrompt` (v3): about 1,200 characters plus the message. It says ordinary requests to talk, meet or plan with family or friends, with no money, codes or links, are safe. It doesn't restate the schema (responseConstraint enforces it). `CATEGORY_GUIDE` gives one line per category, "pick the first that fits", with fake_prize before account_blocked. The second-opinion prompt includes the guide too and forbids phone numbers, short codes, USSD codes, URLs and emails in every field. Neither prompt contains real-looking names or numbers (a test checks this).
- `warmupPrompt`: tiny, no user data. Send it on-device at start-up to load Nano (cold start is ~35 s on CPU).
- Bump `PROMPT_VERSION` when you change a prompt (Remote Config `prompt_version` may pin it).

## Tier 2/3 helpers (pure; app builders only wire them)
- **Screenshot** (`screenshot-check.md`): `checkScreenshot(image, adapters)` calls only `runOnDeviceImage`; throws `ScreenshotUnavailable` (offer "Type it instead") or a parse error. Findings are post-validated by `plausibleFinding` (deterministic, on the model's own words): "future" reasoning dropped; a `time` finding needs an impossible HH:MM (minutes ≥ 60 or hours ≥ 24) or a comparison with the phone's clock; a `date` finding needs an impossible day ("31 Feb"); any "impossible/invalid" time or date claim must quote one. Words clipped at 20. Max 3 findings, unknown area → `other`; a "scam" with no believable finding left becomes "suspicious" (`cant_confirm`). A box from an old answer is kept only if inside 0..100 with w,h ≥ 2 (0..1 boxes are scaled). Render with `screenshotStamp(result)`: always amber "Check first", never green.
- **Links** (`link-check.md`): `analyzeLink(href, visibleText?)` → `{ domain, risk: low|check|high, reasons, score, source, latencyMs }` from the host only (weights per spec; ≥0.5 high, ≥0.25 check). `linkPrompt(domain, reasonIds)` holds only the domain. `mergeModelRisk` can raise risk, never lower it. `canAskCloudAboutDomain` gates the cloud button. Copy: `linkReasonText`, `LINK_CARD`.
- **Practice** (`practice.md`): `planRound(rng)` (10 slots, 5–7 scam, all different categories) → `generatePracticeItem(slot, adapters, usedIds, rng)` (only `runOnDevice`, 12 s timeout, bank fallback) → `isCorrect`/`feedbackHeading` → `summarizeRound` → `updatePracticeStats`. `seededRng` for tests.
- **Family** (`family-circle.md`): `buildFamilyAlert(message, result, names, { site, deviceLabel })` → the six core alert fields, or null unless `scam`; the app adds `uid`, `caughtAt`, `createdAt` (`ALERT_DOC_KEYS`). Throws `PrivacyViolation` (snippet) / `TypeError` (label, site). `alertHeadline(label, category, action, alertTimePhrase(caughtAt, now, tzOffset))`. Join codes: `generateJoinCode`, `normalizeJoinCode`, `formatJoinCode` (rules alphabet).
- **Reports** (`report-flow.md`): `buildReport(text, names, result)` → `ReportDraft` (preview; `hasLongNumber` disables Share) → `toReportFields(draft, site)` → fields or a typed refusal. `validateReportDoc(doc, { extraKeys, forbidden })` for the seed script.
- **Community** (`community-board.md`): map docs with `reportLiteFrom(doc.data(), doc.get("createdAt")?.toMillis())` (tolerates `seed`/`uid`, drops malformed docs), then `aggregateReports(reports, now, tzOffsetMinutes)` → rows (this/last week, trend words, `daily[7]`, example), sites (percents sum to 100), totals. `tzOffsetMinutes` = minutes ahead of UTC (PKT 300).
- **Labels**: `CATEGORY_LABEL`, `NEXT_STEP_BY_CATEGORY`, `nextStepFor` (mirror the web), `stampFor`, `confidenceLabel`, `formatLatency`, `DEFAULT_NEXT_STEP` (web copy, identical), `SIGNAL_LABEL`/`signalLabel`, `placeholderLabel`/`splitMasked`/`PLACEHOLDER_ARIA`, `orderFlags`, `COMMUNITY_LABEL`, `SITE_LABEL`, `LANGUAGE_LABEL`, `SCREENSHOT_AREA_LABEL`.

## UI language: English and Urdu (`i18n.ts`, Phase 9.1)
- `labelsFor(lang: UiLang)` (`"en" | "ur"`) returns `UiLabels`: `{ lang, dir, categoryLabel, verdictStamp, stampFor, confidenceLabel, defaultNextStep, nextStepFor, signalLabel, languageLabel, siteLabel, communityLabel, screenshotAreaLabel, screenshotStamp, formatLatency, formatLatencyIn, placeholderLabel, placeholderAria, splitMasked, categoryPhrase, alertHeadline }`. `"en"` is the existing labels.ts/family.ts functions, unchanged (Android parity depends on them); English stays the default (`DEFAULT_UI_LANG`).
- Urdu functions reuse the English thresholds (compute the English result, swap the words), so tones, the 0.85/0.6 cut-offs and "safe has no next step" can't drift.
- `formatLatencyIn(ms)`: "in 2.1 s" / "2.1 سیکنڈ میں" (Urdu puts the postposition after). Western digits.
- Urdu `alertHeadline(label, category, action, time)` is passive ("{label}: {time} {phrase} روک دیا گیا"), verb agrees with the phrase's gender; `time` must already be Urdu (e.g. "10:42 بجے"). `alertTimePhrase` is English-only.
- Mask tokens (`[PERSON_1]`) never change; only display labels do ("شخص 1"). Prompts and model output are not translated.
- `UI_LANG_META[lang]` → `{ lang, dir, nativeName }` for `<html lang dir>` and the switch. RTL and the Urdu font are the apps' job.
- Edit Urdu in `CORE_STRINGS.ur`; `i18n.test.ts` enforces completeness (every key incl. every `SIGNAL_LABEL` id), Urdu script, no arrows/emoji. Review file: `node --experimental-strip-types scripts/urdu-review.mjs` → `docs/URDU_REVIEW.md` (add other surfaces' string files to `SOURCES` in that script; `--check` fails if stale).

## Learned first check (`learned.ts`, task 9.2b)
- Hashed TF-IDF (word 1-2-grams + char 3-5-grams, 32,768 buckets) + logistic regression, trained offline by `scripts/eval/train-learned.mjs` on **a public spam dataset (UCI SMS Spam, CC BY 4.0) plus invented Pakistani examples** (`docs/eval/dataset/DATA.md`). Never call it "trained on real scams". Weights: `src/learned/model.json` (286 KB, integer-quantised). Pure TS, local only, < 20 ms per 2,000 characters.
- API: `learnedCheck(text) → { score, top: [{ text, kind: "word"|"pair"|"chars", weight }] }`, `learnedScore(text)`, `blendLearned(verdict, score, ships?, threshold?)`, `applyLearned(result, learned, blend)`, `LEARNED_THRESHOLD` (0.5), `LEARNED_SHIPS`, plus the tokeniser pieces (`normalizeForLearned`, `learnedTokens`, `learnedFeatures`, `learnedBucket`, `learnedCounts`, `learnedScoreWith`).
- Every `checkMessage` result carries `result.learned: { score, threshold, flagged, used, top }`.
- **Ship gate: closed (evaluation only, `ships: false`).** The blend beat the rules only on UCI. It added 13 "Check first" false alarms on fixtures + red team (for example genuine "never share this code" notices) and caught nothing extra there (`docs/eval/LEARNED.md`). So `used` is always false and verdicts are unchanged. When a future model passes, the blend (`CheckOptions.learnedBlend`, default `LEARNED_SHIPS`) can only lift a stage-0 (source `rules`) "safe" to "suspicious". It never makes "scam", never lowers a verdict and never touches a model verdict.
- Tokeniser contract (Kotlin must match byte for byte): see the header comment of `learned.ts`. In short: first 2,000 UTF-16 units; ASCII-only lower-casing; all digits (ASCII, U+0660–0669, U+06F0–06F9) become `0`; ي/ى → ی, ك → ک; drop harakat U+064B–065F, U+0670, tatweel, U+200B–200F, U+FEFF, U+00AD; tokens are runs of `[a-z0]`, U+0621–063A, U+0641–064A, U+0671–06D3, U+06D5 (max 400); features `w|t`, `b|t1 t2`, `c|` 3-5-grams of `" t "`; FNV-1a over UTF-16 units, `& (buckets-1)`; x = (1+ln count)·idf, L2 norm, ascending bucket order. Golden: `test/golden/learned.json`.
- Retrain: `node scripts/eval/gen-pk-messages.mjs && node scripts/eval/train-learned.mjs && node scripts/eval/eval-learned.mjs` (the last one applies the gate and rewrites `ships`, `docs/eval/learned-eval.json` and the golden).

## What apps must do
- Learned check (9.2b): show `result.learned` on Under the hood as "Learned check (on this device)": the score, `flagged`, and the top word or pair n-grams. Say it is information only while `used` is false. It is raw-text derived, so keep it on the client: never put `learned.top` in reports, alerts or logs that leave the device.
- Pass `{ ...opts, userConfirmed: true }` to `secondOpinion` (and to a re-run of `checkMessage`) after the user confirms a cloud call. Catch `CloudDisabled` (`reason` `disabled` → hide the button; `needs_confirmation` → ask).
- Use `SecondOpinion.verdict/confidence/category`: the cloud may correct the on-device verdict.
- Read `CheckResult.reason` on rules-only results. Model failures no longer throw: they return rules-only with `reason: "model_error"`. Still catch `PrivacyViolation`.
- Mask Firestore reports with `maskText(text, out.names)`, never with `redact(text)` alone. Then call `looksMaskedForUpload(masked)` (500 for reports, 120 for alert snippets and 30 for labels) and don't write if it returns false.
- When a second opinion is shown, set `result.stage = op.stage` (2).
- Send `warmupPrompt` through `runOnDevice` with `warmupSchema` once Nano is available.
- Phase 8: implement `runOnDeviceStream` (ONLY_ON_DEVICE `generateContentStream`, same guards) and pass `onEarlyResult` to show Nano's verdict early; say which part (red flags, advice) is still loading while `result.partial` is set. The final result has the same verdict, confidence and category.
- Keep `names` from `CheckOutput` on the client only.
- Web: re-export the labels from `@scamshield/core` and delete `apps/web/src/lib/verdictLabels.ts` (the copy is identical today).

## Fixtures and test data
`test/fixtures/messages.json`: `[{ id, label, category, lang: "en"|"roman_urdu"|"urdu", text, pii?: string[] }]`. Ids: `sNN` scam, `uNN` suspicious, `nNN` safe. `pii` lists every name, number, account and email in the text.
- **Counts:** 120 fixtures: 54 scam, 15 suspicious, 51 safe. Languages: 63 en, 33 Roman Urdu, 24 Urdu script (a test requires ≥ 110 and ≥ 20 of each Urdu form).
- **Categories (scam + suspicious):** other 15 (loans, Hajj/Umrah packages, strangers), account_blocked 10 (incl. SIM / PTA re-verification), fake_prize 9, family_emergency 8, investment 6 (incl. WhatsApp "investment clubs"), fake_payment 6 (incl. OLX/Daraz "payment sent, click link"), courier_fee 5, fake_job 5, phishing_link 5.
- **Red team (`redteam.json`, RT1):** 171 scams (prize/BISP 40, account blocked 25, family emergency 24, OTP/WhatsApp-code theft 26, courier 20, fake job 18, investment 15, fake payment 3; 85 en, 58 Roman Urdu, 28 Urdu script) typed like real people (lowercase, u/ur/plz, 10000rs, 10k, 10 hazar, typos), and 100 tricky safes (won the match/bet, wifi/door/promo/dress codes, OTP notices, delivery codes for the rider, map pins, programming code, family money in a known context, school lucky draws, Eid mubarak). Gates (`redteam.test.ts`): every scam at least "Check first" from the rules alone, no safe a "scam", at most 12 safes at "Check first", 100% masking of its numbers, no PII on the cloud path. Kept apart from messages.json so the Android parity golden doesn't change.
- **Tricky safe ones:** bank/wallet OTP notices (en, Roman Urdu, Urdu), deliveries with no fee or cash-on-delivery, relatives settling small known debts, Milad/mehndi/Eid invites, school fee reminders without links, card-used alerts, bank e-statement.
- **All test data is invented.** Every 7+ digit number contains a `0000` block (a test enforces it). Names are common first names. Never paste real chats or numbers.

## Tests
- One file per module: heuristics, names, redact, prompts, router, labels, links, screenshot, practice, family, report (+ community).
- Tier 2/3 privacy: screenshot never calls runHybrid/runCloud/runOnDevice; practice never calls runHybrid/runCloud; link prompts hold only the domain; no pii fixture's family alert or report contains its pii.
- `privacy`: every fixture × {Nano unavailable, unavailable but SDK ran on-device, available with and without model names, Nano crash}. Asserts no fixture PII in any `runHybrid`/`runCloud` message block, `runOnDevice` only when available, correct `source`, and short safe chats are `rules` with zero model calls.
- `accuracy`: fixture hygiene, ≥90% direction, 0 safe→scam, 100% masking.
- `redteam` (RT1): the real-phone regression ("you just won 10000rs! ... tell us the code that has been sent to your whatsapp" → scam, prize + whatsapp_code, underlines "you just won 10000rs" and "tell us the code"), red-team hygiene and gates, `whatsapp_code` positives/negatives, fold, floor, labels, prize and AMOUNT forms.

## Run
- `pnpm --filter @scamshield/core test` (Vitest 5) · `pnpm --filter @scamshield/core test:node` (`node --experimental-strip-types test/run-node.ts`, Node ≥22) · `pnpm --filter @scamshield/core typecheck` · `pnpm --filter @scamshield/core accuracy`.
- New test files must be imported in `test/run-node.ts` and register cases through `test()` from `harness.ts`.

## Gotchas and known limitations
- `containsPii` only knows values that were masked. Names still missed: lower-case names ("aur danyal ko le aana"), ALL-CAPS names, a single unknown name at the very start of a sentence or as a lone mid-sentence word (`residualNameRisk` flags the latter), and Urdu-script names outside the list and patterns. QA1-P0-01 (2026-11-29): "Jibran Malik", "Shamim Akhtar", "Sarah Johnson" and "Dear Mr. Qureshi" are now masked; the automatic hybrid path has no preview, so a missed name can still reach the cloud there.
- Over-masking is possible: capitalised list names that are also words ("Noor", "Kiran") and unknown Title Case words inside a run ("Ramadan Kareem") become `[PERSON_n]`. This is harmless for privacy; 23 brand/place/institution phrases are tested to stay unmasked.
- Link domains are kept on purpose, so a name inside a domain (`bilal-shop.site`) is not masked.
- The 7+ digit catch-all over-masks dash/dot dates (`29-11-2026`) and long order ids. This is on purpose: masking is better than leaking, and the upload rule would reject them anyway. 6-digit codes stay visible.
- Stage 0 calls messages with one weak signal (score 0.15) safe. u03/u05 used to miss this way; small +.10 signals (`account_alert`, `stranger_friendly`) now lift them to suspicious.
- With `askBeforeCloud`, `checkMessage` returns rules-only (`cloud_not_allowed`) and `shouldEscalate` is always false. The app must offer the explicit masked cloud check.
- Nano latency (35 s cold / 17 s warm on CPU, new session per call): keep `verdictPrompt` short. The prompt tests cap the template at 1,300 characters. A failed on-device call costs one 300 ms retry before the masked hybrid path (~34 s).
- Calibration can hide a real scam that stage 0 misses entirely when Nano is unsure (it becomes "Check first" or safe). Acceptable trade-off for false alarms on family chat; revisit with real-world data.
- `stripUnverifiedContacts` also removes bare 4+ digit amounts without "Rs" ("send 5000") unless they are in the message.

## Accuracy
Stage 0 = rules alone (`stage0Verdict`). "Right direction" = scam/suspicious flagged as not-safe; safe as safe or at worst suspicious. Masking = `maskText` with no names from the model (the Nano-unavailable case). **The fixtures were written alongside the rules, so real-world numbers will be lower.**
| Date | Fixtures | Stage 0 right direction | Stage 0 exact | Not-safe precision / recall | PII masking | Notes |
|---|---|---|---|---|---|---|
| 2026-11-29 | 79 | 77/79 = 97.5% | 75/79 = 94.9% | 100% / 95.9% | 49/49 = 100% | Misses: u03, u05 (suspicious → safe). 0 safe → scam |
| 2026-11-29 (6a) | 120 | 120/120 = 100% | 111/120 = 92.5% | 100% / 100% | 60/60 = 100% | 41 new fixtures; rules retuned for them (loan, SIM/PTA, Urdu investment, bank-caller, stranger openers). 9 scams read as suspicious. 0 safe → scam |
| 2026-11-29 (QA2) | 120 | 120/120 = 100% | 113/120 = 94.2% | 100% / 100% | 60/60 = 100% | `money_to_number` no longer matches amounts/years; `details_ask`, advance-fee and seat-scarcity rules added. 7 scams read as suspicious |
| 2026-11-29 (QA3) | 120 | 120/120 = 100% | 113/120 = 94.2% | 100% / 100% | 60/60 = 100% | Unchanged: match priority, link folding and the floor don't change stage-0 scores. Duplicate `loan_offer` / `stranger_friendly` / `account_alert` rules removed (they were counted twice): only u03, u05, u15 scores dropped, no verdict changed. Prompt v6 not yet run on real Nano |
| 2026-11-29 (QA4) | 120 | 120/120 = 100% | 113/120 = 94.2% | 100% / 100% | 60/60 = 100% | Unchanged (no score or verdict moved): wider floor, flag reconciliation, low-risk links, money/fee folding. Prompt unchanged (v6) |
| 2026-11-29 (QA5) | 120 | 120/120 = 100% | 113/120 = 94.2% | 100% / 100% | 60/60 = 100% | Unchanged: the prize sign now underlines the claim ("won Rs 50,000 in the BISP lucky draw") instead of "Congratulations"; no score moved |
| 2026-11-30 (RT1) | 120 | 120/120 = 100% | 113/120 = 94.2% | 100% / 100% | 60/60 = 100% | No verdict moved (s43 0.9 → 1; 7 scams now show `whatsapp_code` instead of `credential_ask`). **Red team 271** (new): scams at least "Check first" 151/171 → **171/171** ("Scam" 53 → 70); safes "Check first" 23/100 → 10/100; safe → scam 0 → 0. See docs/eval/rt1-redteam.md |

Confusion matrix, 2026-11-29 (QA2, 120 fixtures; rows are the real label, columns the stage-0 verdict):
| | scam | suspicious | safe |
|---|---|---|---|
| scam | 47 | 7 | 0 |
| suspicious | 0 | 15 | 0 |
| safe | 0 | 0 | 51 |

The 100% is optimistic: the new fixtures were added and the rules retuned in the same session.

## Accuracy with Gemini Nano on a CPU-only laptop
Real pipeline (`checkMessage` + web Firebase AI Logic adapters, `ONLY_ON_DEVICE`, core calibration on) via `scripts/dev/nano-eval.mjs`; cloud paths blocked (adapters throw and count attempts, Gemini endpoints blocked at the network level), so a failed on-device call would show as a rules-only `model_error`. Results JSON in `docs/eval/`. Short ordinary chats are answered by the rules (no model call). Same fixtures the rules were tuned on, so treat these as optimistic.
| Date | Set | Evaluated | Right direction | Exact | safe → scam | Category (not-safe, non-"other") | Median / p90 on-device latency |
|---|---|---|---|---|---|---|---|
| 2026-11-29 | stratified sample 30 (label × language) | 28 (2 lost to page reloads) | 26/28 = 92.9% | 20/28 = 71.4% | 1 (n33) | 10/12 = 83.3% | 16.4 s / 27.9 s |
| 2026-11-29 | all 120 fixtures (after the `safety_notice` cap) | 120 (110 on-device, 10 rules) | 114/120 = 95.0% | 93/120 = 77.5% | 5 | 44/54 = 81.5% | 16.6 s / 41.7 s |
| 2026-11-29 | targeted re-run: the 26 fixtures the full run got wrong (calibration A–D) | 26 | 25/26 = 96.2% (was 21/26) | 14/26 = 53.8% (was 0/26) | 0 (was 5) | 3/4 | 15.7 s / 37.4 s |
| 2026-11-29 (**v7**, after QA3–QA5) | **all 120 fixtures** (stratified 40 + the other 80, back to back; `nano-eval-2026-11-29-v7-full120.json`) | 120 (110 on-device, 10 rules), 0 errors, 0 timeouts, **0 cloud attempts** | **120/120 = 100%** | **110/120 = 91.7%** | **0** | 45/54 = 83.3% | **13.3 s / 25.5 s** (max 38.5 s) |
| 2026-11-29 (**Phase 8**: streamed verdict + model skip, same v7 prompt) | **all 120 fixtures** (`nano-eval-2026-11-29-phase8-full120.json`; Android build running in parallel) | 120 (101 on-device, 19 rules), 0 errors, 0 timeouts, **0 cloud attempts** | 119/120 = 99.2% (u03 → safe) | 106/120 = 88.3% | **0** | 48/54 = 88.9% | **first verdict 6.1 s / 8.3 s**; full result 12.3 s / 27.3 s |

Phase 8 (docs/eval/phase8-speed.md): the early (streamed) verdict equalled the final verdict and category on 101/101 on-device checks. Exact dropped 110 → 106 with the same prompt; re-running the six changed fixtures through the old non-streamed call gave the same spread (3/6 and 4/6 exact vs 3/6 streamed; u03 "safe" every time), so it's Nano's run-to-run variance. 20-fixture sample before/after: first verdict 15.0 / 20.6 s → 6.4 / 8.4 s, accuracy identical (20/20, 17/20, 0 safe→scam).

v7 full-run confusion matrix (rows: real label; columns: verdict after calibration; 16 verdicts were calibrated):
| | scam | suspicious | safe |
|---|---|---|---|
| scam | 54 | 0 | 0 |
| suspicious | 7 | 8 | 0 |
| safe | 0 | 3 | 48 |

v7 vs the first full run (prompt v3): right direction 114 → 120/120, exact 93 → 110/120, safe→scam 5 → 0, median 16.6 → 13.3 s, p90 41.7 → 25.5 s. The 10 misses: 7 "suspicious" fixtures called scam (u02, u04, u06, u09, u10, u11, u12; each has hard evidence in stage 0: a short link (u02), a fake-payment claim (u04), a CNIC ask (u06), an easy-money job pitch (u09) or money to a number (u10, u11, u12), so "Scam" is defensible) and 3 genuine code notices kept at "Check first" by calibration B (n31, n32, n33). Nano is not deterministic: expect a few points of run-to-run variance. The sample-40 half alone: 40/40, 35/40, median 14.5 s / p90 26.0 s.

Notes on the earlier prompt-v3 runs (first three rows):

v3 full-run confusion matrix (rows: real label; columns: verdict after calibration; 5 verdicts were calibrated):
| | scam | suspicious | safe |
|---|---|---|---|
| scam | 53 | 1 | 0 |
| suspicious | 9 | 5 | 1 |
| safe | 5 | 11 | 35 |

What it shows:
- Nano catches scams well (53/54 called scam, 0 missed) but over-escalates: 9/15 "suspicious" messages become "scam", and 16/51 safe messages are flagged (11 suspicious, 5 scam).
- The 5 safe → scam were all genuine messages **about money** (n12 "paid you back", n15 "No payment is due", n28 "fees jama karwa di", n38 "I paid the electricity bill", n50 "card was used for Rs 1,250"). Fixed by calibration rule A; in the targeted re-run all 5 came back safe.
- Targeted re-run, before → after: safe→scam 5 → 0; safe→suspicious 11 → 4 (n31/n32/n33 code notices capped at suspicious, n37); suspicious→scam 9 → 7 (u08, u14 fixed; the other 7 have real hard evidence — a link, a CNIC ask, money to a number — so "Scam" is defensible); u03 still safe.
- **Projected full set** (full run with the 26 re-run results substituted; the other 94 were not re-run): right direction 119/120 = 99.2%, exact 107/120 = 89.2%, safe→scam 0. Nano is not deterministic, so expect a few points of run-to-run variance.
- The only suspicious → safe miss is u03 (bank sign-in alert).
- Latency: ~7–46 s per message on CPU (median 16.6 s), so the warm-up prompt and the stage-0 skip for ordinary chat matter.
