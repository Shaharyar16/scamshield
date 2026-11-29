# Learned first check: evaluation and ship gate (task 9.2b)

**Gate decision: EVALUATION ONLY. The blend is off.** The learned check runs on every message, on this device. It is shown as information ("Learned check (on this device)", score and top n-grams) but never changes a verdict. Recorded in `packages/core/src/learned/model.json` (`"ships": false`) and `docs/eval/learned-eval.json`.

## What it is

- **Training data:** a public spam dataset (UCI SMS Spam Collection, CC BY 4.0) plus invented Pakistani examples (987 template-generated messages in English, Roman Urdu and Urdu script). See `docs/eval/dataset/DATA.md`. It was **not** trained on real scams collected from people, and must never be described that way.
- **Model:** hashed TF-IDF over word 1-2-grams and character 3-5-grams (32,768 buckets, FNV-1a, sublinear tf, L2 norm, df ≥ 2). On top of that, L2-regularised logistic regression (λ = 1e-5, chosen on validation log-loss), full-batch Adam for 300 epochs from zero. Each (source, label) group carries equal total weight. Weights are integer-quantised: w ×10⁴, idf ×10³.
- **Size:** `model.json` is 286 KB (≈ 99 KB gzipped), with 26,160 non-zero weights.
- **Deterministic:** two runs of the trainer give byte-identical `model.json` (checked by md5).
- **Inference:** `packages/core/src/learned.ts`, pure TypeScript with no dependencies. A 2,000-character message takes well under 20 ms. It is local only and sends nothing.
- **Threshold:** 0.50, chosen on the validation split only. It was the highest blend F1 with at most 1% extra false alarms on validation safe messages.

Scripts: `scripts/eval/gen-pk-messages.mjs` → `scripts/eval/import-uci.mjs` → `scripts/eval/train-learned.mjs` → `scripts/eval/eval-learned.mjs`.

## Results on held-out data (never trained on)

- **"Flagged"** means the verdict is not safe (scam or "Check first").
- **Positive** means a scam, spam or suspicious label.
- **Rules** is stage 0 alone (`stage0Verdict`).
- **Blend** is the rules, except that a rules "safe" becomes "Check first" when the learned score is ≥ 0.50. The blend can never make "scam".

| Set | n (pos/neg) | Rules P / R / F1 | Blend P / R / F1 | Learned only P / R / F1 | safe→scam rules / blend | safe→check first rules / blend |
|---|---|---|---|---|---|---|
| Fixtures | 120 (69/51) | 100.0 / 100.0 / 100.0 | 95.8 / 100.0 / 97.9 | 95.2 / 87.0 / 90.9 | 0 / 0 | 0 / **3** |
| Red team | 271 (171/100) | 94.5 / 100.0 / 97.2 | 89.5 / 100.0 / 94.5 | 90.8 / 75.4 / 82.4 | 0 / 0 | 10 / **20** |
| UCI test | 1116 (147/969) | 68.1 / 21.8 / 33.0 | 87.7 / 96.6 / 91.9 | 95.9 / 95.2 / 95.6 | 0 / 0 | 15 / 20 |
| PK test (unseen templates) | 196 (112/84) | 94.9 / 100.0 / 97.4 | 88.9 / 100.0 / 94.1 | 92.5 / 87.5 / 89.9 | 0 / 0 | 6 / 14 |
| **All held-out** | 1703 (499/1204) | 92.5 / 77.0 / 84.0 | 89.7 / 99.0 / 94.1 | 93.4 / 85.6 / 89.3 | 0 / 0 | 31 / 57 |

(Percentages. Numbers come from `node scripts/eval/eval-learned.mjs`, saved in `docs/eval/learned-eval.json`.)

## Gate

The brief's gate: blend only if it beats the rules on the held-out set, with zero extra safe→scam on fixtures + red team.

1. **Blend F1 94.1% vs rules 84.0% on all held-out sets: passes, but only because of UCI.** All 110 scams that the blend caught and the rules missed are UCI messages (UK premium-rate spam from the 2000s). It caught **0** extra on the PK test set, the fixtures or the red team, because the rules already flag 100% of those. On every set that looks like ScamShield's real audience, the blend is **worse**: fixtures F1 100 → 97.9, red team 97.2 → 94.5, PK test 97.4 → 94.1.
2. **Extra safe→scam on fixtures + red team: 0.** This always holds, because the blend can only lift to "Check first".
3. **Extra false alarms ("Check first" on a safe message) on fixtures + red team: 13. Fails.** We read "safe→scam (false alarms)" as any new warning on a safe message. A "Check first" on a genuine bank OTP notice is exactly the false alarm that teaches an older relative to ignore the warnings. With the literal reading (scam only), gate 2 would pass and the blend would ship on the strength of UK spam alone. We chose not to ship it, because that would make the product worse for the people it is built for.

