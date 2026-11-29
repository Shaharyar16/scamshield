// node scripts/dev/page-shot.mjs <url> <out.png> [clickButtonText] [waitMs]
// Opens a NORMAL tab in the dev Chrome (port 9222; extensions and Gemini Nano behave as for a real user,
// unlike DevTools-MCP-attached tabs), optionally clicks a button by its text, waits, saves a screenshot.
import { writeFileSync } from "node:fs";
const [url, out, clickText, waitMs = "6000"] = process.argv.slice(2);
const base = process.env.CDP || "http://127.0.0.1:9222";
const tab = await (await fetch(`${base}/json/new?${url}`, { method: "PUT" })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await new Promise((r) => setTimeout(r, 3000));
if (clickText) {
  await send("Runtime.evaluate", { expression: `[...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(clickText)}))?.click()`, userGesture: true });
}
await new Promise((r) => setTimeout(r, Number(waitMs)));
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log("saved", out);
ws.close();
await fetch(`${base}/json/close/${tab.id}`);
