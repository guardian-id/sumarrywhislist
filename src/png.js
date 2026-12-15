// PNG 8-bit palette + font bitmap halus (font.js): tanpa library, ringan untuk Worker free
import { compress } from './zip.js';
import { REGULAR, BOLD, BIG } from './font.js';

// 0 putih, 1 navy, 2 teks, 3 abu muda, 4 biru bar
const BASE = [[255,255,255], [31,56,100], [33,33,33], [242,244,248], [68,114,196]];
const PALETTE = BASE.flat();
// Warna antara untuk tepi huruf yang halus: [warna teks, warna latar]
const BLEND = {};
for (const [fg, bg] of [[0, 1], [2, 0], [2, 3], [1, 3], [1, 0]]) {
  const ramp = [bg];
  for (let a = 1; a < 7; a++) {
    ramp.push(PALETTE.length / 3);
    for (let i = 0; i < 3; i++) PALETTE.push(Math.round(BASE[bg][i] + ((BASE[fg][i] - BASE[bg][i]) * a) / 7));
  }
  ramp.push(fg);
  BLEND[fg * 8 + bg] = ramp;
}
const W = 760, ROW = 24, MAX = { byRegion: 15, byCluster: 20, byBrand: 20 };

const glyph = (font, ch) => {
  const code = ch.charCodeAt(0) - 32;
  return code < 0 || code >= font.adv.length ? 31 : code; // karakter tidak dikenal -> ?
};
const OFFSET = new Map([REGULAR, BOLD, BIG].map((f) => {
  let p = 0;
  return [f, f.adv.map((w) => { const at = p; p += (w + 2) * f.h; return at; })];
}));
const measure = (str, font) => {
  let w = 0;
  for (const ch of String(str)) w += font.adv[glyph(font, ch)];
  return w;
};

function canvas(h) {
  const px = new Uint8Array((W + 1) * h); // byte pertama tiap baris = filter 0
  const rect = (x, y, w, hh, c) => {
    for (let j = y; j < y + hh; j++) {
      const o = j * (W + 1) + 1;
      px.fill(c, o + x, o + x + w);
    }
  };
  // fg = warna teks, bg = warna latar di belakangnya
  const text = (str, x, y, fg, bg = 0, font = REGULAR) => {
    const ramp = BLEND[fg * 8 + bg];
    for (const ch of String(str)) {
      const code = glyph(font, ch);
      let p = OFFSET.get(font)[code];
      const w = font.adv[code] + 2;
      for (let row = 0; row < font.h; row++) {
        const o = (y + row) * (W + 1) + x; // x sudah -1 (padding glyph) + 1 (filter)
        for (let col = 0; col < w; col++, p++) {
          const a = font.data[p];
          if (a) px[o + col] = ramp[a];
        }
      }
      x += font.adv[code];
    }
  };
  const right = (str, x, y, fg, bg, font = REGULAR) => text(str, x - measure(str, font), y, fg, bg, font);
  return { px, rect, text, right };
}

// potong teks yang lebih lebar dari maxW piksel
const fit = (s, maxW) => {
  if (measure(s, REGULAR) <= maxW) return s;
  while (s && measure(s + '...', REGULAR) > maxW) s = s.slice(0, -1);
  return s + '...';
};

export async function buildImage(s) {
  const sections = [['BY REGION', 'byRegion'], ['BY CLUSTER', 'byCluster'], ['BY BRAND', 'byBrand']]
    .map(([title, key]) => {
      const list = s[key].slice(0, MAX[key]);
      return { title, list, rest: s[key].length - list.length, max: list[0]?.count || 1 };
    });
  const H = 176 + sections.reduce((h, x) => h + 40 + ROW * (x.list.length + 1) + (x.rest ? ROW : 0), 0);
  const c = canvas(H);

  c.rect(0, 0, W, 64, 1);
  c.text('Summary Defecta', 20, 4, 0, 1, BIG);
  c.text(fit('Periode: ' + (s.periode || '-'), 700), 20, 41, 0, 1);

  [['Total Item', s.total], ['Total Store', s.stores], ['Total Brand', s.byBrand.length]].forEach(([label, v], i) => {
    const x = 20 + i * 244;
    c.rect(x, 80, 232, 72, 3);
    c.text(label, x + 14, 88, 2, 3);
    c.text(v, x + 14, 108, 1, 3, BIG);
  });

  let y = 168;
  for (const sec of sections) {
    c.rect(20, y, 720, ROW, 1);
    c.text(sec.title, 28, y + 2, 0, 1, BOLD);
    c.right('ITEM', 640, y + 2, 0, 1, BOLD);
    c.right('STORE', 732, y + 2, 0, 1, BOLD);
    y += ROW;
    sec.list.forEach((g, i) => {
      const bg = i % 2 ? 3 : 0;
      if (bg) c.rect(20, y, 720, ROW, bg);
      c.text(fit(g.name, 280), 28, y + 2, 2, bg);
      c.rect(324, y + 5, Math.max(2, Math.round((g.count / sec.max) * 240)), 14, 4);
      c.right(g.count, 640, y + 2, 2, bg);
      c.right(g.stores, 732, y + 2, 2, bg);
      y += ROW;
    });
    if (sec.rest) { c.text(`+${sec.rest} lainnya (lihat Excel)`, 28, y + 2, 1); y += ROW; }
    y += 40;
  }
  return png(c.px, W, H);
}

const CRC = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  v.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}

async function png(px, w, h) {
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, w); v.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = 3; // 8 bit, palette
  const parts = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk('IHDR', ihdr),
    chunk('PLTE', Uint8Array.from(PALETTE)),
    chunk('IDAT', await compress(px, 'deflate')),
    chunk('IEND', new Uint8Array(0)),
  ];
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
