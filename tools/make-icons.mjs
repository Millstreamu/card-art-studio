// Generates the app icons (PNG + SVG) into ../assets. No dependencies: tiny polygon rasteriser + PNG encoder.
// Run: node card-art-studio/tools/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
mkdirSync(out, { recursive: true });

// Artwork in a 512 box: frost shard on a hex badge (matches the studio's sample drawing).
const k = 0.47, T = (x, y) => [256 + (x - 300) * k, 256 + (y - 450) * k];
const poly = (pts, fill) => ({ fill, pts: pts.reduce((a, v, i) => (i % 2 ? a.push(T(pts[i - 1], v)) : 0, a), []) });
const BG = '#14273a';
const shapes = [
  poly([300, 36, 564, 216, 564, 684, 300, 864, 36, 684, 36, 216], '#e9eef3'),
  poly([300, 62, 540, 228, 540, 672, 300, 838, 60, 672, 60, 228], '#1f3a55'),
  poly([300, 520, 540, 600, 540, 672, 300, 838, 60, 672, 60, 600], '#0f1d2b'),
  poly([300, 112, 492, 250, 492, 420, 300, 300, 108, 420, 108, 250], '#2d5274'),
  poly([300, 168, 300, 742, 196, 440], '#a3dbef'),
  poly([300, 168, 404, 440, 300, 742], '#5591b8'),
  poly([300, 168, 336, 330, 300, 470, 268, 330], '#d4f2fa'),
  poly([190, 320, 232, 470, 176, 610, 128, 468], '#76b7d8'),
  poly([410, 320, 472, 468, 424, 610, 368, 470], '#3f6f95'),
];
const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function inside(pts, x, y) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }

function render(size) {
  const s = size / 512, px = new Uint8Array(size * size * 3), SS = 4;
  const fills = shapes.map(p => ({ c: rgb(p.fill), pts: p.pts.map(([x, y]) => [x * s, y * s]) }));
  const bg = rgb(BG);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let acc = [0, 0, 0];
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const fx = x + (sx + 0.5) / SS, fy = y + (sy + 0.5) / SS; let col = bg;
      for (const f of fills) if (inside(f.pts, fx, fy)) col = f.c;
      acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2];
    }
    const i = (y * size + x) * 3; px[i] = acc[0] / 16; px[i + 1] = acc[1] / 16; px[i + 2] = acc[2] / 16;
  }
  return px;
}
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); }
function png(size) {
  const px = render(size), raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) { raw[y * (size * 3 + 1)] = 0; Buffer.from(px.buffer, y * size * 3, size * 3).copy(raw, y * (size * 3 + 1) + 1); }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(size, 0); ih.writeUInt32BE(size, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
for (const n of [180, 192, 512]) { writeFileSync(join(out, `icon-${n}.png`), png(n)); console.log('wrote icon-' + n + '.png'); }
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="${BG}"/>${shapes.map(p => `<path fill="${p.fill}" d="M${p.pts.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join('L')}Z"/>`).join('')}</svg>`;
writeFileSync(join(out, 'icon.svg'), svg); console.log('wrote icon.svg');
