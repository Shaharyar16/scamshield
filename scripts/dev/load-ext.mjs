// node load-ext.mjs <absPathToUnpackedExtension>  -> loads it via CDP Extensions.loadUnpacked, prints id
const base = process.env.CDP || 'http://127.0.0.1:9222';
const v = await (await fetch(`${base}/json/version`)).json();
const ws = new WebSocket(v.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const res = await send('Extensions.loadUnpacked', { path: process.argv[2] });
console.log(JSON.stringify(res.result ?? res.error));
ws.close();
