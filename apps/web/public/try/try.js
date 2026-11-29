// Practice chat and inbox for trying the ScamShield extension (QA2-P1-06). Invented messages only.
// No network calls, no storage: buttons just add DOM the extension's content scripts can read.
(() => {
  "use strict";
  const page = document.body.dataset.page;
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  // One invented clock for the whole page (QA3-P2-09): the chat list says 10:42 for the last message, so new
  // messages arrive at 10:42, 10:43, ... and the list keeps showing the newest time.
  let minutes = 10 * 60 + 42;
  const now = () => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  const tick = () => {
    const t = now();
    minutes++;
    return t;
  };

  if (page === "chat") {
    const MESSAGES = {
      prize: "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur abhi bheja gaya 6-digit code reply karein. Aaj 6 baje tak. bisp-inaam.site/claim",
      family: "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.",
      wallet: "Aap ka Easypaisa account band ho jayega. Apni verification ke liye 4-digit PIN aur CNIC number is number par bhejein: 0345 0000611",
      links: "Links from the group: wallet-verify-pk.top/update and https://g00gle.com/forms and https://www.google.com/maps",
      share: "Here is the place for Sunday lunch, see you at 1: https://www.google.com/maps",
      ordinary: "Sir, the quiz has been moved to Thursday. Please bring your calculators and the lab manual.",
    };
    const list = () => document.querySelector('#main [role="application"]');
    const scroller = document.getElementById("scroller");
    let seq = 0x100;
    // Chat apps turn web addresses into links. All domains here are invented.
    const linkify = (s) => esc(s).replace(/\b((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:site|top|com|pk|info|click)(?:\/[^\s]*)?)/gi,
      (m) => `<a href="${m.startsWith("http") ? m : "http://" + m}" target="_blank" rel="noopener noreferrer" title="${m}">${m}</a>`);
    const chatRow = document.querySelector('[role="listitem"][aria-selected="true"]');
    // Keep the newest message (and the warning card ScamShield adds under it a moment later) in view.
    let followUntil = 0;
    const toBottom = () => {
      scroller.scrollTop = scroller.scrollHeight;
    };
    new MutationObserver(() => {
      if (Date.now() < followUntil) requestAnimationFrame(toBottom);
    }).observe(list(), { childList: true, subtree: true });
    const add = (text) => {
      const id = `false_923110000482@c.us_3EB0PRAC${(seq++).toString(16).toUpperCase().padStart(4, "0")}`;
      const t = tick();
      const row = document.createElement("div");
      row.setAttribute("role", "row");
      row.innerHTML = `<div tabindex="-1" data-id="${id}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[${t}, 29/11/2026] +92 311 0000482: "><div><span dir="ltr" class="selectable-text copyable-text"><span>${linkify(text)}</span></span></div></div><span class="meta" dir="auto">${t}</span></div></div>`;
      list().appendChild(row);
      if (chatRow) {
        const time = chatRow.querySelector("small");
        if (time) time.textContent = t;
      }
      followUntil = Date.now() + 4000;
      toBottom();
      requestAnimationFrame(toBottom);
    };
    document.querySelector(".try-buttons").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-add]");
      if (b && MESSAGES[b.dataset.add]) add(MESSAGES[b.dataset.add]);
    });
  }

  if (page === "email") {
    const EMAILS = {
      wallet: { subject: "Your wallet account will be blocked", name: "Wallet Support", email: "support@wallet-verify-pk.top", body: "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active." },
      parcel: { subject: "Parcel held at customs", name: "Parcel Delivery", email: "noreply@parcel-delivery-pk.online", body: "Your parcel is held at customs. Pay Rs 1,450 within 24 hours to release it or it will be returned to sender. Pay here: parcel-delivery-pk.online/pay" },
      ordinary: { subject: "Quiz moved to Thursday", name: "Prof. Ahmed", email: "ahmed@university.example", body: "Sir, the quiz has been moved to Thursday. Please bring your calculators and the lab manual." },
    };
    const main = document.querySelector('[role="main"]');
    let seq = 1000;
    const linkify = (s) => esc(s).replace(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:top|online|site|com|pk)(?:\/[^\s]*)?)/gi, (m) => `<a href="http://${m}" target="_blank" rel="noopener noreferrer">${m}</a>`);
    const open = (key) => {
      const m = EMAILS[key];
      const id = seq++;
      main.innerHTML = `<div class="toolbar" role="toolbar" aria-label="Thread actions"><span>Practice inbox</span></div>
        <div class="thread"><h2 data-thread-perm-id="thread-f:practice-${id}" data-legacy-thread-id="practice-${id}">${esc(m.subject)}</h2>
        <div role="list"><div role="listitem" class="msg"><div data-message-id="#msg-f:practice-${id}" data-legacy-message-id="practice-${id}">
          <div class="head"><span class="when">${tick()}</span><h3><span email="${m.email}" name="${esc(m.name)}">${esc(m.name)}</span></h3> <span class="addr">&lt;${m.email}&gt;</span>
          <div class="to">to me</div></div>
          <div class="body"><div dir="ltr">${linkify(m.body)}</div></div>
        </div></div></div></div>`;
    };
    document.querySelector(".try-buttons").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-open]");
      if (b && EMAILS[b.dataset.open]) open(b.dataset.open);
    });
  }
})();
