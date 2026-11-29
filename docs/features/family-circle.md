# Feature: Family circle (`/family`)

Tier 3. Owners: `web-builder` (`/family` page, web alert sender), `extension-builder` (join on the protected laptop, alert sender in the offscreen document). Rules change needed (see section 4; author with the `firebase:firestore-rules-author` agent). No design file: compose from `docs/design/05-popup.html`, `08-privacy.html` and `base.css`.

## 1. User story

As a son or daughter, I want to link my mother's laptop to my ScamShield, so that when ScamShield catches a scam on her laptop I see a short, masked alert ("Ammi's laptop blocked a fake prize message at 10:42") and can call her. As the parent, I want to know exactly what is shared (only the type of scam, a masked snippet, the time and the laptop's name, never my chats) and to be able to stop it any time.

Roles:
- **Guardian**: signs in with Google on the web app, creates the family, shares a code, watches the dashboard.
- **Protected laptop**: the extension (or the web app) on the relative's laptop. Stays on Anonymous Auth (no Google account needed), joins with the code, sends alerts only after explicit consent.

## 2. Flow and UI states

Guardian, web `/family`:

| State | Copy |
|---|---|
| Signed out (anonymous) | H1 "Family circle". Sub: "Get a gentle alert when ScamShield catches a scam on a family member's laptop. You'll see the type of scam and a masked snippet, never their chats." Primary "Sign in with Google". Secondary link "I have a code from my family" (opens the join flow below for this browser). |
| Sign-in failed / closed | "Sign-in didn't finish. Try again when you're ready." |
| Signed in, no family | Field "Name your family circle" (placeholder "For example, Khan family", max 40). Button "Create family circle". |
| Family, no devices yet | Card "Link a laptop". Steps: "1. On their laptop, install the ScamShield extension." "2. Open ScamShield and choose Join a family circle." "3. Type this code:" then the code large in Bitter, e.g. `K7Q-4MP`. Line: "The code works for 24 hours." Buttons "Copy code", "Make a new code". |
| Dashboard, no alerts | Members list. Empty state: "No scams caught yet. When ScamShield catches one on a linked laptop, it shows up here straight away." |
| Dashboard with alerts | Newest first. Each row: headline "{label} blocked {category phrase} at {time}" (e.g. "Ammi's laptop blocked a fake prize message at 10:42"); masked snippet below; meta line with site ("WhatsApp Web") and provenance tag ("Checked on Ammi's laptop" green, or "Cloud, masked" blue). Under the newest alert: "What you can do: give them a call, check they didn't reply or send money, and remind them never to share codes." |
| New alert arrives (realtime) | Row is inserted at the top with a 1 s `--red-wash` background fade (none under reduced motion). Live region: "New alert: Ammi's laptop blocked a fake prize message at 10:42." |
| Offline | Banner (amber, like the popup): "You're offline. New alerts will appear when you're back online." |
| Permission error | "We couldn't load your family circle. You may have been removed from it." Button "Back to family circle". |
| Remove a laptop | Row action "Remove". Confirm: "Remove Ammi's laptop? It will stop sending alerts to this family circle." Buttons "Remove laptop", "Keep it". |

Protected laptop (extension welcome tab `#family`, reached from popup row "Family circle: Not linked / Link"; same flow in web `/family` "I have a code"):

| State | Copy |
|---|---|
| Enter code | H2 "Join a family circle". "Type the code your family member gave you." Input (6 letters/digits, dash optional). Button "Continue". |
| Bad / expired code | "That code didn't work. Check it with your family member, or ask them for a new one." |
| Consent | H2 "Join {familyName}?" Text: "When ScamShield catches a scam on this laptop, your family will see:" list "The type of scam", "A short snippet with names and numbers hidden", "The time", "This laptop's name". Then "They will never see your chats, your contacts or messages that aren't scams." Example preview: "Ammi's laptop blocked a fake prize message at 10:42" + masked snippet "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…". Field "What should your family call this laptop?" (placeholder "For example, Ammi's laptop", max 30). Buttons "Join and send alerts", "Not now". |
| Joined | "This laptop is now in the {familyName} circle." Popup row becomes "Family circle: Sending alerts" with toggle. |
| Alerts paused | Toggle off: popup row "Family circle: Paused". Nothing is sent while paused (no queueing). |
| Leave | Popup link "Leave family circle". Confirm "Leave {familyName}? Your family will stop getting alerts from this laptop." Buttons "Leave", "Stay". |

