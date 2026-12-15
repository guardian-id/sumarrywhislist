import { zip } from './zip.js';

const BAD = /[&<>"\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s) => String(s).replace(BAD, (c) => MAP[c] || '');

// style: 0 biasa, 1 header, 2 isi tabel, 3 judul, 4 link
const cell = (ref, v, s) =>
  typeof v === 'object'
    ? `<c r="${ref}" s="${s === 1 ? 6 : 5}"><v>${v.pct}</v></c>`
    : typeof v === 'number'
    ? `<c r="${ref}" s="${s}"><v>${v}</v></c>`
    : `<c r="${ref}" s="${s}" t="inlineStr"><is><t>${esc(v.slice(0, 32000))}</t></is></c>`;

const colName = (i) => (i < 26 ? '' : colName(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const rowXml = (n, values, s) =>
  `<row r="${n}">${values.map((v, i) => cell(colName(i) + n, v, s)).join('')}</row>`;

const NS = 'http://schemas.openxmlformats.org';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const sheet = (widths, data, after = '', view = '') =>
  `${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships">` +
  `<sheetViews><sheetView workbookViewId="0">${view}</sheetView></sheetViews><cols>` +
  widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') +
  `</cols><sheetData>${data}</sheetData>${after}</worksheet>`;

function detailSheet(rows) {
  const head = ['No', 'Region', 'Cluster', 'Brand', 'Description', 'Store', 'Nama Store', 'Periode', 'Tanggal', 'Link Photo'];
  const last = colName(head.length - 1);
  const out = [rowXml(1, head, 1)];
  const links = [], rels = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], n = i + 2;
    const isUrl = /^https?:\/\//i.test(r.link);
    let xml = rowXml(n, [i + 1, r.region, r.cluster, r.brand, r.description, r.store, r.desc, r.periode, r.tanggal], 2);
    xml = xml.slice(0, -6) + cell(last + n, isUrl ? 'Lihat Foto' : r.link, isUrl ? 4 : 2) + '</row>';
    out.push(xml);
    if (isUrl && links.length < 65000) {
      const id = 'rId' + (links.length + 1);
      links.push(`<hyperlink ref="${last}${n}" r:id="${id}"/>`);
      rels.push(`<Relationship Id="${id}" Type="${NS}/officeDocument/2006/relationships/hyperlink" Target="${esc(r.link.replace(/ /g, '%20'))}" TargetMode="External"/>`);
    }
  }
  const after = `<autoFilter ref="A1:${last}${rows.length + 1}"/>` +
    (links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : '') +
    `<ignoredErrors><ignoredError sqref="F2:F${rows.length + 1}" numberStoredAsText="1"/></ignoredErrors>`;
  return {
    xml: sheet([6, 24, 18, 26, 40, 10, 36, 12, 14, 14], out.join(''), after,
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'),
    rels: `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">${rels.join('')}</Relationships>`,
  };
}

function summarySheet(s) {
  const out = [];
  let n = 1;
  const push = (values, style) => out.push(rowXml(n++, values, style));
  push(['SUMMARY DEFECTA'], 3);
  push(['Periode', s.periode || '-'], 0);
  push(['Total Item', s.total], 0);
  push(['Total Store', s.stores], 0);

  const table = (title, label, list) => {
    n++;
    push([title], 3);
    push([label, 'Jumlah Item', 'Jumlah Store', '% Contribusi'], 1);
    for (const g of list) {
      const pct = { pct: g.count / s.total };
      push([g.name, g.count, g.stores, pct], 2);
    }
  };
  const grand = () => push(['TOTAL', s.total, s.stores, { pct: 1 }], 1);
  table('BY REGION', 'Region', s.byRegion); grand();
  table('BY CLUSTER', 'Cluster', s.byCluster); grand();

  // Matrix Brand (baris) x Cluster (kolom)
  n++;
  push(['BY BRAND x CLUSTER (Jumlah Item)'], 3);
  push(['Brand', ...s.clusterNames, 'TOTAL'], 1);
  for (const b of s.byBrand) {
    const line = s.matrix.get(b.name);
    push([b.name, ...s.clusterNames.map((c) => line.get(c) || 0), b.count], 2);
  }
  const clusterTotal = new Map(s.byCluster.map((g) => [g.name, g.count]));
  push(['TOTAL', ...s.clusterNames.map((c) => clusterTotal.get(c)), s.total], 1);
  n++;
  push(['TOP 10 STORE'], 3);
  push(['Nama Store', 'Store', 'Jumlah Item', '% Contribusi'], 1);
  for (const g of s.topStore)
    push([g.desc, g.name, g.count, { pct: g.count / s.total }], 2);
  // kolom A lebar, sisanya seragam (termasuk kolom cluster pada matrix)
  const widths = Array(Math.max(4, s.clusterNames.length + 2)).fill(15);
  widths[0] = 32;
  return sheet(widths, out.join(''),
    `<ignoredErrors><ignoredError sqref="B1:B${n}" numberStoredAsText="1"/></ignoredErrors>`);
}

const STYLES = `${HEAD}<styleSheet xmlns="${NS}/spreadsheetml/2006/main">` +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>' +
  '<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="13"/><color rgb="FF1F3864"/><name val="Calibri"/></font>' +
  '<font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/></patternFill></fill></fills>' +
  '<borders count="2"><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border></borders>' +
  '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7">' +
  '<xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf borderId="1" applyBorder="1"/><xf fontId="2" applyFont="1"/>' +
  '<xf fontId="3" borderId="1" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"/>' +
  '<xf numFmtId="164" fontId="1" fillId="2" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs></styleSheet>';

export function buildExcel(rows, summary) {
  const detail = detailSheet(rows);
  const R = `${NS}/officeDocument/2006/relationships`;
  const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${NS}/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}.worksheet+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="${CT}.worksheet+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>` +
      '<sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Detail" sheetId="2" r:id="rId2"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${R}/worksheet" Target="worksheets/sheet2.xml"/>` +
      `<Relationship Id="rId3" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', summarySheet(summary)],
    ['xl/worksheets/sheet2.xml', detail.xml],
    ['xl/worksheets/_rels/sheet2.xml.rels', detail.rels],
  ]);
}
