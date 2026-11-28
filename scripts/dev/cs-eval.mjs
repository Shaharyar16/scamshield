// node cs-eval.mjs <url> <expr> -> opens url, evaluates expr in the ScamShield content-script isolated world
const base = process.env.CDP || 'http://127.0.0.1:9222';
const [url, expression] = process.argv.slice(2);
const tab = await (await fetch(`${base}/json/new?${url}`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const contexts = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.executionContextCreated') contexts.push(d.params.context);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
};
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable');
let ctx;
for (let i = 0; i < 40 && !ctx; i++) {
  ctx = contexts.find((c) => c.name === 'ScamShield' || (c.auxData?.type === 'isolated' && c.origin?.startsWith('chrome-extension')));
  if (!ctx) await new Promise((r) => setTimeout(r, 500));
}
if (!ctx) { console.log('no content-script context', JSON.stringify(contexts.map((c) => [c.name, c.auxData?.type, c.origin]))); }
else {
  const res = await send('Runtime.evaluate', { expression, contextId: ctx.id, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(res.result?.result?.value ?? res.result?.exceptionDetails?.exception?.description ?? res));
}
ws.close();
await fetch(`${base}/json/close/${tab.id}`);
