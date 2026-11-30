# Morning notes (Mon 30 Nov)

## Afternoon: **v1.0.13 (13:28, latest)**, web deployed from 3646259
- Release: https://github.com/Shaharyar16/scamshield/releases/tag/v1.0.13 (all three latest/download links checked by hash).
- **Your P0 is fixed:** weak signs (abhi, jaldi, foran, now, today, bank/app words, verify, a bare OTP/PIN mention, a plain link) never make a warning on their own or together, from the rules or from Nano; the extension also refuses a card without a real risk sign. 150 new safe group/family/uni chats: 0 flagged (49 before). Red-team scams still all at least Check first (171/171).
- "you have won 25 thousand from BISP … Whatsapp us at <number>" is now Scam.
- WhatsApp card is aligned to the bubble by measurement (mock-verified only: please look on real WhatsApp).
- Urdu Explain guard + ad-blocker messages (from 10:55) are now in the extension and Android too.
- README limitations: tested in Chrome; Brave may block notifications and Firestore.
- Cost, by your rule: five "Check first" fixture openers with no ask yet (bank "unusual sign-in" alert, "want to be friends", "bank se bol raha hoon, details confirm karni hain") now read safe. Details in README "Accuracy".

## Shipped overnight: v1.0.10 (04:20), v1.0.11 (06:00) and v1.0.12 (06:15), web deployed
- Release: https://github.com/Shaharyar16/scamshield/releases/tag/v1.0.12. Web: https://scamshield-drgth.web.app
- **v1.0.12:** in Urdu mode, "Explain in detail" asks Gemini to answer in everyday Urdu (still masked). In the extension popup, the WhatsApp lines show only while WhatsApp is open, and each message counts once a day.
- **v1.0.11:** Urdu Nastaliq clipping fixed everywhere (web, extension card/popup/chat-list marker, Android top bar/chips) at normal and large text. The web app is installable (PWA) and /check opens offline.
- **WhatsApp Web, before you open the chat:** unread chats whose preview looks like a scam get a small "Looks like a scam" marker in the chat list.
  - Checked on the laptop only.
  - Built without your probe, using ordered fallbacks. If the real layout doesn't match, it does nothing and the popup says "chat list not recognised".
- **Ask family before you pay** (web, extension card, Android): a masked summary with names and numbers hidden and no links. Phone: share sheet. Laptop: copy + WhatsApp share link. Extension: copy.
- **Scam waves:** "Going around this week" banner (web Check page, extension popup, Android home).
  - Computed from masked community reports.
  - Remote Config `scam_wave_enabled` / `scam_wave_min_reports` / `scam_wave_category` (template v12 is live).
- **Learned check:** evaluation only. It did not beat the rules on our Pakistani sets, so it never changes a verdict; shown on Under the hood. Honest write-up: docs/eval/LEARNED.md.
- **Video script:** now on the Galaxy J7 Prime (Android 8.1). Use the full APK via adb for the SMS shot.
- **Checks:**
  - Gates: core 247, web 151, extension 272, e2e 60/60, Android parity + JVM tests green.
  - Android 1.0.10 installs over 1.0.9 and keeps history (tested on the emulator).
  - 0 real cloud calls tonight.

## REAL-WORLD TEST CHECKLIST

### WhatsApp Web (extension 1.0.13, in Chrome)
1. Download https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip and unzip it over the old folder. In `chrome://extensions`, click **Reload** on ScamShield, then reload the WhatsApp Web tab.
2. **Popup:** check two lines:
   - "WhatsApp Web: chat found · …";
   - "chat list found · N rows" or "chat list not recognised". If not recognised, run probe 1 below and send me the output.