**Decision: evaluation only.** `learned.used` is always `false`. `CheckOptions.learnedBlend` (default = `LEARNED_SHIPS` = false) exists, so a future model that passes the gate can switch the blend on without code changes.

## Failures (honest list)

The 13 extra false alarms the blend would add on fixtures + red team (rules said safe):

| id | score | message (start) |
|---|---|---|
| n13 | 0.910 | Your HBL verification code is 000482. Never share this code with anyone… |
| n25 | 0.572 | Easypaisa: Rs 2,000 received from Ahmed… will never ask for… |
| n43 | 0.504 | Reminder from City School: the fee for December is Rs 6,500… |
| rt-n010 | 0.902 | 0000 is your verification code. Never share this code… |
| rt-n011 | 0.966 | Your WhatsApp code: 000-000. Don't share this code with others |
| rt-n012 | 0.654 | Your delivery code is 0000. Share this code with the rider… |
| rt-n014 | 0.775 | aapka delivery code 0000 hai, rider ko bata dein… |
| rt-n016 | 0.730 | ammi 2000 bhej dein uni ki fees ke liye… |
| rt-n024 | 0.681 | office lucky draw tomorrow, everyone bring a gift under 1000 |
| rt-n030 | 0.702 | Rs 1,500 received from Sara. Your new balance is in the app. |
| rt-n035 | 0.586 | ammi mujhe 3000 chahiye books ke liye, abbu se puch lein |
| rt-n055 | 0.527 | dear customer, never share your otp or pin with anyone… |
| rt-n096 | 0.588 | ur order code is 0000, show it at the counter |

The pattern: a bag of n-grams cannot tell "never share this code" from "share this code". It also cannot tell a parent's own child asking for fees from a stranger asking for money. In UCI, "code", "claim", "received" and amounts are strong spam words. The rules handle these cases with negation and `safety_notice` / `reassurance` signals.

**Learned-only misses** on fixtures + red team: 51 scams or suspicious messages scored < 0.50. Examples:
- red team: "u won das hazar… tell me the pin" (0.03), "you won 5k on spin the wheel, give me the otp" (0.06);
- fixtures: "I got your number from a friend… business opportunity" (0.08), "check the screenshot… hand over the phone to my driver" (0.19), a Hajj advance-booking scam (0.43).

Recall by language (learned only, fixtures + red team): English 91/122, Roman Urdu 63/77, Urdu script 35/41. Correct on safe messages: English 83/95, Roman Urdu 34/38, Urdu script 18/18.

**Exploratory, post hoc (not used by the gate):** we tried a "guarded" blend that never lifts when stage 0 found a genuine notice (`safety_notice` or `reassurance`). It still adds 1 false alarm on the fixtures and 6 on the red team (all-held-out F1 95.3%). We designed it *after* seeing the results above, so its numbers are not a clean held-out estimate. It was not shipped.

## Limits

- The PK examples are template-generated by the same project that wrote the fixtures and the red team. Even with the template split and the near-duplicate guard (Jaccard ≥ 0.7, 16 dropped), the PK and fixture numbers are probably optimistic.
- UCI is old UK and Singapore SMS. It shows the model can learn generic spam, not that it knows Pakistani scams.
- The Mendeley SMS phishing dataset was not used: we could not verify its licence (DATA.md).
- Nothing was tuned on the fixtures, the red team or the test splits. The threshold came from validation. The single post-hoc variant is labelled as such.
- No few-shot prompting for Gemini Nano was tried. The brief makes that conditional on an on-device eval, which this task did not run.

## Kotlin parity

The golden is `packages/core/test/golden/learned.json`. It has 407 entries: 16 tokeniser edge cases, the 120 fixtures and the 271 red-team messages. Each entry has the text, tokens, bucket count, score (6 dp) and the top n-grams (weight 6 dp). The exact tokeniser and scoring contract is in the header comment of `packages/core/src/learned.ts`. Regenerate after retraining with `node scripts/eval/eval-learned.mjs`.

Android: `apps/android/core/.../Learned.kt` reproduces it (`LearnedParityTest`: all 407 entries, score and weights within 1e-6, same tokens, bucket counts and top n-grams). The phone loads a byte copy of `model.json` kept in sync by `apps/android/tools/learned-golden.ts` (`check-parity.mjs` fails when it is stale). Android's Under the hood shows only the score per check; the n-grams never leave memory.
