# Morning notes (Mon 30 Nov, draft; final version at 08:00 PKT)

## Shipped
- **v1.0.9** (released and deployed): https://github.com/Shaharyar16/scamshield/releases/tag/v1.0.9. Lite APK, full APK, extension 1.0.9. Web: https://scamshield-drgth.web.app
- Since v1.0.9, on `main` (not released yet): see "Overnight" below.

## Overnight
- (filled in at 08:00)

## REAL-WORLD TEST CHECKLIST

### WhatsApp Web (extension)
1. Install the newest extension zip (link below), then click **Reload** on ScamShield in `chrome://extensions` and reload the WhatsApp Web tab.
2. **Popup line:** it should say "WhatsApp Web: chat found · …" and "chat list found · N rows" (or "chat list not recognised"; if so, run probe 1 below and paste me the result).
3. **Open chat:** a friend sends an invented scam. A card appears under it.
4. **2nd / 3rd bubble:** the friend sends two more in a row. Each gets checked (follow-on bubbles have no tail icon).
5. **Background tab:** switch to another tab; the friend sends a scam. A Chrome notification appears, and clicking it brings WhatsApp back.
6. **Unread on open:** close the chat; the friend sends 2 scams; open the chat. Both unread ones get cards.
7. **Chat-row marker:** with that chat NOT open, the friend (ideally from a number you have not saved) sends a scam. The chat row shows a small "Looks like a scam — open to see why" marker, and "Checked from the preview".
8. **Console (F12):** tell me about any "ScamShield" warning.

### Lite APK from the phone browser
1. Open https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android-lite.apk on the phone and allow the install.
2. **Try it with a sample scam.**
3. Paste: `you just won 10000rs!` / `to collect them tell us the code that has been sent to your whatsapp`. It must say **Scam** from the quick check.
4. Share a WhatsApp message to ScamShield (long-press, then Share).

### Full APK via adb (SMS warnings)
- Plug the phone in over USB (USB debugging on) and tell me; I run `adb install -r` with the newest full APK.
- Or yourself: `adb install -r scamshield-android.apk`. Then Privacy → "Check incoming text messages" on, and text the phone an invented scam.

### Gmail probe
Open one email thread in Gmail, then paste probe 2 into the DevTools console and send me the output.

## Probes (structure only: no names, numbers or message text)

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

## Needs you
- The real-world checklist above (WhatsApp Web with your friend, phone).
- The Urdu review: docs/URDU_REVIEW.md, the PRIORITY section first.
- Video: recorded on the Galaxy J7 Prime (script updated in docs/SUBMISSION.md). Install the **full** APK via adb for the SMS shot.