## 3. UI spec

- Dashboard at 1280px: grid `1fr 380px`, gap 40px, page padding like `/privacy` (`40px 96px`). Left: alerts list (surface cards, 1px `--line`, radius 12px, padding 18px 20px). Right: "Linked laptops" card (rows like popup `.site`: label + "Linked {date}", "Remove" ghost `.btn.sm`) and the code card.
- The newest alert carries a `.stamp.mini` "Scam"; older rows use `.tag.red` "Scam" (one loud element per screen).
- Masked snippet: `--sunk` box, 15px, placeholders rendered as `.mask` chips (`[PERSON_1]` shows "Person 1"; `[PHONE_1]` "Phone 1"; `[link: x.top/…]` shows the domain as text, never a link).
- Join code: Bitter 800, 40px, `letter-spacing:.12em`, monospace digits not needed. "Copy code" uses the Clipboard API; success text "Copied".
- 375px: one column; linked-laptops card moves above the alerts list; buttons full width.
- Consent screen: max-width 560px, plain list with green check icons (as popup first-run list).
- A11y: alerts list is `<ol aria-label="Alerts">`; time is a `<time datetime>`; live region `aria-live="polite"` for new alerts; all dialogs are `<dialog>` with focus trapped and returned; sign-in button labelled "Sign in with Google".
- Reduced motion: no highlight fade, no scroll animation.

## 4. Data and API contracts

**Auth decision:** on the web, upgrade the existing anonymous user with `linkWithPopup(auth.currentUser, new GoogleAuthProvider())` so the uid (and any shared reports) is kept. On `auth/credential-already-in-use`, use `GoogleAuthProvider.credentialFromError(e)` and `signInWithCredential(auth, cred)` (uid switches to the existing Google user; local IndexedDB history is unaffected). Protected laptops stay anonymous. The extension never uses popups (not available in the offscreen document).

Firestore shapes:
```
joinCodes/{code}            // code: 6 chars from "ABCDEFGHJKMNPQRSTUVWXYZ23456789", stored without dash
  { familyId: string, familyName: string, createdBy: uid, expiresAt: Timestamp (<= now + 24h) }
families/{familyId}
  { name: string<=40, ownerUid: uid, members: uid[] (<=10), labels: { [uid]: string<=30 },
    createdAt: Timestamp, lastJoinCode?: string }
families/{familyId}/alerts/{autoId}
  { category: one of the 9 validCategory values, maskedSnippet: string<=120, deviceLabel: string<=30,
    site: "whatsapp"|"gmail"|"web", action: "blocked"|"flagged", source: "rules"|"on-device"|"cloud",
    uid: auth.uid, caughtAt: Timestamp (client clock; differs from createdAt only for queued alerts),
    createdAt: serverTimestamp() }
```

Queries:
- Guardian's family: `query(collection(db,"families"), where("members","array-contains",uid), limit(1))` (allowed: rule depends on `members`).
- Alerts: `onSnapshot(query(collection(db,"families",fid,"alerts"), orderBy("createdAt","desc"), limit(50)))`. Single-field index (automatic).
- Join: `getDoc(doc(db,"joinCodes",code))`, then `updateDoc(doc(db,"families",familyId), { members: arrayUnion(uid), ["labels."+uid]: label, lastJoinCode: code })`.

