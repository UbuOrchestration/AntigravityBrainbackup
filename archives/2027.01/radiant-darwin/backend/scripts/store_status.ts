import { getActiveListings, ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';
import { getDb } from '../src/db.js';

async function run() {
    try { await ensureValidToken(loadConfig()); } catch (e: any) { console.log('AUTH_FAIL: ' + e.message); return; }
    const live = await getActiveListings(loadConfig());
    const db = await getDb();
    const rows = await db.all('SELECT ebay_item_id, sku, status, quantity FROM inventory WHERE ebay_item_id IS NOT NULL');
    const ours = new Set(rows.map((r: any) => r.ebay_item_id));
    const rv = /camco|valterra|lippert|progressive|bougerv|eaz|curt |dometic|stromberg|aroma|rv |sewer|leveling/i;
    const mineDb = live.filter((l: any) => ours.has(l.itemId));
    const rvOther = live.filter((l: any) => !ours.has(l.itemId) && rv.test(l.title));
    const personal = live.filter((l: any) => !ours.has(l.itemId) && !rv.test(l.title));
    const q = (a: any[]) => a.filter(l => l.quantityAvailable > 0).length;
    console.log(`TOTAL live on eBay: ${live.length}`);
    console.log(`RV in our DB: ${mineDb.length} (qty>0: ${q(mineDb)})`);
    console.log(`RV NOT in DB: ${rvOther.length} (qty>0: ${q(rvOther)})`);
    rvOther.filter(l => l.quantityAvailable > 0).forEach(l => console.log(`   LIVE ${l.itemId} | ${l.title}`));
    console.log(`Personal/other: ${personal.length} (qty>0: ${q(personal)})`);
    const st: Record<string, number> = {};
    rows.forEach((r: any) => st[r.status] = (st[r.status] || 0) + 1);
    console.log('DB status counts:', JSON.stringify(st));
}
run().catch(e => console.log('FAIL: ' + e.message));