3. **Open chat:** your friend sends an invented scam. A card appears under it.
4. **2nd / 3rd bubble:** two more in a row. Each one gets checked.
5. **Background tab:** switch tabs; your friend sends a scam. A Chrome notification appears, and clicking it brings WhatsApp back.
6. **Unread on open:** close the chat; your friend sends 2 scams; open the chat. Both get cards.
7. **Chat-row marker:** with the chat NOT open (ideally from a number you haven't saved), your friend sends a scam. The row shows "Looks like a scam" before you open it.
8. **Ask family:** on a card, tap **Ask family before you pay**, then paste into any chat. It should be 3 lines with [Person 1] / [Phone 1] and no link.
9. **Popup banner:** "Going around this week: …" shows at the top (from live reports).
10. **Console (F12):** tell me about any "[ScamShield]" warning.

### Lite APK from the phone browser
1. On the phone, open https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android-lite.apk and allow the install. It is a separate app from the full one.
2. Paste: `you just won 10000rs!` / `to collect them tell us the code that has been sent to your whatsapp`. It must say **Scam** (quick check).
3. Tap **Ask family before you pay**. The share sheet opens with the masked summary.
4. Check the home screen banner "Going around this week", then **Try it with a sample scam**, then share a WhatsApp message to ScamShield.

### Full APK via adb (SMS warnings)
- Plug in over USB with USB debugging on and tell me; I run `adb install -r` (it keeps your history).
- Or yourself: `adb install -r scamshield-android.apk`. Then turn on Privacy → "Check incoming text messages" and text the phone an invented scam.

### Gmail probe
Open one email thread in Gmail and paste probe 2 into the DevTools console. Send me the output.

## Probes (structure only: they return no names, numbers or message text)

**1. WhatsApp Web chat list.** Paste into the DevTools console on WhatsApp Web, with some chats visible and at least one unread one:
```js
(() => {
  const side = document.querySelector('#pane-side') || document.querySelector('[aria-label][role="grid"]')?.parentElement;
  const q = (root, sel) => root ? [...root.querySelectorAll(sel)] : [];
  const attrs = el => el ? [...el.attributes].map(a => a.name).filter(n => !['class','style'].includes(n)).sort() : null;
  const roles = q(side, '[role]').reduce((m, el) => { const r = el.getAttribute('role'); m[r] = (m[r] || 0) + 1; return m; }, {});
  const rows = q(side, '[role="row"],[role="listitem"],[role="option"]');
  const isPhone = s => /^\+?[\d\s()-]{7,}$/.test((s || '').trim());
  const out = rows.slice(0, 8).map(r => {
    const labels = q(r, '[aria-label]').map(e => e.getAttribute('aria-label') || '');
    const unread = labels.filter(l => /unread|نہ پڑھ/i.test(l)).map(l => /\d+\s*unread/i.test(l) ? 'N unread…' : 'unread (no count)');
    const titles = q(r, 'span[title]').map(s => s.getAttribute('title'));
    return {
      role: r.getAttribute('role'), attrs: attrs(r), firstChildAttrs: attrs(r.firstElementChild),
      ariaSelected: r.getAttribute('aria-selected'),
      icons: [...new Set(q(r, '[data-icon]').map(i => i.getAttribute('data-icon')))],
      testids: [...new Set(q(r, '[data-testid]').map(e => e.getAttribute('data-testid')))].slice(0, 15),
      unreadLabels: unread,
      unreadBadgeTag: (q(r, '[aria-label]').find(e => /unread|نہ پڑھ/i.test(e.getAttribute('aria-label') || '')) || {}).tagName || null,
      titleCount: titles.length, titleIsPhone: titles.map(isPhone),
      dirAutoSpans: q(r, 'span[dir="auto"]').length, dirLtrSpans: q(r, 'span[dir="ltr"]').length
    };
  });
  return JSON.stringify({ paneSide: !!side, sideAttrs: attrs(side), roles, rowCount: rows.length, docDir: document.documentElement.dir || 'ltr', rows: out });
})()
```

**2. Gmail.** Paste on Gmail with one email thread open:
```js
(() => {
  const main = document.querySelector('[role="main"]');
  const n = s => main ? main.querySelectorAll(s).length : 0;
  return JSON.stringify({
    main: !!main,
    messageId: n('[data-message-id]'), legacyMessageId: n('[data-legacy-message-id]'),
    spanEmail: n('span[email]'), subjectPerm: n('h2[data-thread-perm-id]'), subjectLegacy: n('h2[data-legacy-thread-id]'),
    anyH2: n('h2'), headings: n('[role="heading"]'), listitems: n('[role="listitem"]'),
    a3s: n('div.a3s'), iiGt: n('.ii.gt'), gmailQuote: n('.gmail_quote'),
    accountBtn: !!document.querySelector('a[aria-label*="@"][href*="accounts.google.com"]'),
    accountBtnAlt: !!document.querySelector('[aria-label*="@"][role="button"], a[href*="SignOutOptions"]'),
    ourCard: document.querySelectorAll('[data-scamshield-host], scamshield-card').length
  });
})()
```

## What needs you
- **Done by you (10:37):** App Check 200 on the hosted site, cloud verdict + Explain OK.
- **Fixed 10:55 (web deployed; extension + Android in the final release):**
  - the Urdu Explain answered in Roman Urdu with `account_blocked`. Stricter Urdu prompt + a guard on all 3 surfaces: a mostly-Latin field or one with an id becomes the Urdu category label / the fixed Urdu next step;
  - ad blocker: board, family page and report sheet now end with "An ad blocker may be blocking it. Checking messages still works."; the wave banner stays hidden; /check is unaffected; /judges has the line.
0. **Your ONE real Urdu call:** reload https://scamshield-drgth.web.app/check?lang=ur once or twice (the installed-app cache), check a scam, tap "تفصیل سے سمجھائیں". You should see Urdu script only. If Gemini still answers in Roman Urdu you'll see the fixed Urdu label and next step instead (that is the guard working); tell me which one you got.
1. The checklist above (WhatsApp Web with your friend; the phone).
2. The Urdu review: docs/URDU_REVIEW.md. The PRIORITY section first; it now includes "Ask family" and the scam-wave banner.
3. **Video:** record on the J7 Prime with the full APK; the new shot 6b is the chat-row marker. No real cloud calls from 12:00 PKT unless you ask, so the free quota is fresh.
4. **Revoke after judging:** the App Check debug tokens (README / PROGRESS "Needs human").

## What's left before the freeze (16:00)
- Phase 9 is complete (9.1c Nastaliq audit and 9.5 PWA done too).
- Waiting on your real-world results: I fix whatever they show, then make the final release.
- Nothing new after 14:00. 14:00–16:00: fixes, screenshots, docs accuracy, final release + deploy, full gates.