Functions (web `apps/web/src/lib/family.ts`; extension `apps/extension/src/offscreen/family.ts`, both thin over a shared pure builder in core):
```ts
// packages/core/src/family.ts (pure)
export function buildFamilyAlert(message: string, result: CheckResult, names: string[], ctx: { site: "whatsapp"|"gmail"|"web"; deviceLabel: string })
  : { category: ScamCategory; maskedSnippet: string; deviceLabel: string; site: string; action: "blocked"|"flagged"; source: Source } | null;
// null unless result.verdict === "scam". maskedSnippet = redact(message, names).masked, cut to <=120 chars on a word boundary + "…";
// throws PrivacyViolation if containsPii(snippet, map) or /[0-9]{7,}/ matches.
export function alertHeadline(label: string, category: ScamCategory, action: "blocked"|"flagged", time: string): string;
export const CATEGORY_PHRASE: Record<ScamCategory, string>; // fake_prize "a fake prize message", account_blocked 'a fake "account blocked" message',
// family_emergency "a fake family emergency message", courier_fee "a fake courier fee message", fake_job "a fake job offer",
// fake_payment "a fake payment screenshot", investment "a fake investment offer", phishing_link "a dangerous link", other "a scam message"
```
`action` is `"blocked"` for extension (links disabled + warning shown), `"flagged"` for web `/check`. The headline time uses `caughtAt`. Time format in the viewer's locale: "at 10:42" today, "yesterday at 10:42", otherwise "on 27 Nov at 10:42".

Extension message flow: the offscreen document already holds the raw text and `names` after `checkMessage`; it calls `buildFamilyAlert` there (so only the masked alert ever leaves it) and writes to Firestore. Content scripts never touch Firestore. Offscreen pages likely only get `chrome.runtime`, so `chrome.storage` work happens in the service worker: offscreen → SW `{ type: "family-alert-built", alert }` for throttling/queueing, SW → offscreen `{ type: "family-alert-send", alert }` to write; SW → offscreen `{ type: "family-join", code, deviceLabel }` → `{ ok: true, familyId, familyName } | { ok: false, error: "bad_code" | "expired" | "denied" | "offline" }`. Throttle (in SW): max 1 alert per category per 10 minutes and 20 per day per device; dedupe by message hash. Offline: SW queues in `chrome.storage.local["familyAlertQueue"]` (max 20, masked alerts only, drop items older than 24 h), flushes on reconnect.

Local state:
- Extension `chrome.storage.local["family"] = { familyId, familyName, deviceLabel, joinedAt, alertsEnabled }`, `["familyAlertLog"]` (timestamps per category for throttling).
- Web `localStorage["scamshield.family.v1"] = { familyId, role: "guardian"|"device", deviceLabel?, alertsEnabled? }`.

**Rules change needed (current `firestore.rules` blocks the join flow):**
1. A joiner is not in `members`, so `update` is denied and `read` is denied, so the code can't be looked up on the family doc. Add `joinCodes/{code}`: `allow get: if signedIn()` (no `list`); `allow create: if signedIn() && createdBy == uid && uid in get(families/$(familyId)).data.members && expiresAt <= request.time + duration.value(24,'h') && keys().hasOnly([...])`; `allow delete: if resource.data.createdBy == uid`; no update.
2. Split `families` `update`: (a) self-join: `!(uid in resource.data.members)` and `affectedKeys().hasOnly(['members','labels','lastJoinCode'])` and `members == resource.data.members.concat([uid])` (or set-equality + size+1) and only `labels[uid]` added, and `get(joinCodes/$(request.resource.data.lastJoinCode)).data.familyId == familyId` and its `expiresAt > request.time`; (b) member leaves (removes only self); (c) owner (`ownerUid`) renames or removes members. Today any member can rewrite the whole doc.
3. `families` `create`: also require `ownerUid == uid`, `members == [uid]`, and `request.auth.token.firebase.sign_in_provider == 'google.com'`.
4. `alerts` `create`: add `keys().hasOnly(['category','maskedSnippet','deviceLabel','site','action','source','uid','caughtAt','createdAt'])`, `caughtAt is timestamp && caughtAt <= request.time && caughtAt > request.time - duration.value(24,'h')`, `uid == request.auth.uid`, `maskedSnippet.size() <= 120`, `deviceLabel is string && size() <= 30 && looksMasked(deviceLabel)`, `site in [...]`. Today extra fields (e.g. full text) would be accepted.

## 5. Privacy notes

- Alerts carry only category, a masked snippet (≤ 120 chars, names/numbers/link paths removed by `redact` with on-device `names`), time, laptop label, site and source. Never full text, never safe/suspicious messages, never sender identity or chat names.
- The snippet is built where the raw text already is (offscreen document / web page), checked with `containsPii` and a 7-digit guard before the write; Firestore rules reject long digit runs as a second line.
- Opt-in on the protected laptop with a consent screen; pause and leave are one click; paused means nothing is sent or queued.
- Join codes expire in 24 h, can't be listed, and are deleted when a new one is made.

