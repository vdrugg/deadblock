// Generates crisp pixel-art 256x256 build/icon.png and 64x64 public/favicon.png (pure Node zlib).
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const GRID = 16;

// 16x16 pixel icon: dark bunker slab, hazard amber corner beam, flashlight cone + skull/lock motif
const ART = [
  '................',
  '.BBBBBBBBBBBBBB.',
  '.BDDDDDDDDDDDDB.',
  '.BDAAAAAAAAAAAB.',
  '.BDA..DDDD..AAB.',
  '.BDA.DGGGGD.AAB.',
  '.BDA.DGYYGD.AAB.',
  '.BDA.DGGGGD.AAB.',
  '.BDA..DDDD..AAB.',
  '.BDA.DGGGGD.AAB.',
  '.BDA.DGRRGD.AAB.',
  '.BDA.DGGGGD.AAB.',
  '.BDA..DDDD..AAB.',
  '.BDAAAAAAAAAAAB.',
  '.BDDDDDDDDDDDDB.',
  '................',
];

const COLORS = {
  '.': [0, 0, 0, 0],
  B: [28, 32, 38, 255],
  D: [14, 17, 22, 255],
  A: [42, 48, 56, 255],
  G: [208, 152, 64, 255],
  Y: [248, 219, 128, 255],
  R: [192, 64, 58, 255],
};

function encodePng(size) {
  const px = Buffer.alloc(size * size * 4);
  const scale = size / GRID;
  for (let y = 0; y < size; y++) {
    const gy = Math.floor(y / scale);
    const row = ART[gy];
    for (let x = 0; x < size; x++) {
      const gx = Math.floor(x / scale);
      const ch = row[gx] || '.';
      const [r, g, b, a] = COLORS[ch] || COLORS['.'];
      const idx = (y * size + x) * 4;
      px[idx] = r;
      px[idx + 1] = g;
      px[idx + 2] = b;
      px[idx + 3] = a;
    }
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const crcTable = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  const crc = (buf) => {
    let c = -1;
    for (const v of buf) c = crcTable[(c ^ v) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('build', { recursive: true });
mkdirSync('public', { recursive: true });
writeFileSync('build/icon.png', encodePng(256));
writeFileSync('public/favicon.png', encodePng(64));
console.log('DEADBLOCK icons generated');
