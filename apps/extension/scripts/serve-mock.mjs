// Dev-only static server for the mocks: http://localhost:5199/whatsapp-mock.html and /gmail-mock.html
// Usage: node apps/extension/scripts/serve-mock.mjs   (or: pnpm --filter @scamshield/extension serve:mock)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../test/fixtures/", import.meta.url));
const port = Number(process.env.PORT ?? 5199);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^([/\\])+/, "");
  const file = join(root, path || "whatsapp-mock.html");
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`WhatsApp mock: http://localhost:${port}/whatsapp-mock.html`));
