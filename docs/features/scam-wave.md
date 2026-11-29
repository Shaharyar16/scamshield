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
- Extension popup: done (2026-11-30). Popup -> SW `scam-wave` -> (cache miss) offscreen `offscreen:wave-rows`: one Firestore read of the 14-day window (createdAt >= now-14d, desc, limit 500), `reportLiteFrom` + `aggregateReports` in the offscreen document; only category counts reach the SW, cached 6 h in `chrome.storage.local["scamWaveCache"]`. `pickScamWave` runs on every open with the current Remote Config, so a console change shows without waiting for the cache. `scam_wave_enabled` false or `community_enabled` false: no read, no banner. A forced `scam_wave_category` shows with no reports (also when the read fails). "Hide this for a week" = `scamWaveDismissKey` in `chrome.storage.local["scamWaveHidden"]`. Dev builds: `popup/index.html?wave=courier_fee[&n=4]`. Files: `apps/extension/src/lib/scamWave.ts`, `src/offscreen/community.ts`, `src/popup/waveBanner.ts`, `popup.ts/.css`; tests `apps/extension/test/scamWave.test.ts` (15, fake Firestore). Verified against the live project in dev Chrome (computed "Fake prize draw" wave from seeded reports): `docs/screenshots/ext-popup-wave.png`, `ext-popup-wave-ur.png`.
- Web: banner on /check (commit 4f9dc6e).
- Android: done (2026-11-30): core `ScamWave.kt` (441-case golden), the Remote Config keys in the in-app defaults, the banner on the Check screen with "See scams this week" and "Hide this for a week" (DataStore), en + ur (`docs/screenshots/android-wave-{en,ur}.png`). Live Firestore reports and a console change are not yet tried on a device.
