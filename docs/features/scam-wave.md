# Scam-wave alerts (Phase 9.4)

## User story
When one kind of scam is suddenly everywhere (fake courier fees before Eid, fake BISP payments), I want a calm heads-up before the message even reaches me.

## What it is
A small, quiet banner in the app (no push):

> **Going around this week: Courier fee**
> 4 masked reports in the last 7 days. *(the category's one next step)* · See scams this week

- **Web:** top of `/check`, under the page header. Links to `/community`.
- **Extension popup:** under the header.
- **Android:** the home/Check screen.
- **"Hide this for a week"** hides it until the next Monday, keyed by category + local week (`scamWaveDismissKey`). Stored locally.

## How the wave is picked (core `pickScamWave`, packages/core/src/scamWave.ts)
- The input is the same aggregation the "Scams this week" board uses (`aggregateReports` over masked community reports).
- Remote Config:
  - `scam_wave_enabled` (bool, default true) switches it on or off;
  - `scam_wave_min_reports` (number, default 3);
  - `scam_wave_category` (string, default `auto`).
- `auto`: the most-reported category this week, not `other`, with at least `min_reports` reports, and new or rising (this week > last week).
- A category id (e.g. `courier_fee`) forces that wave, for one the team knows about before reports arrive. With no reports, the body says "Many people are getting this kind of message right now."
- Changing a value in the Firebase console changes the banner without a release. This is the judges' Remote Config demo.

## Push (FCM)
Not used. A push would need a server (Cloud Functions, Blaze) to fan out messages, so we stay on the free tier with in-app banners only. Documented in README.

## Privacy
- No new data: only category counts from reports people already chose to share, already masked.
- Nothing about the user's messages is read or sent to compute the banner.

## Acceptance criteria
- The banner shows on all three surfaces in English and Urdu when `pickScamWave` returns a wave, and is hidden when it returns null or when switched off in Remote Config.
- Hide-for-a-week works and survives a reload.
- Keyboard reachable; it never covers the check box.

## Status
- Core + tests: done (7 tests).
- Remote Config template v12 published (`scam_wave_*`).
- Web, extension and Android: pending.