## 6. Acceptance criteria

1. An anonymous web user can sign in with Google; the uid is unchanged after `linkWithPopup` (or the credential-in-use path signs in successfully).
2. A Google user can create a family and gets a 6-character code valid for 24 h; "Make a new code" deletes the old one.
3. A second browser profile (anonymous) can join with the code after the rules change; a wrong or expired code shows the error copy.
4. A scam detected on the protected laptop (extension on WhatsApp Web, or web `/check`) appears on the guardian dashboard within 5 s without reload.
5. Safe and suspicious verdicts never create alerts; a paused device creates none.
6. The alert headline matches "{label} blocked {phrase} at {time}" and the snippet shows placeholders as chips.
7. Removing a laptop or leaving stops further alerts (writes are denied by rules).
8. All states in section 2 render at 1280px and 375px; keyboard and screen reader flows work.

## 7. Test cases

- Unit (`packages/core/test/family.test.ts`): `buildFamilyAlert` on fixture `s04` returns `category: "family_emergency"` and a snippet without "Bilal", "0321 0000917", "0110 2233 4455"; on `n04` (safe) returns null; snippet ≤ 120 chars; `alertHeadline("Ammi's laptop","fake_prize","blocked","at 10:42")` equals "Ammi's laptop blocked a fake prize message at 10:42".
- **Privacy (unit):** for every scam fixture with `pii`, the returned object's JSON contains none of the `pii` strings and has exactly the allowed keys.
- Rules (emulator, `firestore.rules` tests): non-member self-join with valid code allowed; with wrong/expired code denied; joiner adding a second uid denied; member removing another member denied (owner allowed); alert with extra `text` field denied; alert with `maskedSnippet` containing `03210000917` denied; alert from a non-member denied; `list` on `joinCodes` denied.
- E2E (two Chrome profiles + DevTools MCP): guardian creates family, device joins via extension welcome tab, paste fixture `s02` into a WhatsApp test chat (or web `/check` on the device), dashboard updates live. Screenshots `family-signed-out.png`, `family-code.png`, `family-dashboard.png`, `family-dashboard-375.png`, `family-join-consent.png`.

## 8. Status

Core done 2026-11-29 (`packages/core/src/family.ts`, tests `test/family.test.ts`): `buildFamilyAlert(message, result, names, ctx)` (uses `maskText`, so locally detected names are masked too; `ctx.action` defaults to `blocked` for whatsapp/gmail, `flagged` for web; throws `PrivacyViolation` if the snippet fails `containsPii` or `looksMaskedForUpload(snippet, 120)`, and `TypeError` for a bad label or site), `ALERT_DOC_KEYS`, `isValidDeviceLabel`, `alertHeadline`, `alertTimePhrase(caughtAtMs, nowMs, tzOffsetMinutes)` ("at 10:42" / "yesterday at 10:42" / "on 27 Nov at 10:42"), `CATEGORY_PHRASE`, `generateJoinCode` (rules alphabet, uniform), `normalizeJoinCode`, `formatJoinCode`. The app adds `uid`, `caughtAt` and `createdAt`. The deployed `firestore.rules` already contains the joinCodes / family update / alert key rules. Web part not started.

