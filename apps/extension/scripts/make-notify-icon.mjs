// Writes public/notify-icon.png (128x128): the ScamShield seal (red double ring + check on white) for the
// background-alert notification. No dependencies: rasterised here with 4x supersampling, PNG via node:zlib.
// Run: node apps/extension/scripts/make-notify-icon.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const N = 128;
const SS = 4;
const RED = [0xc4, 0x16, 0x2a];
const WHITE = [0xff, 0xff, 0xff];

/** Distance from point p to segment a-b. */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Colour of one sample (x, y in 0..128), or null for transparent. */
function sample(x, y) {
  const c = 64, r = Math.hypot(x - c, y - c);
  if (r > 62) return null;
  if (r > 55) return RED; // outer ring
  if (r > 50 && r <= 52) return RED; // inner ring
  // Check mark (from the popup's seal path M5 12.5l4.5 4.5L19 7.5, scaled to the 128 box)
  const s = 128 / 24 * 0.72, o = 64 - 12 * s;
  const pts = [[5, 12.5], [9.5, 17], [19, 7.5]].map(([u, v]) => [o + u * s, o + v * s]);
  const w = 3.4 * s / 2;
  if (segDist(x, y, ...pts[0], ...pts[1]) <= w || segDist(x, y, ...pts[1], ...pts[2]) <= w) return RED;
  return WHITE;
}

const rows = [];
for (let py = 0; py < N; py++) {
  const row = Buffer.alloc(1 + N * 4);
  for (let px = 0; px < N; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const col = sample(px + (sx + 0.5) / SS, py + (sy + 0.5) / SS);
      if (!col) continue;
      r += col[0]; g += col[1]; b += col[2]; a++;
    }
    const i = 1 + px * 4;
    if (a) {
      row[i] = Math.round(r / a); row[i + 1] = Math.round(g / a); row[i + 2] = Math.round(b / a);
      row[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  rows.push(row);
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0);
ihdr.writeUInt32BE(N, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const dir = fileURLToPath(new URL("../public/", import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}notify-icon.png`, png);
console.log(`wrote ${dir}notify-icon.png (${png.length} bytes)`);
