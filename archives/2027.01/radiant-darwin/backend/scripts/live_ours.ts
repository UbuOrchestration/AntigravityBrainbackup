import { getActiveListings, ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';
import { getDb } from '../src/db.js';

async function run() {
    await ensureValidToken(loadConfig());
    const live = await getActiveListings(loadConfig());
    const db = await getDb();
    for (const l of live.filter((x: any) => x.quantityAvailable > 0)) {
        const r: any = await db.get('SELECT sku,status,title,p_ebay,p_source,source_url,valid_image_urls,last_audited FROM inventory WHERE ebay_item_id = ?', [l.itemId]);
        if (!r) continue;
        const imgs = JSON.parse(r.valid_image_urls || '[]').length;
        console.log(`${l.itemId} | qty ${l.quantityAvailable} | eBay: ${l.title} | DB: ${r.title} | $${r.p_ebay} cost $${r.p_source} | imgs ${imgs} | ${r.status} | audited ${r.last_audited}`);
    }
}
run().catch(e => console.log('FAIL: ' + e.message));