**Extension done 2026-11-29 (extension-builder): join on the protected laptop + masked alert sender.**
- Files: `apps/extension/src/offscreen/family.ts` (Firestore: lookup, self-join via `updateDoc` with `arrayUnion(uid)`, `labels.<uid>`, `lastJoinCode`; leave via `arrayRemove` + `deleteField`; `addDoc` alerts with exactly `ALERT_DOC_KEYS`, `caughtAt` client time, `createdAt` `serverTimestamp()`), `src/lib/family.ts` (state + throttle: 1 per category per 10 min, 20 per day, never twice for one message; offline queue of max 20, dropped after 24 h), SW routes in `src/background/handler.ts`, offscreen `buildFamilyAlert` next to the raw text in `src/offscreen/handler.ts` (the alert rides back with the verdict and the SW strips it before the content script sees it).
- UI: welcome tab `#family` (code, bad / expired code, consent with the exact list + example + "What should your family call this laptop?", joined); popup row "Family circle: Not linked / Link", "Sending alerts" / "Paused" toggle, "Leave family circle" confirm (Leave / Stay).
- Verified against the deployed rules with a temporary test family + join code created by admin (deleted afterwards): wrong code gave `bad_code`; a phone number as the label gave `bad_label`; the join was allowed (uid appended, label set, `lastJoinCode`); a real on-device scam check wrote one alert with the 9 allowed keys and a masked snippet; leaving was allowed and removed the uid and label.
- Tests: `apps/extension/test/config-family.test.ts` (throttle, queue, masked s04 alert without Bilal or numbers, alert stripped from the content-script response, paused sends no context, offline queue then flush, join stores state).
- Screenshots: `ext-welcome-family-{code,bad-code,consent}.png`, `ext-popup-family-settings.png`.
- **Needs human / web dependency:** a guardian family and join code come from the web `/family` page (Google sign-in), which isn't built yet; then an end-to-end run with two profiles.
Notes: blocked on the rules change in section 4 (report to orchestrator before building). Google sign-in popup needs `scamshield-drgth.web.app` and `localhost` in Auth authorized domains (localhost is default; check hosted domain after deploy).

**Web page done 2026-11-29 (web-builder), against the deployed rules:** `apps/web/src/pages/FamilyPage.tsx`, `pages/family/{FamilyViews.tsx, useFamily.ts, FamilyPreview.tsx (dev only, lazy), family.css}`, `apps/web/src/lib/familyDocs.ts` (pure builders + view logic, + `familyDocs.test.ts`, 12 tests), `apps/web/src/lib/family.ts` (Auth + Firestore wrappers).
- Builders mirror each rules transition and the tests apply them like Firestore does and check the rules' conditions: create (`ownerUid == uid`, `members == [uid]`, empty labels, serverTimestamp), join code (4 keys, expires in 23 h 50 min to absorb clock skew, created in the same batch as the family so `getAfter` sees it), self-join (one `updateDoc`: `arrayUnion(uid)` + `labels.<uid>` + `lastJoinCode`), owner remove / self-leave (`arrayRemove` + `deleteField` on the label), alert (exactly `ALERT_DOC_KEYS`, `caughtAt` = now − 2 s for skew, snippet re-checked with `looksMaskedForUpload`).
- Auth: `linkWithPopup(anonymous, GoogleAuthProvider)`; on `auth/credential-already-in-use` → `GoogleAuthProvider.credentialFromError` + `signInWithCredential` (checked against firebase.google.com/docs/auth/web/account-linking). Sign out returns to an anonymous session.
- Live: auth watch, `families where members array-contains uid limit 1`, guardian `alerts orderBy createdAt desc limit 50` with new-alert highlight + live region, offline banner, permission error state, remove/leave dialogs, pause toggle (localStorage). Verified live in Chrome: anonymous user → signed-out view (query allowed, no errors); join with a non-existent code → exact error copy via a real `getDoc`.
- `sendFamilyAlert(message, out, site)` in `lib/family.ts` is ready for /check (no-op unless this browser is a linked, unpaused laptop and the verdict is scam; never throws). **Not wired into /check yet** (owned by the /check agent).
- Dev only: `/family?preview=signed-out|signin-failed|create|code|dashboard|empty|offline|remove|join|bad-code|consent|joined|paused|error` renders every state with invented data. Screenshots: `family-signed-out.png` (live), `family-dashboard.png`, `family-join.png`, `family-join-consent.png`, `family-mobile-390.png`.
- **Needs human:** (1) complete a real Google sign-in → create family → join from a second profile → alert end to end (popups can't be completed unattended); (2) confirm Google is enabled as a sign-in provider and that `scamshield-drgth.web.app` is in Auth authorized domains (no tool here can read Auth settings; localhost is on by default).
- Deviations: "Linked laptops" rows show the label without a "Linked {date}" (the family doc stores no per-member join date). A guardian whose browser lost the current code sees "Make a new code" (codes can't be listed); the previous code just expires.
