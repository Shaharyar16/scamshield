// node offscreen-eval.mjs <extId> <expr> -> evaluates in the extension's offscreen document
const base = process.env.CDP || 'http://127.0.0.1:9222';
const [extId, expression] = process.argv.slice(2);
const targets = await (await fetch(`${base}/json/list`)).json();
const t = targets.find((x) => x.url.includes(extId) && x.url.includes('offscreen'));
if (!t) { console.log('offscreen target not found', JSON.stringify(targets.map((x) => [x.type, x.url]))); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { console.log(JSON.stringify(d.result?.result?.value ?? d.result?.exceptionDetails?.exception?.description ?? d)); ws.close(); } };
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
