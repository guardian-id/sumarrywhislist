// PNG 8-bit palette + font bitmap 5x7: tanpa library, ringan untuk Worker free
import { compress } from './zip.js';

// Karakter ASCII 32..90, tiap karakter 5 kolom
const FONT = Uint8Array.from((
  '0000000000 00005f0000 0007000700 147f147f14 242a7f2a12 2313086462 3649552250 0005030000 001c224100 0041221c00 ' +
  '14083e0814 08083e0808 0050300000 0808080808 0060600000 2010080402 3e5149453e 00427f4000 4261514946 2141454b31 ' +
  '1814127f10 2745454539 3c4a494930 0171090503 3649494936 064949291e 0036360000 0056360000 0814224100 1414141414 ' +
  '0041221408 0201510906 324979413e 7e1111117e 7f49494936 3e41414122 7f4141221c 7f49494941 7f09090901 3e4149497a ' +
  '7f0808087f 00417f4100 2040413f01 7f08142241 7f40404040 7f020c027f 7f0408107f 3e4141413e 7f09090906 3e4151215e ' +
  '7f09192946 4649494931 01017f0101 3f4040403f 0718601807 3f4038403f 6314081463 0708700807 6151494543'
).replace(/ /g, '').match(/../g), (h) => parseInt(h, 16));

// 0 putih, 1 navy, 2 teks, 3 abu muda, 4 biru bar
const PALETTE = [255,255,255, 31,56,100, 33,33,33, 242,244,248, 68,114,196];
const W = 760, ROW = 24, MAX = { byRegion: 15, byCluster: 20, byBrand: 20 };

function canvas(h) {
  const px = new Uint8Array((W + 1) * h); // byte pertama tiap baris = filter 0
  const rect = (x, y, w, hh, c) => {
    for (let j = y; j < y + hh; j++) {
      const o = j * (W + 1) + 1;
      px.fill(c, o + x, o + x + w);
    }
  };
  const text = (str, x, y, c, scale = 2) => {
    for (const ch of String(str).toUpperCase()) {
      let code = ch.charCodeAt(0) - 32;
      if (code < 0 || code > 58) code = 31; // karakter tidak dikenal -> ?
      for (let col = 0; col < 5; col++) {
        const bits = FONT[code * 5 + col];
        for (let row = 0; row < 7; row++)
          if (bits & (1 << row)) rect(x + col * scale, y + row * scale, scale, scale, c);
      }
      x += 6 * scale;
    }
  };
  const right = (str, x, y, c, scale = 2) => text(str, x - String(str).length * 6 * scale, y, c, scale);
  return { px, rect, text, right };
}

const fit = (s, n) => (s.length > n ? s.slice(0, n - 2) + '..' : s);

export async function buildImage(s) {
  const sections = [['BY REGION', 'byRegion'], ['BY CLUSTER', 'byCluster'], ['BY BRAND', 'byBrand']]
    .map(([title, key]) => {
      const list = s[key].slice(0, MAX[key]);
      return { title, list, rest: s[key].length - list.length, max: list[0]?.count || 1 };
    });
  const H = 176 + sections.reduce((h, x) => h + 40 + ROW * (x.list.length + 1) + (x.rest ? ROW : 0), 0);
  const c = canvas(H);

  c.rect(0, 0, W, 64, 1);
  c.text('SUMMARY DEFECTA', 20, 14, 0, 3);
  c.text(fit('PERIODE: ' + (s.periode || '-'), 60), 20, 44, 0);

  [['TOTAL ITEM', s.total], ['TOTAL STORE', s.stores], ['TOTAL BRAND', s.byBrand.length]].forEach(([label, v], i) => {
    const x = 20 + i * 244;
    c.rect(x, 80, 232, 72, 3);
    c.text(label, x + 14, 92, 2);
    c.text(v, x + 14, 118, 1, 4);
  });

  let y = 168;
  for (const sec of sections) {
    c.rect(20, y, 720, ROW, 1);
    c.text(sec.title, 28, y + 5, 0);
    c.right('ITEM', 640, y + 5, 0);
    c.right('STORE', 732, y + 5, 0);
    y += ROW;
    sec.list.forEach((g, i) => {
      if (i % 2) c.rect(20, y, 720, ROW, 3);
      c.text(fit(g.name, 24), 28, y + 5, 2);
      c.rect(324, y + 5, Math.max(2, Math.round((g.count / sec.max) * 240)), 14, 4);
      c.right(g.count, 640, y + 5, 2);
      c.right(g.stores, 732, y + 5, 2);
      y += ROW;
    });
    if (sec.rest) { c.text(`+${sec.rest} LAINNYA (LIHAT EXCEL)`, 28, y + 5, 1); y += ROW; }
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
