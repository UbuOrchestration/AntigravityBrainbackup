import { getActiveListings } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';

async function run() {
    const live = await getActiveListings(loadConfig());
    const item = live.find((l: any) => l.itemId === '800445365081');
    console.log(JSON.stringify(item, null, 2));
}
run().catch(e => console.log('FAIL: ' + e.message));
