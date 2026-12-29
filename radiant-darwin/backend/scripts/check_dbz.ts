import { getActiveListings, ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';

async function run() {
  await ensureValidToken(loadConfig());
  const live = await getActiveListings(loadConfig());
  const matches = live.filter((l: any) => /dragon|budokai|tenkaichi|coop/i.test(l.title));
  console.log(`Total live listings: ${live.length} | Matches: ${matches.length}`);
  matches.forEach((m: any) => console.log(JSON.stringify(m)));
}
run().catch(e => console.log('FAIL: ' + e.message));
