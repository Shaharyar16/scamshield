// node gmail-drive.mjs <outDir> <extId>: drives the Gmail mock in the dev Chrome via CDP.
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const base = 'http://127.0.0.1:9222';
const [outDir, EXT] = process.argv.slice(2);
const root = 'D:/Downloads/scamshield-starter/scamshield';
const swEval = (expr) => execSync(`node ${root}/scripts/dev/ext-eval.mjs ${EXT} "${expr}"`, { encoding: 'utf8' }).trim();
const STATS_EXPR = "chrome.storage.local.get('stats').then(s=>JSON.stringify(s.stats?.checkedToday ?? 0))";
const checked = () => {
  // The SW target only exists while the worker runs; fall back to an extension page.
  try { return Number(JSON.parse(JSON.parse(swEval(STATS_EXPR)))); }
  catch { return Number(JSON.parse(JSON.parse(execSync(`node ${root}/scripts/dev/ext-eval.mjs ${EXT} --page src/popup/index.html "${STATS_EXPR}"`, { encoding: 'utf8' }).trim()))); }
};
const REST = process.argv[4] === 'rest';

const tab = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.consoleAPICalled') logs.push(`${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
};
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${outDir}/${name}`, Buffer.from(s.result.data, 'base64')); console.log('shot', name); };
async function waitFor(expr, ms = 180000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return Date.now() - t0; await sleep(500); } throw new Error('timeout ' + expr); }
async function cardTexts() {
  const { result } = await send('DOM.getDocument', { depth: -1, pierce: true });
  const out = [];
  const textOf = (n) => (n.nodeName === 'STYLE' ? '' : (n.nodeType === 3 ? n.nodeValue : '') + [...(n.children ?? [])].map(textOf).join(' '));
  const walk = (n) => { if (n.nodeName === 'SCAMSHIELD-CARD') for (const sr of n.shadowRoots ?? []) out.push(textOf(sr).replace(/\s+/g, ' ').trim()); for (const c of n.children ?? []) walk(c); };
  walk(result.root);
  return out;
}

await send('Runtime.enable'); await send('Page.enable'); await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
try {
  let n0 = checked();
  const t0 = Date.now();
  await send('Page.navigate', { url: 'http://localhost:5199/gmail-mock.html?clean' });
  await sleep(1200);
  const tall = `[...document.querySelectorAll('scamshield-card')].some(c => c.getBoundingClientRect().height > 60)`;
  if (!REST) {
  await sleep(1000);
  if (await ev(`!!document.querySelector('scamshield-card')`)) await shot('ext-gmail-checking.png');
  await waitFor(tall);
  console.log('s03 card after ms', Date.now() - t0, 'checks', checked() - n0);
  await sleep(400);
  await shot('ext-gmail-card-scam.png');
  console.log('card', JSON.stringify(await cardTexts()));
  console.log('links', await ev(`JSON.stringify([...document.querySelectorAll('[data-message-id] a')].map(a => ({href: a.getAttribute('href'), moved: a.getAttribute('data-scamshield-href'), dis: a.getAttribute('aria-disabled')})))`));
  console.log('card position: previous sibling of body?', await ev(`document.querySelector('scamshield-card').nextElementSibling?.getAttribute('dir')`));

  // Re-render: no second check
  n0 = checked();
  await ev(`rerenderThread()`);
  await sleep(2500);
  console.log('after rerender: checks', checked() - n0, 'visible cards', await ev(`[...document.querySelectorAll('scamshield-card')].filter(c => c.getBoundingClientRect().height > 60).length`));

  // Inbox list: nothing read
  n0 = checked();
  await ev(`showInbox()`);
  await sleep(3000);
  console.log('inbox: checks', checked() - n0);

  // Safe email
  n0 = checked();
  await ev(`openEmail('n07')`);
  for (let i = 0; i < 120 && checked() < n0 + 1; i++) await sleep(1000);
  await sleep(500);
  console.log('n07: checks', checked() - n0, 'cards', await ev(`document.querySelectorAll('scamshield-card').length`));
  await shot('ext-gmail-n07-false-positive.png');
  } else { await waitFor(tall); await sleep(500); }
  const settled = `![...document.querySelectorAll('scamshield-card')].some(c => c.getBoundingClientRect().height < 60)`;

  // Thread with my own reply: only the other message is checked
  n0 = checked();
  await ev(`openEmail('n04')`);
  for (let i = 0; i < 120 && checked() < n0 + 1; i++) await sleep(1000);
  await sleep(1500); await waitFor(settled);
  await sleep(3000);
  console.log('n04 + own reply: checks', checked() - n0, '(expect 1)', 'cards', await ev(`document.querySelectorAll('scamshield-card').length`));
  await shot('ext-gmail-safe.png');

  // Suspicious
  n0 = checked();
  await ev(`openEmail('u03')`);
  for (let i = 0; i < 120 && checked() < n0 + 1; i++) await sleep(1000);
  await sleep(1500); await waitFor(settled);
  console.log('u03 cards', JSON.stringify(await cardTexts()));
  if (await ev(`!!document.querySelector('scamshield-card')`)) await shot('ext-gmail-card-suspicious.png');

  // Narrow window
  await ev(`openEmail('s06')`);
  await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 860, deviceScaleFactor: 1, mobile: false });
  await waitFor(tall).catch((e) => console.log(e.message));
  await sleep(400);
  await shot('ext-gmail-narrow.png');
  console.log('s06 card', JSON.stringify(await cardTexts()));
} catch (e) {
  console.log('ERROR', e.message);
  await shot('debug-gmail-failure.png');
}
console.log('console:', JSON.stringify(logs.slice(-10)));
ws.close();
await fetch(`${base}/json/close/${tab.id}`);
