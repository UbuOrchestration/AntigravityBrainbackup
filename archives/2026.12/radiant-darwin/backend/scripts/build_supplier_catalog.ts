import fs from 'fs';
import { getDb } from '../src/db.js';

const SCRATCH = 'C:/Users/Ubu/.gemini/antigravity/brain/480448e1-a537-4204-9b4f-cb5bfda403c3/scratch/live_rv_details.json';
const OUT_MD = 'C:/Users/Ubu/.gemini/antigravity/brain/480448e1-a537-4204-9b4f-cb5bfda403c3/supplier_catalog.md';

function modelFromTitle(t: string, mpn?: string): string {
  if (mpn && mpn !== 'undefined') return mpn;
  const m = t.match(/\b(\d{2}[A-Z]-\d-[A-Z]{2}|[A-Z]{1,4}-?\d{2,}[A-Z0-9-]*|\d{4,6})\b/g);
  const cand = (m || []).filter(x => !/^(2026|2025|9000|4000|5000)$/.test(x));
  return cand.length ? cand[0] : '';
}
function brandFromTitle(t: string, b?: string): string {
  if (b && !['undefined', 'Unknown'].includes(b)) return b;
  const known = ['Camco', 'Valterra', 'Progressive Industries', 'EternaBond', 'Mr. Heater', 'Happy Campers', 'Unique RV'];
  return known.find(k => t.toLowerCase().includes(k.toLowerCase())) || t.split(' ')[0];
}

async function run() {
  const db = await getDb();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS supplier_catalog (
      ebay_item_id TEXT PRIMARY KEY,
      ebay_title TEXT NOT NULL,
      ebay_price REAL,
      ebay_qty INTEGER,
      brand TEXT,
      model_no TEXT,              -- from eBay MPN or the model number in the title (label only; not proof)
      supplier_name TEXT,         -- e.g. Camco (Amazon storefront)
      supplier_url TEXT,
      supplier_title TEXT,
      supplier_model_no TEXT,
      supplier_cost REAL,         -- item price
      supplier_shipping REAL,
      delivery_days INTEGER,
      in_stock INTEGER,           -- 1/0, NULL = unknown
      pack_size TEXT,
      verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED',  -- UNVERIFIED | VERIFIED | MISMATCH | OUT_OF_STOCK
      verified_at TEXT,
      legacy_source_url TEXT,     -- old DB link, known NOT to match for most rows; reference only
      legacy_cost REAL,
      notes TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );`);

  const d: any[] = JSON.parse(fs.readFileSync(SCRATCH, 'utf8'));
  for (const x of d) {
    if (x.error) continue;
    const legacy: any = await db.get('SELECT source_url, p_source FROM inventory WHERE ebay_item_id = ?', [x.id]);
    await db.run(`INSERT INTO supplier_catalog (ebay_item_id, ebay_title, ebay_price, ebay_qty, brand, model_no, legacy_source_url, legacy_cost, notes)
      VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(ebay_item_id) DO UPDATE SET ebay_title=excluded.ebay_title, ebay_price=excluded.ebay_price, ebay_qty=excluded.ebay_qty,
        brand=excluded.brand, model_no=excluded.model_no, updated_at=CURRENT_TIMESTAMP`,
      [x.id, x.title, parseFloat(x.price), x.qty, brandFromTitle(x.title, x.brand), modelFromTitle(x.title, x.mpn),
       legacy?.source_url ?? null, legacy?.p_source ?? null, 'Supplier not yet looked up. Do not order from legacy link.']);
  }

  const rows = await db.all('SELECT * FROM supplier_catalog ORDER BY brand, ebay_title');
  let md = `# Supplier Catalog - Active RV Listings\n\nLast built: 2026-12-28. One row per live RV listing. A row only counts as VERIFIED when supplier link, title, model, cost, stock and delivery are all filled in from the actual supplier page.\n\n`;
  md += `Rule: source from the manufacturer's own storefront on Amazon (e.g. Camco) when possible. Supplier title/model must match ours.\n\n`;
  md += `| eBay ID | Our eBay title | Price | Qty | Model (label) | Supplier link | Supplier cost | Status |\n|---|---|---|---|---|---|---|---|\n`;
  for (const r of rows) {
    md += `| [${r.ebay_item_id}](https://www.ebay.com/itm/${r.ebay_item_id}) | ${r.ebay_title.replace(/\|/g, '-')} | $${(r.ebay_price ?? 0).toFixed(2)} | ${r.ebay_qty} | ${r.model_no || '-'} | ${r.supplier_url ? `[link](${r.supplier_url})` : '-'} | ${r.supplier_cost != null ? '$' + r.supplier_cost.toFixed(2) : '-'} | ${r.verification_status} |\n`;
  }
  fs.writeFileSync(OUT_MD, md);

  // Self-QC
  const bad: string[] = [];
  if (rows.length !== d.filter(x => !x.error).length) bad.push(`row count ${rows.length} != ${d.length}`);
  for (const r of rows) {
    if (!r.ebay_title || r.ebay_price == null || !r.ebay_qty) bad.push(`${r.ebay_item_id}: missing eBay data`);
    if (r.verification_status === 'VERIFIED') {
      for (const f of ['supplier_url', 'supplier_title', 'supplier_model_no', 'supplier_cost', 'delivery_days', 'in_stock', 'verified_at'])
        if (r[f] == null || r[f] === '') bad.push(`${r.ebay_item_id}: VERIFIED but ${f} empty`);
    }
  }
  const counts: Record<string, number> = {};
  rows.forEach((r: any) => counts[r.verification_status] = (counts[r.verification_status] || 0) + 1);
  console.log(`Catalog rows: ${rows.length} | status: ${JSON.stringify(counts)}`);
  console.log(bad.length ? 'QC FAIL:\n' + bad.join('\n') : 'QC PASS');
  rows.forEach((r: any) => console.log(` ${r.ebay_item_id} | ${r.brand} | model ${r.model_no || '-'} | ${r.ebay_title.slice(0, 60)}`));
}
run().catch(e => console.log('FAIL: ' + e.message));
