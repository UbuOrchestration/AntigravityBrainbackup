import { getActiveListings, ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';
import { getDb } from '../src/db.js';

async function run() {
    const config = loadConfig();
    try {
        await ensureValidToken(config);
    } catch (e: any) {
        console.log('AUTH_FAIL: ' + e.message);
        return;
    }
    const live = await getActiveListings(loadConfig());
    const db = await getDb();
    const ours = new Set((await db.all('SELECT ebay_item_id FROM inventory WHERE ebay_item_id IS NOT NULL')).map((r: any) => r.ebay_item_id));
    const mine = live.filter((l: any) => ours.has(l.itemId));
    const notMine = live.filter((l: any) => !ours.has(l.itemId));
    console.log(`Live total: ${live.length} | Ours (in DB): ${mine.length} | Not ours: ${notMine.length}`);
    console.log('OURS with qty>0:', mine.filter((l: any) => l.quantityAvailable > 0).length);
    console.log('NOT OURS (will be untouched):');
    for (const l of notMine) console.log(` - ${l.itemId} | qty ${l.quantityAvailable} | ${l.title}`);
}
run().catch(console.error);
