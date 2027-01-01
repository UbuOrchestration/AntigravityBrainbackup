import axios from 'axios';
import { parseStringPromise } from 'xml2js';
import { ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';

async function getPage(page: number, token: string) {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ActiveList>
    <Include>true</Include>
    <Pagination>
      <EntriesPerPage>200</EntriesPerPage>
      <PageNumber>${page}</PageNumber>
    </Pagination>
  </ActiveList>
</GetMyeBaySellingRequest>`;
  const r = await axios.post('https://api.ebay.com/ws/api.dll', xml, {
    headers: {
      'Content-Type': 'text/xml',
      'X-EBAY-API-COMPATIBILITY-LEVEL': '967',
      'X-EBAY-API-SITEID': '0',
      'X-EBAY-API-CALL-NAME': 'GetMyeBaySelling',
      'X-EBAY-API-IAF-TOKEN': token,
    },
  });
  const j: any = await parseStringPromise(r.data, { explicitArray: false });
  return j.GetMyeBaySellingResponse;
}

async function run() {
  const token = await ensureValidToken(loadConfig());
  let page = 1;
  let totalPages = 1;
  const all: any[] = [];
  do {
    const res = await getPage(page, token);
    const active = res.ActiveList;
    if (!active) break;
    totalPages = parseInt(active.PaginationResult?.TotalNumberOfPages || '1', 10);
    let items = active.ItemArray?.Item || [];
    if (!Array.isArray(items)) items = [items];
    all.push(...items);
    page++;
  } while (page <= totalPages);

  const poke = all.filter((i: any) => /pokemon/i.test(i.Title || '') && parseInt(i.QuantityAvailable || '0', 10) > 0);
  console.log(`Total active items: ${all.length} | Active Pokemon (qty>0): ${poke.length}`);
  const summary = poke.map((i: any) => {
    const price = parseFloat(i.SellingStatus?.CurrentPrice?._ || i.BuyItNowPrice?._ || '0');
    const ship = parseFloat(i.ShippingDetails?.ShippingServiceOptions?.ShippingServiceCost?._ || '0');
    const watch = parseInt(i.WatchCount || '0', 10);
    return { id: i.ItemID, title: i.Title, price, ship, total: +(price + ship).toFixed(2), watch, sku: i.SKU || '' };
  });
  summary.sort((a, b) => b.total - a.total);
  console.log(`Price range: $${summary[summary.length-1]?.total} to $${summary[0]?.total} | Total watchers: ${summary.reduce((s, x) => s + x.watch, 0)}`);
  console.log('Top 15 by total price:');
  summary.slice(0, 15).forEach(x => console.log(` ${x.id} | $${x.price.toFixed(2)} + $${x.ship.toFixed(2)} ship = $${x.total.toFixed(2)} | watch:${x.watch} | ${x.title}`));
  console.log('Bottom 10 by total price:');
  summary.slice(-10).forEach(x => console.log(` ${x.id} | $${x.price.toFixed(2)} + $${x.ship.toFixed(2)} ship = $${x.total.toFixed(2)} | watch:${x.watch} | ${x.title}`));
}
run().catch(e => console.log('FAIL: ' + e.message));
