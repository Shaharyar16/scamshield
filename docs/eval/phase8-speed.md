# Phase 8: speed pass on on-device checks

CPU-only dev laptop (6 cores, 15.4 GB RAM, no usable GPU), dev Chrome with Gemini Nano, `scripts/dev/nano-eval.mjs`
(real `checkMessage` + the web app's Firebase AI Logic adapters, `ONLY_ON_DEVICE`, every cloud path blocked and counted).
An Android Gradle build was running in parallel during all runs, so absolute times are noisy; compare runs side by side.

"First verdict" = Gemini Nano's verdict on screen (the early, streamed result; for the baseline, the full result).
"Full result" = verdict plus Nano's red flags, advice and names. On-device fixtures only (rules answers are instant).

## What the SDK does per call (@firebase/ai 3.1.0 source)
`ChromeAdapterImpl.generateContent` calls `LanguageModel.create(createOptions)` for every request, then
`session.prompt(contents, promptOptions)`; the old session is destroyed only after the new one exists, so Nano stays
loaded (`create()` ~1–3 ms warm). `generateContentStream` uses `session.promptStreaming` and tags every chunk with
`inferenceSource`. Measured (u02, warm): first token after ~3.4 s (prefill of ~370–410 tokens including the JSON schema
Chrome injects for `responseConstraint`), then ~9 tokens/s; verdict + confidence + category are the first ~20 tokens.

## Tried, one at a time
| # | Change | Reachable through the SDK? | Measured | Kept? |
|---|---|---|---|---|
| 1a | Keep the model warm / reuse the model object | Already: models are cached per schema, and the SDK keeps the last session alive | `create()` 1–3 ms warm; cold start 15 s create + 9 s first prompt after a Chrome restart | Already in place |
| 1b | `initialPrompts` (system prompt) in `createOptions` | Yes | Prefill moves into `create()`: 2.7 / 3.8 / 2.7 s per call, then 2.1 s to first token. No cross-session cache, same total | No |
| 1c | Session reuse / `clone()` of a primed session | **No** (the SDK creates a new session per call; would need patching `LanguageModel.create`) | clone: first token 2.1 s (saves the ~3 s system prefill) | No (outside the SDK) |
| 1d | `omitResponseConstraintInput: true` (`promptOptions`) | Yes | ~1 s less prefill, but Nano writes pretty-printed JSON (s01 total 15.5 → 22.8 s) and answered `"confidence": 9.0` | No |
| 1e | Tiny schema for the warm-up prompt | Yes | Warm-up answer 5.7 s → 1.3 s of model time (a check typed right away no longer waits behind it) | **Yes** (`warmupSchema`) |
| 2 | Short first-pass prompt + 3-field schema, second pass for details | Yes | First verdict ~4.8 s (16 fixtures, median), but the details need a second call: full result ≈ 4.8 + ~14 s, two Nano calls per message in the extension's one-at-a-time queue, and its verdict differed from v7's on u06 (the stamp could flip) | No |
| 3 | Streaming (`generateContentStream`, same v7 prompt) | Yes (ONLY_ON_DEVICE, guarded) | First verdict median 6.4 s / p90 8.4 s vs 15.0 / 20.6 s (20-sample); accuracy unchanged by construction | **Yes** |
| 4 | Skip Nano when no answer can change the verdict (`modelCanChangeVerdict`) | n/a (router) | 11/120 fixtures (all safe: reassurance or harmless links only) answered instantly; proven over every fixture × 9 model answers | **Yes** |

Not done: skipping Nano for clear scams. The quick look already shows the red "scam" card instantly (web and extension),
and Nano's verdict keeps the "Checked on this laptop" provenance and its own red flags.

## 20-fixture sample (same stratified sample before and after)
| | Baseline (v7, one blocking call) | Phase 8 (streamed + skip) |
|---|---|---|
| Right direction | 20/20 | 20/20 |
| Exact | 17/20 (u02, u06, u11 suspicious → scam) | 17/20 (same three) |
| safe → scam | 0 | 0 |
| First verdict, median / p90 | 15.0 s / 20.6 s | **6.4 s / 8.4 s** |
| Full result, median / p90 | 15.0 s / 20.6 s | 13.9 s / 24.6 s |
| Early verdict = final verdict + category | n/a | 16/16 |
| Cloud attempts | 0 | 0 |

Files: `nano-eval-2026-11-29-phase8-baseline-sample20.json`, `nano-eval-2026-11-29-phase8-stream-sample20.json`.

## All 120 fixtures, final setup
`nano-eval-2026-11-29-phase8-full120.json` (streamed + skip, prompt v7, 0 errors, 0 timeouts, 0 cloud attempts). The
"before" column is the earlier v7 full run (`nano-eval-2026-11-29-v7-full120.json`, one blocking call, quieter laptop).
Inside the Phase 8 run, "full result" is exactly what a user waited for before streaming, so that pair is the fairest
comparison (same run, same load).

| | Before: v7 full run | Phase 8 full run |
|---|---|---|
| Answered on-device / by the rules | 110 / 10 | 101 / 19 (9 skipped: n12, n15, n21, n28, n34, n35, n38, n39, n50) |
| Right direction | 120/120 | 119/120 (u03 suspicious → safe) |
| Exact | 110/120 | 106/120 |
| safe → scam | 0 | 0 |
| Category (not-safe, non-"other") | 45/54 | 48/54 |
| First verdict on screen, on-device, median / p90 | 13.3 s / 25.5 s | **6.1 s / 8.3 s** |
| Full result, on-device, median / p90 | 13.3 s / 25.5 s | 12.3 s / 27.3 s |
| First verdict over all 120 (rules = instant), median / p90 | 12.9 s / 25.3 s | **5.9 s / 8.1 s** |
| Early verdict = final verdict and category | n/a | 101/101 |

Confusion matrix (rows: real label; columns: scam / check first / safe): scam 52/2/0, suspicious 7/7/1, safe 0/4/47.

**Is the accuracy change real?** The prompt, schema and model call are the same, and the skip is proven not to change
any verdict, so the differences should be Nano's run-to-run variance. Six verdicts differed from the earlier v7 run
(u03, s31, n25, s54, n46 worse; n32 better). Re-running those six (`nano-eval-2026-11-29-phase8-variance-ids.json`):
the old single blocking call got 3/6 and 4/6 exact on two runs, the streamed call 3/6; u03 came out "safe" in all
three (it was the one suspicious → safe miss in the first full run too), and n25 / n46 / n32 flip between runs either
way. No safe message was ever called a scam.

**Under 5 s?** Not for model verdicts on this CPU-only laptop while an Android build ran: the fastest on-device first
verdicts were ~5.0–5.5 s (prefill ~3.5–4 s + ~2 s for the verdict tokens). What is under 5 s: the 19 rules answers, and
the stage-0 quick look, which the web and the extension already show instantly for every message that goes to Nano.
A shorter first-pass prompt reached ~4.8 s (option 2 above) at the cost of a slower full result and a stamp that
could change, so it wasn't kept.
