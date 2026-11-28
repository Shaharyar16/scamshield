// Usage: node nano-check.mjs [trigger]
// Opens a tab in the dev Chrome (port 9222), checks LanguageModel availability, optionally triggers download.
const trigger = process.argv[2] === 'trigger';
const base = process.env.CDP || 'http://127.0.0.1:9222';
const tab = await (await fetch(`${base}/json/new?${process.env.URL || "https://www.google.com/"}`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((r) => setTimeout(r, 3000));
const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, userGesture: true, returnByValue: true })).result;
console.log('typeof LanguageModel:', JSON.stringify(await evalJs('typeof LanguageModel')));
console.log('availability:', JSON.stringify(await evalJs(`(async()=>{ try { return await LanguageModel.availability({expectedInputs:[{type:'text',languages:['en']}],expectedOutputs:[{type:'text',languages:['en']}]}); } catch(e){ return 'ERR '+e.message } })()`)));
if (trigger) {
  console.log('trigger:', JSON.stringify(await evalJs(`(async()=>{ try {
    window.__p = 0;
    const s = await Promise.race([
      LanguageModel.create({ monitor(m){ m.addEventListener('downloadprogress', e => { window.__p = e.loaded; }); } }),
      new Promise(r => setTimeout(() => r('still-downloading'), 20000))
    ]);
    return typeof s === 'string' ? s + ' progress=' + window.__p : 'session created';
  } catch(e){ return 'ERR '+e.name+': '+e.message } })()`)));
}
ws.close();
await fetch(`${base}/json/close/${tab.id}`);


