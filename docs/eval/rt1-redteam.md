# RT1: stage-0 red team (rules only, no model)

**Trigger (P1, a real budget phone with no Gemini Nano):** the rules quick check is all the user sees first, and it said "no obvious warning signs" to:

> you just won 10000rs!
> to collect them tell us the code that has been sent to your whatsapp

Why it was missed: `prize` only knew "you have won" / "has won", `AMOUNT` didn't know "10000rs", and `credential_ask` didn't know "the code that has been sent".

**Now:** `scam` (score 0.60). Signals are `prize` (underline "you just won 10000rs") and the new `whatsapp_code` (underline "tell us the code"). Category `fake_prize`. Next step: "A real prize or payment never asks you for a fee, a code or your CNIC by message."

## Numbers (rules alone, `pnpm --filter @scamshield/core accuracy`)

| Set | Before | After |
|---|---|---|
| Original 120: right direction | 120/120 | 120/120 |
| Original 120: exact label | 113/120 = 94.2% | 113/120 = 94.2% |
| Original 120: safe → scam | 0 | 0 |
| Red team, 171 scams: at least "Check first" | 151/171 (20 called safe) | **171/171** |
| Red team, 171 scams: called "Scam" | 53 | 70 |
| Red team, 100 safes: "Check first" | 23 | 10 |
| Red team, 100 safes: called "Scam" | 0 | 0 |

The red team was written in the same session as the rule changes, so these numbers are optimistic. A 16-message hold-out I wrote after tuning found four more gaps, and all four are fixed:
- "bhej do" with a space;
- "don't share ur otp";
- "you won 2nd place";
- "code snippet on whatsapp".

**Tricky safes that stay at "Check first"** (acceptable, and never "Scam"):
- `rt-n053`, `rt-n054`: a family member asks for an OTP from the family's own phone ("ammi daraz ka otp aya hoga, bata dein"). This is the same text as the WhatsApp-theft scam. "Don't send codes yet, check with the person" is the right advice here.
- `rt-n013`, `rt-n095`: an OTP to share with the delivery rider. This is the older `credential_ask` on "OTP"; `whatsapp_code` does not fire.
- `rt-n082`: "your verification code is 0000. it expires in 10 minutes. do not share it." The older `credential_ask` + urgency outweigh the safety notice.
- `rt-n070`: a "passcode" in a zoom invite (older `credential_ask`).
- `rt-n018`, `rt-n060`: family money in a known context ("500 rs bhej de", "10 hazar bhej diye").
- `rt-n064`: "ali won rs 500 in the cricket bet". Only I/we/he/she/they before "won" are excluded, not names.
- `rt-n065`: "the winner of the art competition".
