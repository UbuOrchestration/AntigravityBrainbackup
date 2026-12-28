import axios from 'axios';
import fs from 'fs';
import { parseStringPromise } from 'xml2js';
import { ensureValidToken } from '../src/ebayApi.js';
import { loadConfig } from '../src/config.js';
import { getDb } from '../src/db.js';

async function orders(token: string) {
  const xml = `<?xml version="1.0" encoding="utf-8"?><GetOrdersRequest xmlns="urn:ebay:apis:eBLBaseComponents"><NumberOfDays>30</NumberOfDays><OrderRole>Seller</OrderRole><OrderStatus>All</OrderStatus></GetOrdersRequest>`;
  const r = await axios.post('https://api.ebay.com/ws/api.dll', xml, { headers: { 'Content-Type': 'text/xml', 'X-EBAY-API-COMPATIBILITY-LEVEL': '967', 'X-EBAY-API-SITEID': '0', 'X-EBAY-API-CALL-NAME': 'GetOrders', 'X-EBAY-API-IAF-TOKEN': token } });
  const j: any = await parseStringPromise(r.data, { explicitArray: false });
  const res = j.GetOrdersResponse;
  if (res.Ack === 'Failure') { console.log('ORDERS ERROR', JSON.stringify(res.Errors)); return; }
  let list = res.OrderArray?.Order || [];
  if (!Array.isArray(list)) list = [list];
  const mine = list.filter((o: any) => { const t = JSON.stringify(o.TransactionArray); return /80027555(0933|0530)|8003/.test(t); });
  console.log(`Orders last 30 days (all items): ${list.length}`);
  for (const o of list) {
    let tx = o.TransactionArray?.Transaction; if (!Array.isArray(tx)) tx = [tx];
    for (const t of tx) console.log(` ${o.CreatedTime?.slice(0,10)} | ${o.OrderStatus} | ${t.Item?.ItemID} | ${t.Item?.Title} | $${o.Total?._} | shipped: ${o.ShippedTime || 'NO'} | paid: ${o.PaidTime ? 'yes' : 'no'}`);
  }
}

async function sync() {
  const details: any[] = JSON.parse(fs.readFileSync('C:/Users/Ubu/.gemini/antigravity/brain/480448e1-a537-4204-9b4f-cb5bfda403c3/scratch/live_rv_details.json', 'utf8'));
  const db = await getDb();
  fs.copyFileSync('C:/Users/Ubu/Documents/antigravity/radiant-darwin/backend/data/database.sqlite', 'C:/Users/Ubu/Documents/antigravity/radiant-darwin/backend/data/database.sqlite.bak-2026-12-28');
  let n = 0;
  for (const d of details) {
    const row: any = await db.get('SELECT id FROM inventory WHERE ebay_item_id = ?', [d.id]);
    if (!row) continue;
    await db.run(`UPDATE inventory SET title = ?, optimized_title = ?, p_ebay = ?, quantity = ?, status = 'ON_HOLD', qc_status = 'NEEDS_SOURCE_VERIFICATION',
      qc_notes = 'Dec 28: live eBay listing differs from DB (title/price). DB synced to eBay. Supplier source + cost NOT verified - do not auto-order/reprice.' WHERE id = ?`,
      [d.title, d.title, parseFloat(d.price), d.qty, row.id]);
    n++;
  }
  console.log(`DB synced to eBay for ${n} rows (backup saved). Status set ON_HOLD.`);
}

async function run() {
  const token = await ensureValidToken(loadConfig());
  await orders(token);
  if (process.env.DO_SYNC === '1') await sync();
}
run().catch(e => console.log('FAIL: ' + e.message));
