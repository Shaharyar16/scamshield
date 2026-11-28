// node shot.mjs <url> <outPng> [width] [height]
import { writeFileSync } from 'node:fs';
const base = process.env.CDP || 'http://127.0.0.1:9222';
const [url, out, w = '340', h = '520'] = process.argv.slice(2);
const tab = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 2, mobile: false });
await send('Page.enable');
await send('Page.navigate', { url });
await new Promise((r) => setTimeout(r, 4000));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
ws.close();
await fetch(`${base}/json/close/${tab.id}`);
console.log('saved', out);
