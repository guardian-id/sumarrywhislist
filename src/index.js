import { Buffer } from 'node:buffer';
import { normalize, summarize } from './summary.js';
import { buildExcel } from './xlsx.js';
import { buildImage } from './png.js';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return json({ success: false, message: 'Gunakan POST' }, 405);
    // API_KEY diisi di dashboard: Settings > Variables and Secrets (type Secret)
    if (!env.API_KEY || request.headers.get('x-api-key') !== env.API_KEY)
      return json({ success: false, message: 'Unauthorized' }, 401);

    let body;
    try { body = await request.json(); }
    catch { return json({ success: false, message: 'Body bukan JSON valid' }, 400); }

    try {
      const rows = normalize(body);
      if (!rows.length) return json({ success: false, message: 'Data kosong / format tidak dikenali' }, 400);

      const summary = summarize(rows);
      // Cadangan hemat CPU: ?file=excel atau ?file=image untuk membuat satu file per request
      const only = new URL(request.url).searchParams.get('file');
      const [excel, image] = await Promise.all([
        only === 'image' ? null : buildExcel(rows, summary),
        only === 'excel' ? null : buildImage(summary),
      ]);
      const stamp = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // WIB

      return json({
        success: true,
        totalItem: summary.total,
        totalStore: summary.stores,
        image: image && { name: `Summary_Defecta_${stamp}.png`, contentBase64: Buffer.from(image).toString('base64') },
        excel: excel && { name: `Summary_Defecta_${stamp}.xlsx`, contentBase64: Buffer.from(excel).toString('base64') },
      });
    } catch (err) {
      console.error(err.stack || err);
      return json({ success: false, message: String(err.message || err) }, 500);
    }
  },
};
