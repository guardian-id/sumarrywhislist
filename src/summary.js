// Nama kolom JSON yang diterima (huruf besar/kecil, spasi, _ diabaikan)
const ALIAS = {
  region: 'region', cluster: 'cluster', brand: 'brand',
  store: 'store', storename: 'store', namastore: 'store',
  desc: 'desc', // Desc = nama store
  description: 'description', deskripsi: 'description', // deskripsi produk
  periode: 'periode', period: 'periode',
  tanggal: 'tanggal', date: 'tanggal',
  linkphoto: 'link', linkfoto: 'link', photo: 'link', foto: 'link', link: 'link',
};

export function normalize(body) {
  const list = Array.isArray(body) ? body : body?.body || body?.data || body?.items || body?.value || [];
  const keyMap = new Map(); // cache: nama kolom asli -> field
  const rows = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = { region: '', cluster: '', brand: '', description: '', store: '', desc: '', periode: '', tanggal: '', link: '' };
    let filled = false;
    for (const k in item) {
      let field = keyMap.get(k);
      if (field === undefined) {
        field = ALIAS[k.toLowerCase().replace(/[\s_\-]/g, '')] || null;
        keyMap.set(k, field);
      }
      if (!field) continue;
      let v = item[k];
      if (v && typeof v === 'object') v = v.Value ?? v.Url ?? ''; // kolom choice SharePoint
      v = v == null ? '' : String(v).trim();
      if (v) { r[field] = v; filled = true; }
    }
    if (filled) rows.push(r);
  }
  return rows;
}

// Satu kali loop untuk semua hitungan
export function summarize(rows) {
  const region = new Map(), cluster = new Map(), brand = new Map(), store = new Map();
  const periode = new Set();
  const storeName = new Map(); // kode store -> nama store (kolom Desc)
  const matrix = new Map(); // brand -> (cluster -> jumlah)
  const add = (map, key, storeName) => {
    let g = map.get(key);
    if (!g) map.set(key, (g = { name: key, count: 0, stores: new Set() }));
    g.count++;
    if (storeName) g.stores.add(storeName);
  };
  for (const r of rows) {
    const toko = r.store || r.desc; // kode store, cadangan: nama store
    if (toko) storeName.set(toko, r.desc);
    add(region, r.region || '(kosong)', toko);
    add(cluster, r.cluster || '(kosong)', toko);
    add(brand, r.brand || '(kosong)', toko);
    if (toko) add(store, toko, toko);
    const b = r.brand || '(kosong)', c = r.cluster || '(kosong)';
    let line = matrix.get(b);
    if (!line) matrix.set(b, (line = new Map()));
    line.set(c, (line.get(c) || 0) + 1);
    if (r.periode) periode.add(r.periode);
  }
  const sorted = (map) => [...map.values()]
    .map((g) => ({ name: g.name, count: g.count, stores: g.stores.size }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));

  return {
    total: rows.length,
    matrix,
    // urutan natural: CLUSTER 2 sebelum CLUSTER 10
    clusterNames: [...cluster.keys()].sort(new Intl.Collator('id', { numeric: true }).compare),
    stores: store.size,
    periode: [...periode].join(', '),
    byRegion: sorted(region),
    byCluster: sorted(cluster),
    byBrand: sorted(brand),
    topStore: sorted(store).slice(0, 10).map((g) => ({ ...g, desc: storeName.get(g.name) || '' })),
  };
}
