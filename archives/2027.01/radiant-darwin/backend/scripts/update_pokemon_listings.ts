import axios from 'axios';
import { parseStringPromise } from 'xml2js';
import { ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';

async function callApi(callName: string, body: string, token: string) {
  const xml = `<?xml version="1.0" encoding="utf-8"?><${callName}Request xmlns="urn:ebay:apis:eBLBaseComponents">${body}</${callName}Request>`;
  const r = await axios.post('https://api.ebay.com/ws/api.dll', xml, {
    headers: {
      'Content-Type': 'text/xml',
      'X-EBAY-API-COMPATIBILITY-LEVEL': '967',
      'X-EBAY-API-SITEID': '0',
      'X-EBAY-API-CALL-NAME': callName,
      'X-EBAY-API-IAF-TOKEN': token,
    },
  });
  const j: any = await parseStringPromise(r.data, { explicitArray: false });
  return j[`${callName}Response`];
}

async function run() {
  const token = await ensureValidToken(loadConfig());
  let page = 1;
  let totalPages = 1;
  const all: any[] = [];
  do {
    const res = await callApi(
      'GetMyeBaySelling',
      `<ActiveList><Include>true</Include><Pagination><EntriesPerPage>200</EntriesPerPage><PageNumber>${page}</PageNumber></Pagination></ActiveList>`,
      token
    );
    const active = res.ActiveList;
    if (!active) break;
    totalPages = parseInt(active.PaginationResult?.TotalNumberOfPages || '1', 10);
    let items = active.ItemArray?.Item || [];
    if (!Array.isArray(items)) items = [items];
    all.push(...items);
    page++;
  } while (page <= totalPages);

  const poke = all.filter((i: any) => /pokemon/i.test(i.Title || '') && parseInt(i.QuantityAvailable || '0', 10) > 0);
  console.log(`Updating ${poke.length} active Pokemon listings...`);

  let ok = 0;
  let fail = 0;
  const failures: string[] = [];

  for (const item of poke) {
    const id = item.ItemID;
    const price = parseFloat(item.SellingStatus?.CurrentPrice?._ || item.BuyItNowPrice?._ || '0');
    const under20 = price <= 20.0;

    const shippingXml = under20
      ? `<ShippingDetails>
          <ShippingType>Flat</ShippingType>
          <ShippingServiceOptions>
            <ShippingServicePriority>1</ShippingServicePriority>
            <ShippingService>US_eBayStandardEnvelope</ShippingService>
            <ShippingServiceCost currencyID="USD">1.49</ShippingServiceCost>
          </ShippingServiceOptions>
        </ShippingDetails>`
      : '';

    const body = `<Item>
      <ItemID>${id}</ItemID>
      <BestOfferDetails><BestOfferEnabled>true</BestOfferEnabled></BestOfferDetails>
      ${shippingXml}
    </Item>`;

    try {
      const res = await callApi('ReviseFixedPriceItem', body, token);
      if (res.Ack === 'Success' || res.Ack === 'Warning') {
        ok++;
      } else {
        fail++;
        const err = Array.isArray(res.Errors) ? res.Errors.map((e: any) => e.ShortMessage).join('; ') : res.Errors?.ShortMessage || JSON.stringify(res.Errors);
        failures.push(`${id} (${item.Title?.slice(0, 40)}): ${err}`);
      }
    } catch (e: any) {
      fail++;
      failures.push(`${id}: ${e.message}`);
    }
  }

  console.log(`DONE: ${ok} succeeded, ${fail} failed out of ${poke.length}.`);
  if (failures.length) {
    console.log('Failures:');
    failures.slice(0, 15).forEach(f => console.log(' - ' + f));
  }

  // Self-QC spot check on first item
  if (poke.length > 0) {
    const verify = await callApi('GetItem', `<ItemID>${poke[0].ItemID}</ItemID><DetailLevel>ReturnAll</DetailLevel>`, token);
    const it = verify.Item;
    console.log(`QC Verify [${poke[0].ItemID}]: BestOffer=${it?.BestOfferDetails?.BestOfferEnabled} | Ship=$${it?.ShippingDetails?.ShippingServiceOptions?.ShippingServiceCost?._}`);
  }
}

run().catch(e => console.log('FAIL: ' + e.message));
