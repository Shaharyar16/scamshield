// node flags.mjs list            -> list matching flags
// node flags.mjs set <id> <optionIndex> [<id> <optionIndex> ...]
const base = 'http://127.0.0.1:9222';
const tab = await (await fetch(`${base}/json/new?chrome://flags/`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((r) => setTimeout(r, 2500));
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
const finder = `
  const all = []; const walk = (n) => { if (!n) return; if (n.tagName === 'FLAGS-EXPERIMENT') all.push(n); (n.shadowRoot ? [...n.shadowRoot.children] : []).concat([...n.children]).forEach(walk); };
  walk(document.documentElement);
`;
const [, , cmd, ...rest] = process.argv;
if (cmd === 'list') {
  console.log(JSON.stringify(await ev(`(() => { ${finder}
    return all.map(e => { const s = e.shadowRoot || e; const sel = s.querySelector('select');
      return { id: e.id, name: (s.querySelector('.experiment-name')||{}).textContent, value: sel && sel.selectedIndex, options: sel ? [...sel.options].map(o=>o.text) : null }; })
      .filter(x => /gemini|prompt|on-?device|optimization-guide/i.test(x.id + ' ' + x.name)); })()`), null, 1));
} else if (cmd === 'set') {
  for (let i = 0; i < rest.length; i += 2) {
    console.log(rest[i], await ev(`(() => { ${finder}
      const e = all.find(x => x.id === ${JSON.stringify(rest[i])}); if (!e) return 'not found';
      const sel = (e.shadowRoot || e).querySelector('select'); sel.selectedIndex = ${Number(rest[i + 1])};
      sel.dispatchEvent(new Event('change', { bubbles: true })); return 'set to ' + sel.options[sel.selectedIndex].text; })()`));
  }
}
ws.close();
await fetch(`${base}/json/close/${tab.id}`);
