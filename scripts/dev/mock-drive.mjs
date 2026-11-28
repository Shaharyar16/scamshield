// Drives the WhatsApp mock in the dev Chrome via CDP.
// node mock-drive.mjs <outDir> <scenario>
import { writeFileSync } from 'node:fs';
const base = 'http://127.0.0.1:9222';
const [outDir, scenario = 'main'] = process.argv.slice(2);
const URL_ = 'http://localhost:5199/whatsapp-mock.html?clean';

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
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${outDir}/${name}`, Buffer.from(s.result.data, 'base64'));
  console.log('shot', name);
};
async function waitFor(expr, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await ev(expr)) return Date.now() - t0; await sleep(500); }
  throw new Error(`timeout waiting for ${expr}`);
}
/** Finds a node by attribute inside (closed) shadow roots and clicks its center. */
/** cardIdx: index of the card (document order) to search in; -1 = any card. */
async function clickInShadow(attr, value, cardIdx = -1) {
  const { result } = await send('DOM.getDocument', { depth: -1, pierce: true });
  const hits = [];
  let card = -1;
  const walk = (n, inCard) => {
    let mine = inCard;
    if (n.nodeName === 'SCAMSHIELD-CARD') { card++; mine = card; }
    const a = n.attributes ?? [];
    for (let i = 0; i < a.length; i += 2) if (a[i] === attr && a[i + 1] === value && (cardIdx < 0 || mine === cardIdx)) hits.push(n.nodeId);
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c, mine);
  };
  walk(result.root, -2);
  const nodeId = hits[0];
  if (!nodeId) throw new Error(`no ${attr}=${value}`);
  await send('DOM.scrollIntoViewIfNeeded', { nodeId });
  const box = (await send('DOM.getBoxModel', { nodeId })).result.model.content;
  const x = (box[0] + box[4]) / 2, y = (box[1] + box[5]) / 2;
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
/** Text content of all card shadow roots (for logging). */
async function cardTexts() {
  const { result } = await send('DOM.getDocument', { depth: -1, pierce: true });
  const out = [];
  const textOf = (n) => (n.nodeName === 'STYLE' ? '' : (n.nodeType === 3 ? n.nodeValue : '') + [...(n.children ?? [])].map(textOf).join(' '));
  const walk = (n) => {
    if (n.nodeName === 'SCAMSHIELD-CARD') for (const sr of n.shadowRoots ?? []) out.push(textOf(sr).replace(/\s+/g, ' ').trim().slice(0, 900));
    for (const c of n.children ?? []) walk(c);
  };
  walk(result.root);
  return out;
}

await send('Runtime.enable'); await send('Page.enable'); await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(2500);
const cardCount = `document.querySelectorAll('scamshield-card').length`;
const tallCards = `[...document.querySelectorAll('scamshield-card')].filter(c => c.getBoundingClientRect().height > 60).length`;

try {
  if (scenario === 'main') {
    const cardIdxFor = (needle) => `[...document.querySelectorAll('scamshield-card')].findIndex(c => c.previousElementSibling?.textContent.includes(${JSON.stringify(needle)}))`;
    const verdictCardFor = (needle) => `(() => { const c = [...document.querySelectorAll('scamshield-card')].find(c => c.previousElementSibling?.textContent.includes(${JSON.stringify(needle)})); return !!c && c.getBoundingClientRect().height > 60; })()`;
    const allCardsDone = `[...document.querySelectorAll('scamshield-card')].every(c => c.getBoundingClientRect().height > 60)`;
    await sleep(1500);
    await waitFor(allCardsDone, 120000).catch(() => undefined);
    console.log('initial cards', await ev(cardCount), JSON.stringify(await cardTexts()));
    await ev(`addIncoming('n02')`);
    const t0 = Date.now();
    await ev(`addIncoming('s02')`);
    await sleep(1500);
    await ev(`document.getElementById('scroller').scrollTop = 1e6`);
    await shot('ext-whatsapp-checking.png');
    await waitFor(verdictCardFor('Mubarak'), 180000);
    console.log('s02 card after ms', Date.now() - t0);
    await ev(`document.getElementById('scroller').scrollTop = 1e6`);
    await sleep(400);
    await shot('ext-whatsapp-card-scam.png');
    console.log('link state', await ev(`JSON.stringify([...document.querySelectorAll('a[href]')].map(a => ({href:a.getAttribute('href'), dis:a.getAttribute('aria-disabled'), title:a.title})))`));
    const before = (await (await fetch(`${base}/json/list`)).json()).length;
    await ev(`document.querySelector('a[data-ss-disabled]')?.click()`);
    await sleep(800);
    console.log('tabs before/after link click', before, (await (await fetch(`${base}/json/list`)).json()).length);
    const scamIdx = await ev(cardIdxFor('Mubarak'));
    console.log('scam card', JSON.stringify((await cardTexts())[scamIdx]));

    await clickInShadow('data-action', 'explain', scamIdx);
    await sleep(600);
    await ev(`[...document.querySelectorAll('scamshield-card')][${scamIdx}].scrollIntoView({block:'end'})`);
    await shot('ext-whatsapp-card-explain-loading.png');
    const t1 = Date.now();
    let ready = false;
    for (let i = 0; i < 300 && !ready; i++) {
      const t = (await cardTexts())[scamIdx] ?? '';
      ready = t.includes('See what was sent') || t.includes('couldn') || t.includes('offline');
      if (!ready) await sleep(500);
    }
    console.log('explain ready', ready, 'ms', Date.now() - t1);
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1250, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await ev(`[...document.querySelectorAll('scamshield-card')][${scamIdx}].scrollIntoView({block:'end'})`);
    await sleep(300);
    await shot('ext-whatsapp-card-explain.png');
    console.log('explained card', JSON.stringify((await cardTexts())[scamIdx]));
    await clickInShadow('data-action', 'less', scamIdx);
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

    await ev(`addIncoming('u04')`);
    await waitFor(verdictCardFor('driver'), 180000).catch((e) => console.log('u04', e.message));
    await ev(`document.getElementById('scroller').scrollTop = 1e6`);
    await sleep(300);
    await shot('ext-whatsapp-card-suspicious.png');
    console.log('u04 card', JSON.stringify((await cardTexts())[await ev(cardIdxFor('driver'))]));

    await clickInShadow('data-action', 'not-scam', scamIdx);
    await sleep(600);
    console.log('links after not-scam', await ev(`JSON.stringify([...document.querySelectorAll('a[href]')].map(a => a.getAttribute('aria-disabled')))`));
    await ev(`[...document.querySelectorAll('scamshield-card')][${scamIdx}].scrollIntoView({block:'center'})`);
    await sleep(300);
    await shot('ext-whatsapp-card-not-scam.png');
    await clickInShadow('data-action', 'undo', scamIdx);
    await sleep(600);
    console.log('links after undo', await ev(`JSON.stringify([...document.querySelectorAll('a[href]')].map(a => a.getAttribute('aria-disabled')))`));

    const which = `JSON.stringify([...document.querySelectorAll('#main [data-id^="false_"]')].map(m => [m.textContent.slice(0, 18), m.nextElementSibling?.tagName ?? null]))`;
    console.log('before rerender', await ev(which));
    await ev(`rerender()`);
    await sleep(1500);
    console.log('after rerender', await ev(which));
    console.log('links after rerender', await ev(`JSON.stringify([...document.querySelectorAll('a[href]')].map(a => a.getAttribute('aria-disabled')))`));
    await ev(`switchChat()`);
    await sleep(1500);
    console.log('after switchChat', await ev(which));
  }
  if (scenario === 'toggle') {
    const { execSync } = await import('node:child_process');
    const EXT = 'ifekepjggobclfbkgoegeegphghpjbln';
    const root = 'D:/Downloads/scamshield-starter/scamshield';
    const swEval = (expr) => execSync(`node ${root}/scripts/dev/ext-eval.mjs ${EXT} "${expr}"`, { encoding: 'utf8' }).trim();
    const pageEval = (expr) => execSync(`node ${root}/scripts/dev/ext-eval.mjs ${EXT} --page src/popup/index.html "${expr}"`, { encoding: 'utf8' }).trim();
    const checked = () => Number(JSON.parse(JSON.parse(swEval("chrome.storage.local.get('stats').then(s=>JSON.stringify(s.stats?.checkedToday ?? 0))"))));
    const allDone = `[...document.querySelectorAll('scamshield-card')].every(c => c.getBoundingClientRect().height > 60)`;
    await sleep(2000);
    await waitFor(allDone, 120000).catch(() => undefined);
    await sleep(1000);

    // Safe messages: checked (counter goes up) but no card.
    let n0 = checked();
    await ev(`addIncoming('n04')`);
    await ev(`addIncoming('n02')`);
    for (let i = 0; i < 120 && checked() < n0 + 2; i++) await sleep(1000);
    console.log('safe: checked delta', checked() - n0, 'cards after n04/n02', await ev(`JSON.stringify([...document.querySelectorAll('#main [data-id^="false_"]')].slice(-2).map(m => m.nextElementSibling?.tagName ?? null))`));
    await ev(`document.getElementById('scroller').scrollTop = 1e6`);
    await sleep(300);
    await shot('ext-whatsapp-safe.png');

    // Toggle WhatsApp off from the popup.
    console.log('toggle off via popup:', pageEval("document.querySelector('[data-switch=whatsapp]').click(), new Promise(r=>setTimeout(r,500)).then(()=>chrome.storage.sync.get('sites')).then(JSON.stringify)"));
    n0 = checked();
    await ev(`addIncoming('s04')`);
    await sleep(8000);
    console.log('while off: checked delta', checked() - n0, 'card after s04', await ev(`document.querySelector('#main [role=application]').lastElementChild.querySelector('scamshield-card') ? 'card' : 'none'`));

    console.log('toggle on via popup:', pageEval("document.querySelector('[data-switch=whatsapp]').click(), new Promise(r=>setTimeout(r,500)).then(()=>chrome.storage.sync.get('sites')).then(JSON.stringify)"));
    n0 = checked();
    await ev(`addIncoming('s12')`);
    for (let i = 0; i < 120 && checked() < n0 + 1; i++) await sleep(1000);
    console.log('after on: checked delta', checked() - n0);
  }
  if (scenario === 'suspicious') {
    await sleep(2000);
    await waitFor(`document.querySelector('scamshield-card')?.getBoundingClientRect().height > 60`, 120000);
    await sleep(500);
    await shot('ext-whatsapp-card-suspicious.png');
    console.log('cards', JSON.stringify(await cardTexts()));
  }
  if (scenario === 'safe') {
    await sleep(1500);
    await ev(`addIncoming('n04')`);
    await ev(`addIncoming('n02')`);
    await sleep(15000);
    console.log('cards for safe', await ev(cardCount));
    await shot('ext-whatsapp-safe.png');
  }
} catch (e) {
  console.log('ERROR', e.message);
  await shot('debug-failure.png');
}
console.log('console logs:', JSON.stringify(logs.slice(-20)));
ws.close();
if (!process.env.KEEP) await fetch(`${base}/json/close/${tab.id}`);
