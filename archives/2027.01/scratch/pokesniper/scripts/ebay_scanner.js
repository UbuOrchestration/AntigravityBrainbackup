/**
 * PokéSniper Live eBay Browse API Sealed Radar Scanner
 *
 * Uses local EBAY_APP_ID / EBAY_CERT_ID from local .env, ../ebay-arbitrage/.env, or radiant-darwin/.env
 * Never exposes secrets to client responses. Every returned listing includes its direct `productUrl`
 * (`https://www.ebay.com/itm/...`) so the user can Buy It Now or Submit Offer immediately in 1 click.
 */

const fs = require('fs');
const path = require('path');
const { MODERN_SETS, SEALED_FORMATS, getSetByCode } = require('./catalog');
const { classifySealedListing } = require('./classifier');
const { scanLivePoshmark } = require('./poshmark_scanner');
const { refreshCompletedSalesCache } = require('./sold_comps');

const BROWSER_LISTINGS_FILE = path.join(__dirname, '..', 'data', 'browser_market_listings.json');

function loadExternalBrowserListings() {
  try {
    if (!fs.existsSync(BROWSER_LISTINGS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(BROWSER_LISTINGS_FILE, 'utf8'));
    const arr = Array.isArray(parsed) ? parsed : (parsed.listings || []);
    return arr.map(raw => ({
      itemId: `${String(raw.marketplace || 'ext').toLowerCase()}-${raw.itemId}`,
      marketplace: raw.marketplace || 'Mercari',
      title: raw.title || '',
      price: Number(raw.price || 0),
      shipping: raw.shipping !== null && raw.shipping !== undefined ? Number(raw.shipping) : 6.99,
      shippingEstimated: raw.shippingEstimated !== false,
      condition: raw.condition || 'New',
      buyingOptions: raw.buyingOptions || ['FIXED_PRICE', 'BEST_OFFER'], // Mercari & Depop both support Make Offer
      itemWebUrl: raw.itemWebUrl,
      imageUrl: raw.imageUrl || null,
      sellerUsername: raw.sellerUsername || `${raw.marketplace || 'Closet'} Seller`,
      sellerFeedbackPct: 100,
      sellerFeedbackScore: 25,
      itemLocation: 'US',
      itemCreationDate: raw.itemCreationDate || parsed.collectedAt || null
    }));
  } catch (err) {
    console.warn('[EXTERNAL] Failed reading browser_market_listings.json:', err.message);
    return [];
  }
}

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
    vars[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return vars;
}

function getEbayCredentials() {
  const localEnv = loadEnvFile(path.join(__dirname, '..', '.env'));
  const sharedEnv = loadEnvFile(path.join(__dirname, '..', '..', 'ebay-arbitrage', '.env'));
  const radiantEnv = loadEnvFile('C:\\Users\\Ubu\\Documents\\antigravity\\radiant-darwin\\.env');

  const appId = process.env.EBAY_APP_ID || process.env.EBAY_CLIENT_ID ||
    localEnv.EBAY_APP_ID || sharedEnv.EBAY_APP_ID || radiantEnv.EBAY_CLIENT_ID || '';
  const certId = process.env.EBAY_CERT_ID || process.env.EBAY_CLIENT_SECRET ||
    localEnv.EBAY_CERT_ID || sharedEnv.EBAY_CERT_ID || radiantEnv.EBAY_CLIENT_SECRET || '';

  return { appId, certId, configured: Boolean(appId && certId) };
}

async function getAppAccessToken() {
  const now = Date.now();
  if (cachedToken && now < cachedTokenExpiry - 60000) {
    return cachedToken;
  }

  const { appId, certId, configured } = getEbayCredentials();
  if (!configured) {
    throw new Error('Local eBay API credentials not found in ../ebay-arbitrage/.env');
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
    throw new Error(`eBay OAuth failed (${res.status}): ${text.slice(0, 180)}`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExpiry = now + (Number(data.expires_in) || 7200) * 1000;
  return cachedToken;
}

async function queryEbayBrowse(query, { limit = 25, sort = 'price', minPrice = 14, maxPrice = 360 } = {}) {
  const token = await getAppAccessToken();
  const filterParts = [
    'buyingOptions:{FIXED_PRICE|BEST_OFFER}',
    'itemLocationCountry:US',
    `price:[${minPrice}..${maxPrice}]`,
    'priceCurrency:USD'
  ];

  const params = new URLSearchParams({
    q: query,
    category_ids: '2536', // Collectible Card Games (covers 183456 Sealed Boxes, ETBs, Bundles, UPCs)
    limit: String(limit),
    filter: filterParts.join(',')
  });
  if (sort) params.set('sort', sort);

  const res = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?${params.toString()}`, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
      'Accept': 'application/json'
    }
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`eBay search failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  const summaries = Array.isArray(data.itemSummaries) ? data.itemSummaries : [];

  return summaries.map(item => {
    const price = Number(item?.price?.value || 0);
    const shipping = Number(item?.shippingOptions?.[0]?.shippingCost?.value || 0);
    const highResImage = item.image?.imageUrl
      ? item.image.imageUrl.replace(/s-l\d+\./i, 's-l800.')
      : (item.thumbnailImages?.[0]?.imageUrl || null);

    // Strip tracking query noise while preserving clean direct product sales page URL
    let cleanUrl = item.itemWebUrl || '';
    if (cleanUrl.includes('?')) {
      cleanUrl = cleanUrl.split('?')[0];
    }

    return {
      // Normalize variation IDs (v1|123456789|555 -> 123456789) so multi-variation listings never duplicate
      itemId: (cleanUrl.match(/\/itm\/(\d+)/)?.[1]) || item.itemId,
      marketplace: 'eBay US',
      title: item.title || '',
      price,
      shipping: Number.isFinite(shipping) ? shipping : 0,
      condition: item.condition || 'New',
      buyingOptions: item.buyingOptions || ['FIXED_PRICE'],
      itemWebUrl: cleanUrl || item.itemWebUrl,
      imageUrl: highResImage,
      sellerUsername: item.seller?.username || 'eBay Seller',
      sellerFeedbackPct: item.seller?.feedbackPercentage ? Number(item.seller.feedbackPercentage) : 100,
      sellerFeedbackScore: item.seller?.feedbackScore ? Number(item.seller.feedbackScore) : null,
      itemLocation: item.itemLocation?.stateOrProvince
        ? `${item.itemLocation.stateOrProvince}, US`
        : 'US',
      itemCreationDate: item.itemCreationDate || null
    };
  });
}

/**
 * Builds targeted live search queries for a set using valid eBay Browse API syntax (no literal "OR")
 * so every format (Booster Box, PC/Standard ETB, Booster Bundle, UPC) returns real US Buy-It-Now inventory.
 */
function buildQueriesForSet(setObj) {
  const alias = setObj.searchAlias;
  const queries = [
    {
      q: `Pokemon ${alias} Elite Trainer Box Sealed -Japanese -Korean -Case`,
      limit: 22,
      sort: 'price',
      minPrice: 22,
      maxPrice: 360
    },
    {
      q: `Pokemon ${alias} Booster Bundle Sealed -Japanese -Korean -Case`,
      limit: 18,
      sort: 'price',
      minPrice: 16,
      maxPrice: 130
    }
  ];

  if (setObj.isSpecialSet) {
    queries.push({
      q: `Pokemon ${alias} Premium Collection Sealed -Japanese -Korean -Case`,
      limit: 16,
      sort: 'price',
      minPrice: 25,
      maxPrice: 380
    });
  } else {
    queries.push({
      q: `Pokemon ${alias} Booster Box 36 Sealed -Japanese -Korean -Case`,
      limit: 22,
      sort: 'price',
      minPrice: 75,
      maxPrice: 320
    });
  }
  return queries;
}

/**
 * Runs a full live eBay Sealed Snipedex Scan across all 23 modern sets (or a single setCode)
 */
async function runLiveSealedScan({ setCode = null, userDismissedIds = [] } = {}) {
  const dismissedSet = new Set(userDismissedIds);
  const setsToScan = setCode
    ? [getSetByCode(setCode)].filter(Boolean)
    : MODERN_SETS;

  const jobs = [];
  for (const s of setsToScan) {
    for (const qSpec of buildQueriesForSet(s)) {
      jobs.push({ setObj: s, ...qSpec });
    }
  }

  // Add 3 explicit trap-sweep queries on full scan so live eBay empty boxes & fake 151 booster boxes
  // are actively caught and shown in the Blocked Junk & Counterfeit Shield tab!
  if (!setCode) {
    const sv151 = getSetByCode('SV03.5');
    const sv10 = getSetByCode('SV10');
    const sv85 = getSetByCode('SV08.5');
    if (sv151) jobs.push({ setObj: sv151, q: 'Pokemon 151 Booster Box 36 Packs', limit: 10, sort: 'price', minPrice: 15, maxPrice: 95 });
    if (sv10) jobs.push({ setObj: sv10, q: 'Pokemon Destined Rivals Elite Trainer Box Empty', limit: 8, sort: 'price', minPrice: 5, maxPrice: 45 });
    if (sv85) jobs.push({ setObj: sv85, q: 'Pokemon Prismatic Evolutions Elite Trainer Box No Packs', limit: 8, sort: 'price', minPrice: 5, maxPrice: 45 });
  }

  const collectedPairs = [];
  let rawFetchedCount = 0;

  // 1. Live eBay US Browse API Sweep
  const CONCURRENCY = 8;
  for (let i = 0; i < jobs.length; i += CONCURRENCY) {
    const slice = jobs.slice(i, i + CONCURRENCY);
    await Promise.all(slice.map(async (job) => {
      try {
        const rawItems = await queryEbayBrowse(job.q, job);
        rawFetchedCount += rawItems.length;
        for (const raw of rawItems) {
          collectedPairs.push({ raw, setObj: job.setObj });
        }
      } catch (err) {
        console.warn(`[SCANNER] Query warning (${job.setObj.code}):`, err.message);
      }
    }));
  }

  // 2. Live Poshmark US Closet Sweep + Browser-Verified Mercari & Depop Listings
  const targetSetFilter = setCode ? setCode.toUpperCase() : null;
  let poshItems = [];
  try {
    poshItems = await scanLivePoshmark();
  } catch (err) {
    console.warn('[POSHMARK] Live scan warning:', err.message);
  }
  const externalItems = loadExternalBrowserListings();

  for (const raw of [...poshItems, ...externalItems]) {
    rawFetchedCount += 1;
    const hinted = targetSetFilter ? getSetByCode(targetSetFilter) : null;
    if (targetSetFilter) {
      // Only include matching set when doing single-set scan
      collectedPairs.push({ raw, setObj: hinted });
    } else {
      collectedPairs.push({ raw, setObj: null });
    }
  }

  // Pass 1: Fetch verified Completed-Sales Clearing Prices (`soldCache`) + find Lowest Live eBay US BIN Floor per (setCode + formatId)
  const soldCache = await refreshCompletedSalesCache({ force: false });
  const soldByKey = soldCache.bySetFormat || {};

  const ebayLowestByKey = {};
  const blockedMap = new Map();

  for (const { raw, setObj } of collectedPairs) {
    const pre = classifySealedListing(raw, setObj, dismissedSet);
    if (pre.status === 'CLEAN_RADAR' || pre.status === 'MARKET_WATCH') {
      const bKey = `${pre.item.setCode}::${pre.item.formatId}`;
      if ((raw.marketplace || 'eBay US') === 'eBay US') {
        if (!ebayLowestByKey[bKey] || pre.item.landedPrice < ebayLowestByKey[bKey].landedPrice) {
          ebayLowestByKey[bKey] = {
            landedPrice: pre.item.landedPrice,
            productUrl: pre.item.productUrl,
            title: pre.item.title
          };
        }
      }
    } else if (pre.status === 'BLOCKED_JUNK') {
      const bid = String(raw.itemId);
      if (!blockedMap.has(bid)) {
        blockedMap.set(bid, {
          id: bid,
          title: raw.title,
          productUrl: raw.itemWebUrl,
          imageUrl: raw.imageUrl,
          price: pre.price,
          shipping: pre.shipping,
          landedPrice: pre.landedPrice,
          setCode: pre.setCode,
          setName: pre.setName,
          tier: pre.tier,
          formatId: pre.formatId,
          blockCode: pre.blockCode,
          blockBadge: pre.blockBadge,
          blockReason: pre.blockReason,
          sellerUsername: raw.sellerUsername
        });
      }
    }
  }

  // Pass 2: Final classification benchmarked strictly against Completed Sales & Lowest Live eBay Floor (never inflated asks!)
  const seenRadarIds = new Map();
  const seenWatchIds = new Map();

  for (const { raw, setObj } of collectedPairs) {
    const prelim = classifySealedListing(raw, setObj, dismissedSet);
    if (prelim.status !== 'CLEAN_RADAR' && prelim.status !== 'MARKET_WATCH') continue;

    const bKey = `${prelim.item.setCode}::${prelim.item.formatId}`;
    const soldEntry = soldByKey[bKey];
    const ebayFloor = ebayLowestByKey[bKey];

    const enrichedRaw = {
      ...raw,
      completedSoldPrice: soldEntry ? soldEntry.soldMarketPrice : null,
      ebayLowestLanded: ebayFloor ? ebayFloor.landedPrice : null,
      ebayLowestUrl: ebayFloor ? ebayFloor.productUrl : null
    };

    const res = classifySealedListing(enrichedRaw, setObj, dismissedSet);
    if (res.status === 'CLEAN_RADAR') {
      if (!seenRadarIds.has(res.item.id)) {
        seenRadarIds.set(res.item.id, res.item);
      }
    } else if (res.status === 'MARKET_WATCH') {
      if (!seenWatchIds.has(res.item.id) && !seenRadarIds.has(res.item.id)) {
        seenWatchIds.set(res.item.id, res.item);
      }
    }
  }

  const seenBlockedIds = blockedMap;

  // Cap per-(Set + Format + Marketplace) duplicate flooding (top 3 per marketplace per Set+Format)
  // so eBay, Poshmark, Mercari, and Depop are all fairly represented on the Snipe Radar!
  const allRadar = Array.from(seenRadarIds.values()).sort((a, b) => {
    if (a.vsMarketPct !== b.vsMarketPct) return a.vsMarketPct - b.vsMarketPct;
    return b.snipeScore - a.snipeScore;
  });

  const bucketCounts = {};
  const curatedRadar = [];
  const overflowWatch = Array.from(seenWatchIds.values());

  for (const item of allRadar) {
    const bucketKey = `${item.setCode}::${item.formatId}::${item.marketplace}`;
    bucketCounts[bucketKey] = (bucketCounts[bucketKey] || 0) + 1;
    if (bucketCounts[bucketKey] <= 3) {
      curatedRadar.push(item);
    } else {
      overflowWatch.push(item);
    }
  }

  curatedRadar.sort((a, b) => b.snipeScore - a.snipeScore || a.vsMarketPct - b.vsMarketPct);
  overflowWatch.sort((a, b) => a.vsMsrpPct - b.vsMsrpPct || a.vsMarketPct - b.vsMarketPct).splice(220); // retain top 220 near-MSRP / near-SOLD comps

  const blockedList = Array.from(seenBlockedIds.values()).slice(0, 60);

  return {
    scannedAt: new Date().toISOString(),
    scannedSetsCount: setsToScan.length,
    rawEvaluatedCount: rawFetchedCount,
    radarCount: curatedRadar.length,
    marketWatchCount: overflowWatch.length,
    blockedCount: blockedList.length,
    radar: curatedRadar,
    marketWatch: overflowWatch,
    blockedJunk: blockedList
  };
}

module.exports = {
  getEbayCredentials,
  runLiveSealedScan
};
