const base = process.env.CDP || 'http://127.0.0.1:9222';
const v = await (await fetch(`${base}/json/version`)).json();
const ws = new WebSocket(v.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { console.log(JSON.stringify(d.result ?? d.error)); ws.close(); } };
ws.send(JSON.stringify({ id: 1, method: 'Extensions.uninstall', params: { id: process.argv[2] } }));
