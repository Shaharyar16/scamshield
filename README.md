# ScamShield

**Know it's a scam before you reply.** ScamShield checks your WhatsApp Web and Gmail messages for scams **on your own laptop** with Gemini Nano. When a message needs a deeper look, names, numbers and account details are masked on-device first, and only then does cloud Gemini give a second opinion. Your chats never leave your device.

Built for Google's **#BuildHybridAI 2026** with **Firebase AI Logic hybrid inference** (Web/Chrome).

> Hosted demo: **https://scamshield-drgth.web.app** · Demo video: _coming soon_

## Why

Fake prize draws, "your account will be blocked" threats, relatives on a "new number" asking for money, fake courier fees and edited payment screenshots hit millions of people every week, often older relatives. Cloud scam filters would have to read every private chat. ScamShield doesn't: the private part happens on the device.

## How Firebase AI Logic hybrid inference is used

| Stage | Where | Firebase AI Logic |
|---|---|---|
| 0. Quick look | Plain code | — |
| 1. Verdict | Gemini Nano on-device (Chrome Prompt API), cloud fallback | `getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, ... })` with structured JSON output |
| 2. Second opinion | Cloud Gemini, masked input only | `getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, ... })` |

Privacy invariant: no unmasked text can reach a code path that may run in the cloud. See `packages/core/src/router.ts` and its tests.

_(Full feature list, architecture diagram, setup and testing instructions are completed during the build — see docs/PLAN.md.)_

## Project layout

```
packages/core     detection engine (heuristics, masking, prompts, schemas, hybrid router) + tests
apps/web          React web app (hosted on Firebase Hosting)
apps/extension    Chrome MV3 extension (WhatsApp Web, Gmail)
docs/             plan, progress log, design references, screenshots
```

## License

Copyright 2026 Shaharyar Zia

Licensed under the [Apache License, Version 2.0](LICENSE).
