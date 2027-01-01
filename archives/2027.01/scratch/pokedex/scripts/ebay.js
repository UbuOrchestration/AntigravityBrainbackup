/**
 * eBay Browse API Client (Active Listings <= 120 Days + Confirmed Card Photos)
 * Reuses existing EBAY_APP_ID / EBAY_CERT_ID from local .env or ../ebay-arbitrage/.env
 * without ever exposing secrets to the frontend.
 */

const fs = require('fs');
const path = require('path');

let cachedToken = null;
let cachedTokenExpiry = 0;

function loadEnvFile(envPath) {
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    vars[key] = val;
  }
  return vars;
}

function getEbayCredentials() {
  const localEnv = loadEnvFile(path.join(__dirname, '..', '.env'));
  const sharedEnv = loadEnvFile(path.join(__dirname, '..', '..', 'ebay-arbitrage', '.env'));

  const appId = process.env.EBAY_APP_ID || localEnv.EBAY_APP_ID || sharedEnv.EBAY_APP_ID || '';
  const certId = process.env.EBAY_CERT_ID || localEnv.EBAY_CERT_ID || sharedEnv.EBAY_CERT_ID || '';
  return { appId, certId, configured: Boolean(appId && certId) };
}

async function getAppAccessToken() {
  const now = Date.now();
  if (cachedToken && now < cachedTokenExpiry - 60000) {
    return cachedToken;
  }

  const { appId, certId, configured } = getEbayCredentials();
  if (!configured) {
    throw new Error('eBay API credentials not configured (EBAY_APP_ID / EBAY_CERT_ID).');
  }

  const basicAuth = Buffer.from(`${appId}:${certId}`).toString('base64');
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'https://api.ebay.com/oauth/api_scope'
    })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`eBay OAuth failed (${res.status}): ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExpiry = now + (Number(data.expires_in) || 7200) * 1000;
  return cachedToken;
}

const EXCLUDE_REGEX = /\b(proxy|replica|custom|reprint|fake|orica|metal card|gold foil|booster pack|booster box|empty box|code card|lot of|bundle|binder|sleeve|sleeves|toploader|display case|graded guard|stand only|jumbo|oversized)\b/i;

/**
 * Search active eBay listings (Pokemon Individual Cards category 183454)
 * filtered to listings posted within the past `windowDays` (default 120).
 */
async function searchActiveEbay120d(query, options = {}) {
  const windowDays = Number(options.windowDays) || 120;
  const limit = Math.min(Number(options.limit) || 50, 100);
  const excludeGraded = Boolean(options.excludeGraded);
  const mustContain = Array.isArray(options.mustContain) ? options.mustContain.map(s => String(s).toLowerCase()).filter(Boolean) : [];
  const mustExclude = Array.isArray(options.mustExclude) ? options.mustExclude.map(s => String(s).toLowerCase()).filter(Boolean) : [];
  const maxReasonablePrice = Number(options.maxReasonablePrice) || 2500;
  const token = await getAppAccessToken();

  const params = new URLSearchParams({
    q: query,
    category_ids: '183454', // CCG Individual Cards
    limit: String(limit),
    filter: 'buyingOptions:{FIXED_PRICE|AUCTION},itemLocationCountry:US'
  });

  const url = `https://api.ebay.com/buy/browse/v1/item_summary/search?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
      'Accept': 'application/json'
    }
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`eBay Browse search failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const rawItems = Array.isArray(data.itemSummaries) ? data.itemSummaries : [];
  const cutoffMs = Date.now() - windowDays * 24 * 60 * 60 * 1000;

  const filtered = [];
  for (const item of rawItems) {
    const title = item.title || '';
    const titleLower = title.toLowerCase();
    if (EXCLUDE_REGEX.test(title)) continue;
    if (excludeGraded && /\b(PSA|BGS|CGC|SGC|ACE|TAG)\s*\d+(\.\d)?\b/i.test(title)) continue;
    if (mustContain.some(tok => !titleLower.includes(tok))) continue;
    if (mustExclude.some(tok => titleLower.includes(tok))) continue;

    // Filter by itemCreationDate <= 120 days when present
    if (item.itemCreationDate) {
      const createdMs = Date.parse(item.itemCreationDate);
      if (!Number.isNaN(createdMs) && createdMs < cutoffMs) continue;
    }

    const priceVal = Number(item?.price?.value);
    const shippingVal = Number(item?.shippingOptions?.[0]?.shippingCost?.value || 0);
    if (!Number.isFinite(priceVal) || priceVal <= 0) continue;

    const totalPrice = Math.round((priceVal + (Number.isFinite(shippingVal) ? shippingVal : 0)) * 100) / 100;
    if (totalPrice > maxReasonablePrice) continue;
    const highResImage = item.image?.imageUrl
      ? item.image.imageUrl.replace(/s-l\d+\./i, 's-l1600.')
      : null;

    filtered.push({
      itemId: item.itemId,
      title,
      price: priceVal,
      shipping: Number.isFinite(shippingVal) ? shippingVal : 0,
      totalPrice,
      currency: item.price?.currency || 'USD',
      condition: item.condition || 'Unknown',
      itemCreationDate: item.itemCreationDate || null,
      itemWebUrl: item.itemWebUrl || null,
      imageUrl: highResImage || item.image?.imageUrl || null,
      thumbnailUrl: item.thumbnailImages?.[0]?.imageUrl || item.image?.imageUrl || null
    });
  }

  // Trim extreme top/bottom 10% outliers if sample >= 10 for cleaner active average
  const prices = filtered.map(i => i.totalPrice).sort((a, b) => a - b);
  let statsPrices = prices;
  if (prices.length >= 10) {
    const trim = Math.floor(prices.length * 0.1);
    statsPrices = prices.slice(trim, prices.length - trim);
  }

  const avg = statsPrices.length > 0
    ? Math.round((statsPrices.reduce((s, p) => s + p, 0) / statsPrices.length) * 100) / 100
    : null;
  const min = prices.length > 0 ? prices[0] : null;
  const max = prices.length > 0 ? prices[prices.length - 1] : null;

  return {
    query,
    windowDays,
    totalReturnedByEbay: rawItems.length,
    sampleSize: filtered.length,
    activeAvgPrice: avg,
    activeMinPrice: min,
    activeMaxPrice: max,
    fetchedAt: new Date().toISOString(),
    listings: filtered.slice(0, 20)
  };
}

module.exports = {
  getEbayCredentials,
  searchActiveEbay120d
};
