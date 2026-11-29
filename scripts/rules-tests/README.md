# Firestore rules test cases

Cases for `firestore.rules`. All 99 passed against the local Firestore emulator on 2026-11-29 with `@firebase/rules-unit-testing`. The harness lived in a scratch folder and is not checked in. To rerun them, put a `test.mjs` built from the table below next to a copy of `firestore.rules` and a `firebase.json` with `{"firestore":{"rules":"firestore.rules"},"emulators":{"firestore":{"port":8181}}}`, then run:

```
firebase emulators:exec --only firestore --project demo-ss "node test.mjs"
```

Auth contexts: `anon(uid)` = `{ firebase: { sign_in_provider: "anonymous" } }`, `google(uid)` = `{ firebase: { sign_in_provider: "google.com" } }`. Timestamps written as `createdAt` use `serverTimestamp()`.

## reports/{id}

| Case | Expect |
|---|---|
| Valid masked text with `[PERSON_1]`, `[PHONE_1]`, `Rs 50,000`, `Rs 500`, `[link: bisp-inaam.site/…]` | allow |
| All placeholders `[PHONE_1] [PERSON_2] [CNIC_1] [ACCOUNT_1] [CARD_1] [EMAIL_1] [IBAN_1] [link: domain.tld]` + `Rs 25,000` | allow |
| Multiline text, no numbers | allow |
| 500 chars | allow |
| `send to 03000000771` | deny |
| `call 0321 000-0917 now` (spaces/dash) | deny |
| `acct 0110.2233.4455` (dots) | deny |
| `card 4111 1111 1111 1111` | deny |
| `hello\n03210000917` (number after newline) | deny |
| Urdu/Arabic-Indic digits `۰۳۲۱۰۰۰۰۹۱۷` | deny |
| `ali.khan@example.com`, `hi\nali@x.pk` | deny |
| empty text, 501 chars | deny |
| extra key `name`, missing `language`, `language: "fr"`, `site: "telegram"`, `category: "none"` | deny |
| client-set `createdAt`, `uid` of someone else, unauthenticated create | deny |
| `get` signed out | allow |
| Community query `where(createdAt >= 14d) orderBy(createdAt desc) limit(500)` signed out | allow |
| `list` with no limit, `limit(501)` | deny |
| update, delete | deny |

## families/{familyId}

| Case | Expect |
|---|---|
| Create by an anonymous user | deny |
| Create with `members: [me, other]`, `ownerUid` of another user, name of 41 chars, `lastJoinCode` set, extra field, label for another uid | deny |
| Create by a Google user, `members: [me]`, `labels: {}` | allow |
| `where("members","array-contains",me) limit(1)` | allow |
| Non-member `get` | deny |
| Join: wrong code, expired code, other family's code, label of 31 chars, no label | deny |
| Join adding two uids, join + rename, join + writing another member's label | deny |
| Join with a valid code (and a second device with the same code) | allow |
| Member removes another member, renames, edits own label, changes `ownerUid` | deny |
| Owner renames | allow; 41 chars deny |
| Owner removes a member but leaves their label, adds a member, edits a label, sets `lastJoinCode` | deny |
| Owner removes a member + their label | allow |
| Owner leaves | deny |
| Member leaves (removes own uid + own label) | allow |
| Delete (any user) | deny |

## joinCodes/{code}

| Case | Expect |
|---|---|
| `expiresAt` +25 h or in the past, id with `I`/`1`, wrong `familyName`, created by a non-member, spoofed `createdBy`, extra field | deny |
| Valid code by a member, `expiresAt` +23 h | allow |
| Overwrite an existing code (update) | deny |
| `get` by any signed-in user | allow; signed out deny |
| `list` | deny |
| Delete by a non-creator | deny; by the creator allow |

## families/{familyId}/alerts/{alertId}

| Case | Expect |
|---|---|
| Valid alert from a member whose `deviceLabel` equals `labels[uid]`, `caughtAt` 1 min ago | allow |
| `caughtAt: serverTimestamp()` | allow |
| Extra field `text`, snippet `Send to 03210000917`, snippet 121 chars, `site: "sms"`, missing `action` | deny |
| Non-member, spoofed `uid`, `deviceLabel` of another device, member without a label (guardian) | deny |
| `caughtAt` 5 min in the future or 25 h old, client-set `createdAt` | deny |
| update, delete | deny |
| Guardian reads `orderBy(createdAt desc) limit(50)` | allow; non-member deny |
| Removed or departed member writes or reads alerts | deny |

## Other

| Case | Expect |
|---|---|
| Any other collection (e.g. `users/{uid}`) | deny |
