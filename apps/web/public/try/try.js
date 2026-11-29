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
    // A message that arrives in a chat that is NOT open: it shows only as the chat list's preview (2a).
    const LIST_MESSAGES = {
      courier: { chat: "c736", text: "Aap ka parcel customs par ruka hua hai. Rs 1,450 fee 2 ghante mein jama karein warna parcel wapas chala jayega. Pay here: parcel-delivery-pk.top/pay" },
    };
    const list = () => document.querySelector('#main [role="application"]');
    const scroller = () => document.querySelector("#main .scroll");
    let seq = 0x100;
    // DOM format: WhatsApp Web's current one by default (bare data-id; a [data-icon="tail-in"/"tail-out"] on the
    // first bubble of each group only; chat list in #pane-side as role="grid" / role="row"), or the older one with
    // ?dom=legacy ("false_/true_" data-id prefix; chat list as role="list" / role="listitem" in #side).
    const MODE = new URLSearchParams(location.search).get("dom") === "legacy" ? "legacy" : "new";
    document.documentElement.setAttribute("data-chat-dom", MODE);
    const sideList = document.querySelector('#side [role="list"]');
    if (MODE === "new" && sideList) {
      const pane = document.createElement("div");
      pane.id = "pane-side";
      sideList.replaceWith(pane);
      pane.appendChild(sideList);
      sideList.setAttribute("role", "grid");
      sideList.querySelectorAll('[role="listitem"]').forEach((r) => r.setAttribute("role", "row"));
    }
    const rowRole = MODE === "new" ? "row" : "listitem";
    /** Invented chats. Only these open when their row is clicked. */
    const CHATS = {
      c482: { number: "+92 311 0000482", jid: "923110000482", main: document.getElementById("main"), unread: [] },
      c736: { number: "+92 300 0000736", jid: "923000000736", main: null, unread: [] },
    };
    let current = "c482";
    const TAIL = (side) => `<span data-icon="tail-${side}" class="tail" aria-hidden="true"><svg viewBox="0 0 8 13" width="8" height="13"><path d="M5.2 1H8v11.2L1.5 3.4C.9 2.6 1.4 1 2.6 1z" fill="currentColor"/></svg></span>`;
    const sideOfRow = (r) => (r && r.getAttribute("role") === "row" && r.querySelector("[data-id]") ? (r.classList.contains("row-out") ? "out" : "in") : null);
    /** Puts a row into the current format (row-in/row-out are for try.css only; the extension never reads classes). */
    const format = (row) => {
      const msg = row.querySelector("[data-id]");
      if (!msg) return;
      const id = msg.getAttribute("data-id");
      const side = row.classList.contains("row-out") ? "out" : row.classList.contains("row-in") ? "in" : id.startsWith("true_") ? "out" : "in";
      row.classList.add(side === "out" ? "row-out" : "row-in");
      if (MODE === "legacy") return;
      msg.setAttribute("data-id", id.replace(/^(?:true|false)_[^_]*_/, ""));
      // A tail only on the first bubble of a group: the row before is not a message on the same side.
      if (sideOfRow(row.previousElementSibling) !== side && !msg.querySelector("[data-icon]")) msg.insertAdjacentHTML("afterbegin", TAIL(side));
    };
    list().querySelectorAll('[role="row"]').forEach(format);
    // Chat apps turn web addresses into links. All domains here are invented.
    const linkify = (s) => esc(s).replace(/\b((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:site|top|com|pk|info|click)(?:\/[^\s]*)?)/gi,
      (m) => `<a href="${m.startsWith("http") ? m : "http://" + m}" target="_blank" rel="noopener noreferrer" title="${m}">${m}</a>`);
    const rowFor = (key) => document.querySelector(`#side [data-chat="${key}"]`);
    // Keep the newest message (and the warning card ScamShield adds under it a moment later) in view.
    let followUntil = 0;
    const toBottom = () => {
      const sc = scroller();
      if (sc) sc.scrollTop = sc.scrollHeight;
    };
    new MutationObserver(() => {
      if (Date.now() < followUntil) requestAnimationFrame(toBottom);
    }).observe(document.querySelector(".app"), { childList: true, subtree: true });
    /** One incoming message row for `chat`, in the current format. */
    const incomingRow = (chat, text, t) => {
      const id = `${MODE === "legacy" ? `false_${chat.jid}@c.us_` : ""}3EB0PRAC${(seq++).toString(16).toUpperCase().padStart(4, "0")}`;
      const row = document.createElement("div");
      row.setAttribute("role", "row");
      row.className = "row-in";
      row.innerHTML = `<div tabindex="-1" data-id="${id}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[${t}, 29/11/2026] ${chat.number}: "><div><span dir="ltr" class="selectable-text copyable-text"><span>${linkify(text)}</span></span></div></div><span class="meta" dir="auto">${t}</span></div></div>`;
      return row;
    };
    const add = (text) => {
      const chat = CHATS[current];
      const t = tick();
      const row = incomingRow(chat, text, t);
      list().appendChild(row);
      format(row);
      const time = rowFor(current)?.querySelector("small");
      if (time) time.textContent = t;
      followUntil = Date.now() + 4000;
      toBottom();
      requestAnimationFrame(toBottom);
    };
    const unreadLabel = (n) => `${n} unread message${n === 1 ? "" : "s"}`;
    /** A message arrives in a chat that isn't open: its row moves to the top with the preview and an unread badge. */
    const arriveInList = (m) => {
      if (m.chat === current) return add(m.text);
      const chat = CHATS[m.chat];
      const t = tick();
      chat.unread.push({ text: m.text, t });
      let row = rowFor(m.chat);
      if (!row) {
        row = document.createElement("div");
        row.setAttribute("role", rowRole);
        row.setAttribute("data-chat", m.chat);
        row.tabIndex = -1;
        row.innerHTML = `<div class="av">+92</div><div class="cell"><div class="l1"><span dir="auto" title="${chat.number}">${chat.number}</span><small></small></div><div class="l2"><span class="sub" dir="ltr"></span></div></div>`;
      }
      rowFor("c482").parentElement.prepend(row);
      row.querySelector("small").textContent = t;
      const sub = row.querySelector(".sub");
      sub.textContent = m.text;
      sub.setAttribute("title", m.text);
      let badge = row.querySelector(".badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "badge";
        row.querySelector(".l2").appendChild(badge);
      }
      badge.textContent = String(chat.unread.length);
      badge.setAttribute("aria-label", unreadLabel(chat.unread.length));
    };
    /** The open chat panel for `key`: WhatsApp replaces #main when you switch chats. */
    const buildMain = (key) => {
      const chat = CHATS[key];
      const main = document.createElement("div");
      main.id = "main";
      main.innerHTML = `<header><div class="av">+92</div><div><b>${chat.number}</b><span>Not in your contacts · practice chat</span></div></header>
        <div class="scroll"><div role="application" aria-label="Message list"><span class="day">Today</span></div></div>
        <footer><div>Practice chat: you can’t type here</div></footer>`;
      return main;
    };
    const openChat = (key) => {
      const chat = CHATS[key];
      if (!chat || key === current) return;
      const old = document.getElementById("main");
      CHATS[current].main = old;
      const main = chat.main ?? buildMain(key);
      chat.main = main;
      old.replaceWith(main);
      const app = list();
      if (chat.unread.length) {
        const divider = document.createElement("div");
        divider.setAttribute("role", "row");
        divider.innerHTML = `<span class="unread-divider">${unreadLabel(chat.unread.length)}</span>`;
        app.appendChild(divider);
        for (const u of chat.unread) {
          const row = incomingRow(chat, u.text, u.t);
          app.appendChild(row);
          format(row);
        }
        chat.unread = [];
      }
      document.querySelectorAll("#side [data-chat]").forEach((r) => {
        const on = r.getAttribute("data-chat") === key;
        r.setAttribute("aria-selected", on ? "true" : "false");
        r.tabIndex = on ? 0 : -1;
      });
      rowFor(key)?.querySelector(".badge")?.remove();
      current = key;
      followUntil = Date.now() + 2000;
      toBottom();
    };
    const side = document.getElementById("side");
    side.addEventListener("click", (e) => {
      const r = e.target.closest("[data-chat]");
      if (r) openChat(r.getAttribute("data-chat"));
    });
    side.addEventListener("keydown", (e) => {
      const r = e.target.closest("[data-chat]");
      if (r && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        openChat(r.getAttribute("data-chat"));
      }
    });
    document.querySelector(".try-buttons").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-add], button[data-list]");
      if (!b) return;
      if (b.dataset.add && MESSAGES[b.dataset.add]) add(MESSAGES[b.dataset.add]);
      if (b.dataset.list && LIST_MESSAGES[b.dataset.list]) arriveInList(LIST_MESSAGES[b.dataset.list]);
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
