import axios from 'axios';
import fs from 'fs';
import { parseStringPromise } from 'xml2js';
import { ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';

const IDS = ['800275550933','800309766897','800309787269','800315496783','800315497340','800315497928','800315497988','800316639364','800316639522','800316639565','800316639735',
  '800273404258','800275550477','800275550530','800309787447','800309787489','800309787533','800355098096'];

async function getItem(id: string, token: string) {
  const xml = `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><ItemID>${id}</ItemID><DetailLevel>ReturnAll</DetailLevel><IncludeItemSpecifics>true</IncludeItemSpecifics></GetItemRequest>`;
  const r = await axios.post('https://api.ebay.com/ws/api.dll', xml, { headers: {
    'Content-Type': 'text/xml', 'X-EBAY-API-COMPATIBILITY-LEVEL': '967', 'X-EBAY-API-SITEID': '0',
    'X-EBAY-API-CALL-NAME': 'GetItem', 'X-EBAY-API-IAF-TOKEN': token } });
  const j: any = await parseStringPromise(r.data, { explicitArray: false });
  return j.GetItemResponse;
}

async function run() {
  const token = await ensureValidToken(loadConfig());
  const out: any[] = [];
  for (const id of IDS) {
    const res = await getItem(id, token);
    if (res.Ack === 'Failure') { out.push({ id, error: JSON.stringify(res.Errors) }); continue; }
    const it = res.Item;
    const nv = it.ItemSpecifics?.NameValueList;
    const spec: Record<string, string> = {};
    (Array.isArray(nv) ? nv : nv ? [nv] : []).forEach((n: any) => spec[n.Name] = Array.isArray(n.Value) ? n.Value.join('/') : n.Value);
    const pics = it.PictureDetails?.PictureURL;
    out.push({ id, title: it.Title, price: it.SellingStatus?.CurrentPrice?._, qty: it.Quantity, sold: it.SellingStatus?.QuantitySold,
      sku: it.SKU || '', cond: it.ConditionDisplayName, brand: spec.Brand, mpn: spec['Manufacturer Part Number'] || spec.MPN, upc: it.ProductListingDetails?.UPC || spec.UPC,
      pics: Array.isArray(pics) ? pics.length : pics ? 1 : 0, picUrl: Array.isArray(pics) ? pics[0] : pics, start: it.ListingDetails?.StartTime, desc: (it.Description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 140) });
  }
  fs.writeFileSync('C:/Users/Ubu/.gemini/antigravity/brain/480448e1-a537-4204-9b4f-cb5bfda403c3/scratch/live_rv_details.json', JSON.stringify(out, null, 2));
  out.forEach(o => console.log(o.error ? `${o.id} ERROR ${o.error}` : `${o.id} | $${o.price} | qty ${o.qty} (sold ${o.sold}) | ${o.cond} | ${o.brand}/${o.mpn}/${o.upc} | pics ${o.pics} | listed ${o.start?.slice(0,10)} | ${o.title}`));
}
run().catch(e => console.log('FAIL: ' + e.message));
