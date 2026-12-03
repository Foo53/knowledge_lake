// アプリアイコン（つながったノードの図）を PNG / SVG で生成する。依存なし。
//   node tools/make-icons.mjs
import { writeFileSync, mkdirSync } from 'fs';
import { deflateSync } from 'zlib';

const BG = [13, 16, 23];
const EDGE = [70, 84, 110];
// 0..1 の座標・半径・色
const NODES = [
  [0.5, 0.42, 0.11, [122, 162, 255]],
  [0.26, 0.28, 0.065, [52, 211, 153]],
  [0.74, 0.25, 0.07, [244, 114, 182]],
  [0.27, 0.7, 0.075, [251, 191, 36]],
  [0.73, 0.68, 0.065, [167, 139, 250]],
  [0.5, 0.82, 0.05, [34, 211, 238]],
];
const EDGES = [[0, 1], [0, 2], [0, 3], [0, 4], [3, 5], [4, 5], [1, 3]];

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function render(size, scale) {
  // scale < 1 でマスカブル用に中央へ縮める
  const px = new Uint8Array(size * size * 4);
  const tf = (v) => 0.5 + (v - 0.5) * scale;
  const lw = 0.018 * scale;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size, v = (y + 0.5) / size;
      let c = BG;
      for (const [i, j] of EDGES) {
        const [ax, ay] = NODES[i], [bx, by] = NODES[j];
        const d = distToSeg(u, v, tf(ax), tf(ay), tf(bx), tf(by));
        const a = Math.max(0, Math.min(1, (lw - d) * size + 0.5));
        if (a > 0) c = mix(c, EDGE, a);
      }
      for (const [nx, ny, r, col] of NODES) {
        const d = Math.hypot(u - tf(nx), v - tf(ny));
        const a = Math.max(0, Math.min(1, (r * scale - d) * size + 0.5));
        if (a > 0) c = mix(c, col, a);
      }
      const o = (y * size + x) * 4;
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
    }
  }
  return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function svg() {
  const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  const lines = EDGES.map(([i, j]) => `<line x1="${NODES[i][0] * 100}" y1="${NODES[i][1] * 100}" x2="${NODES[j][0] * 100}" y2="${NODES[j][1] * 100}"/>`).join('');
  const circles = NODES.map(([x, y, r, c]) => `<circle cx="${x * 100}" cy="${y * 100}" r="${r * 100}" fill="${hex(c)}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="${hex(BG)}"/><g stroke="${hex(EDGE)}" stroke-width="3.6">${lines}</g>${circles}</svg>\n`;
}

mkdirSync('icons', { recursive: true });
writeFileSync('icons/icon-192.png', render(192, 1));
writeFileSync('icons/icon-512.png', render(512, 1));
writeFileSync('icons/icon-maskable-512.png', render(512, 0.72));
writeFileSync('icons/icon.svg', svg());
console.log('icons/ を生成しました');
