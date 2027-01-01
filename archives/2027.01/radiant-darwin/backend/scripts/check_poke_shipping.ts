import axios from 'axios';
import { parseStringPromise } from 'xml2js';
import { ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';

async function run() {
  const token = await ensureValidToken(loadConfig());
  const xml = `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><ItemID>801059757530</ItemID><DetailLevel>ReturnAll</DetailLevel></GetItemRequest>`;
  const r = await axios.post('https://api.ebay.com/ws/api.dll', xml, {
    headers: { 'Content-Type': 'text/xml', 'X-EBAY-API-COMPATIBILITY-LEVEL': '967', 'X-EBAY-API-SITEID': '0', 'X-EBAY-API-CALL-NAME': 'GetItem', 'X-EBAY-API-IAF-TOKEN': token },
  });
  const j: any = await parseStringPromise(r.data, { explicitArray: false });
  const it = j.GetItemResponse.Item;
  console.log('BestOfferDetails:', JSON.stringify(it.BestOfferDetails));
  console.log('ShippingDetails:', JSON.stringify(it.ShippingDetails?.ShippingServiceOptions));
  console.log('SellerProfiles:', JSON.stringify(it.SellerProfiles));
}
run().catch(e => console.log('FAIL: ' + e.message));
