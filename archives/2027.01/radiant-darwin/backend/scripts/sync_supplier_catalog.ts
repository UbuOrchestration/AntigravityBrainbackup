import fs from 'fs';
import { getDb } from '../src/db.js';

const SCRATCH_DIR = 'C:/Users/Ubu/.gemini/antigravity/brain/480448e1-a537-4204-9b4f-cb5bfda403c3/scratch';
const OUT_MD = 'C:/Users/Ubu/.gemini/antigravity/brain/480448e1-a537-4204-9b4f-cb5bfda403c3/supplier_catalog.md';

async function run() {
  const db = await getDb();
  const items = [
    ...JSON.parse(fs.readFileSync(`${SCRATCH_DIR}/batch1.json`, 'utf8')),
    ...JSON.parse(fs.readFileSync(`${SCRATCH_DIR}/batch2.json`, 'utf8')),
    ...JSON.parse(fs.readFileSync(`${SCRATCH_DIR}/batch3.json`, 'utf8')),
  ];

  const now = new Date().toISOString();
  for (const it of items) {
    await db.run(
      `UPDATE supplier_catalog
       SET supplier_name = ?,
           supplier_url = ?,
           supplier_title = ?,
           supplier_model_no = ?,
           supplier_cost = ?,
           supplier_shipping = ?,
           delivery_days = ?,
           in_stock = ?,
           pack_size = ?,
           verification_status = ?,
           verified_at = ?,
           notes = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE ebay_item_id = ?`,
      [
        it.supplier_name,
        it.supplier_url,
        it.supplier_title,
        it.supplier_model_no,
        it.supplier_cost,
        it.supplier_shipping,
        it.delivery_days,
        it.in_stock,
        it.pack_size,
        it.verification_status,
        now,
        it.notes,
        it.ebay_item_id,
      ]
    );
  }

  const rows = await db.all('SELECT * FROM supplier_catalog ORDER BY ebay_price DESC');

  // Self-QC
  const bad: string[] = [];
  const flags: string[] = [];
  if (rows.length !== 18) bad.push(`Expected 18 rows, got ${rows.length}`);

  let md = `# Supplier Catalog — Active RV Listings\n\n`;
  md += `**Last Verified:** 2026-12-28 (Live Amazon.com checks via Chrome)  \n`;
  md += `**Fee Formula:** eBay Fee = \`(eBay Price × 13.25%) + $0.30\` | Net Profit = \`eBay Price - Supplier Cost - eBay Fee\` | ROI = \`Net Profit / Supplier Cost\`\n\n`;
  md += `| eBay ID | Live eBay Title | eBay Price | Supplier Link | Model | Supplier Cost | Est. eBay Fee | Net Profit | ROI | Delivery | Seller | Flags |\n`;
  md += `|---|---|---:|---|---|---:|---:|---:|---:|---|---|---|\n`;

  for (const r of rows) {
    for (const f of ['supplier_url', 'supplier_title', 'supplier_model_no', 'supplier_cost', 'delivery_days', 'in_stock', 'verified_at']) {
      if (r[f] == null || r[f] === '') bad.push(`${r.ebay_item_id}: missing ${f}`);
    }
    if (r.verification_status !== 'VERIFIED') bad.push(`${r.ebay_item_id}: status is ${r.verification_status}`);

    const ebayFee = r.ebay_price * 0.1325 + 0.30;
    const totalCost = r.supplier_cost + (r.supplier_shipping || 0);
    const netProfit = r.ebay_price - totalCost - ebayFee;
    const roi = (netProfit / totalCost) * 100;

    const itemFlags: string[] = [];
    if (netProfit < 0) itemFlags.push('🔴 LOSS');
    else if (roi < 15) itemFlags.push('🟡 Low ROI (<15%)');
    if (r.delivery_days > 5) itemFlags.push(`🟠 Slow (${r.delivery_days}d)`);
    if (itemFlags.length) flags.push(`${r.ebay_item_id} (${r.ebay_title.slice(0, 42)}): ${itemFlags.join(', ')} | eBay $${r.ebay_price.toFixed(2)} vs Cost $${totalCost.toFixed(2)} => Net $${netProfit.toFixed(2)} (${roi.toFixed(1)}%)`);

    const asin = r.supplier_url.split('/dp/')[1] || 'Link';
    const shortSeller = r.supplier_name.split('(')[0].trim();
    md += `| [${r.ebay_item_id}](https://www.ebay.com/itm/${r.ebay_item_id}) | ${r.ebay_title.replace(/\|/g, '-')} | $${r.ebay_price.toFixed(2)} | [${asin}](${r.supplier_url}) | ${r.supplier_model_no} | $${totalCost.toFixed(2)} | $${ebayFee.toFixed(2)} | $${netProfit.toFixed(2)} | ${roi.toFixed(1)}% | ${r.delivery_days}d | ${shortSeller} | ${itemFlags.join(' ') || '✅ OK'} |\n`;
  }

  fs.writeFileSync(OUT_MD, md);

  console.log(`Synced ${rows.length} rows to supplier_catalog & supplier_catalog.md`);
  console.log(bad.length ? 'QC FAIL:\n' + bad.join('\n') : 'QC PASS (18/18 VERIFIED)');
  console.log(`\nFlags (${flags.length}):`);
  flags.forEach(f => console.log(' - ' + f));
}

run().catch(e => console.log('FAIL: ' + e.message));
