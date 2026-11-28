// node ext-eval.mjs <extensionId> <expression>  -> evaluates in the extension's service worker
// node ext-eval.mjs <extensionId> --page <relPath> <expression> -> opens chrome-extension://id/relPath in a tab and evaluates there
const base = process.env.CDP || 'http://127.0.0.1:9222';
const [extId, ...rest] = process.argv.slice(2);
async function evalIn(wsUrl, expression) {
  const ws = new WebSocket(wsUrl);
  let id = 0; const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  await new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  ws.close();
  return res.result?.result?.value ?? res.result?.exceptionDetails?.exception?.description ?? res;
}
if (rest[0] === '--page') {
  const tab = await (await fetch(`${base}/json/new?chrome-extension://${extId}/${rest[1]}`, { method: 'PUT' })).json();
  await new Promise((r) => setTimeout(r, 2500));
  console.log(JSON.stringify(await evalIn(tab.webSocketDebuggerUrl, rest[2])));
  if (!process.env.KEEP) await fetch(`${base}/json/close/${tab.id}`);
} else {
  let sw;
  for (let i = 0; i < 10 && !sw; i++) {
    const targets = await (await fetch(`${base}/json/list`)).json();
    sw = targets.find((t) => t.type === 'service_worker' && t.url.includes(extId));
    if (!sw) await new Promise((r) => setTimeout(r, 500));
  }
  if (!sw) { console.log('service worker target not found'); process.exit(1); }
  console.log(JSON.stringify(await evalIn(sw.webSocketDebuggerUrl, rest[0])));
}
