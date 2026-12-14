// Kompresi pakai CompressionStream (native) supaya hemat CPU
export async function compress(bytes, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const enc = new TextEncoder();

export async function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nameB = enc.encode(name);
    const data = enc.encode(text);
    // gzip = 10 byte header + deflate + CRC32 + size, jadi CRC tidak perlu dihitung di JS
    const gz = await compress(data, 'gzip');
    const body = gz.subarray(10, gz.length - 8);
    const crc = new DataView(gz.buffer, gz.byteOffset + gz.length - 8, 4).getUint32(0, true);

    const head = (sig, size, extra) => {
      const b = new Uint8Array(size), v = new DataView(b.buffer);
      v.setUint32(0, sig, true);
      let p = 4 + extra;
      v.setUint16(p - extra, 20, true);
      if (extra === 4) v.setUint16(6, 20, true);
      v.setUint16(p, 0x0800, true);       // UTF-8
      v.setUint16(p + 2, 8, true);        // deflate
      v.setUint16(p + 6, 0x21, true);     // tanggal DOS 1980-01-01
      v.setUint32(p + 8, crc, true);
      v.setUint32(p + 12, body.length, true);
      v.setUint32(p + 16, data.length, true);
      v.setUint16(p + 20, nameB.length, true);
      return [b, v];
    };
    const [local] = head(0x04034b50, 30, 2);
    const [cen, cv] = head(0x02014b50, 46, 4);
    cv.setUint32(42, offset, true);
    parts.push(local, nameB, body);
    central.push(cen, nameB);
    offset += 30 + nameB.length + body.length;
  }
  const cenSize = central.reduce((n, a) => n + a.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true);
  ev.setUint32(16, offset, true);
  return new Uint8Array(await new Blob([...parts, ...central, end]).arrayBuffer());
}
