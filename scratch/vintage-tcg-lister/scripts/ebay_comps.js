/**
 * eBay 120-Day Vintage Bulk Comp Engine & Fee Calculator
 * Built on Pokédex's eBay Browse API client (category 183454), specialized for
 * Unlimited Non-Holo Vintage Pokémon TCG Bulk & Condition-Adjusted Pricing.
 */

const fs = require('fs');
const path = require('path');
const { VINTAGE_SETS, normalizeCondition } = require('./tcg_parser');

let cachedAppToken = null;
let cachedAppTokenExpiry = 0;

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

  const appId = process.env.EBAY_APP_ID || localEnv.EBAY_APP_ID || sharedEnv.EBAY_APP_ID || '';
  const certId = process.env.EBAY_CERT_ID || localEnv.EBAY_CERT_ID || sharedEnv.EBAY_CERT_ID || '';
  const devId = process.env.EBAY_DEV_ID || localEnv.EBAY_DEV_ID || sharedEnv.EBAY_DEV_ID || '';
  const ruName = process.env.EBAY_RUNAME || localEnv.EBAY_RUNAME || sharedEnv.EBAY_RUNAME || '';
  const refreshToken = process.env.EBAY_REFRESH_TOKEN || localEnv.EBAY_REFRESH_TOKEN || sharedEnv.EBAY_REFRESH_TOKEN || '';

  return {
    appId,
    certId,
    devId,
    ruName,
    refreshToken,
    browseConfigured: Boolean(appId && certId),
    tradingConfigured: Boolean(appId && certId && refreshToken)
  };
}

async function getAppAccessToken() {
  const now = Date.now();
  if (cachedAppToken && now < cachedAppTokenExpiry - 60000) {
    return cachedAppToken;
  }

  const { appId, certId, browseConfigured } = getEbayCredentials();
  if (!browseConfigured) {
    throw new Error('eBay Browse API credentials missing (EBAY_APP_ID / EBAY_CERT_ID).');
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
    const txt = await res.text();
    throw new Error(`eBay Browse OAuth failed (${res.status}): ${txt.slice(0, 180)}`);
  }

  const data = await res.json();
  cachedAppToken = data.access_token;
  cachedAppTokenExpiry = now + (Number(data.expires_in) || 7200) * 1000;
  return cachedAppToken;
}

const JUNK_EXCLUDE_REGEX = /\b(proxy|replica|custom|reprint|fake|orica|metal card|gold foil|booster pack|booster box|empty|code card|lot of|bulk lot|playset|complete set|full set|deck|world championship|wc\s*20\d\d|signed|jumbo|oversized|topps|sticker|japanese|jpn|korean|german|french|italian|spanish|portuguese)\b/i;
const GRADED_REGEX = /\b(PSA|BGS|CGC|SGC|ACE|TAG|BECKETT|GRADED|SLAB)\s*\d*(\.\d)?\b/i;
const MULTI_QTY_REGEX = /\b([2-9]x|x[2-9]|playset of 4|set of [2-9])\b/i;

/**
 * Round to clean collector price endings (.25, .49, .75, .95, .99)
 */
function roundCollectorPrice(rawPrice, floor = 0.99) {
  const val = Math.max(floor, Number(rawPrice) || floor);
  if (val < 3.0) {
    // Nearest quarter or .99 for fast multi-pick conversion
    return Math.round(val * 4) / 4;
  }
  const whole = Math.floor(val);
  const dec = val - whole;
  if (dec < 0.25) return whole - 0.01 > floor ? Number((whole - 0.01).toFixed(2)) : Number((whole + 0.25).toFixed(2));
  if (dec < 0.65) return Number((whole + 0.49).toFixed(2));
  return Number((whole + 0.95).toFixed(2));
}

/**
 * Calculate 2026 eBay Trading Card Fees (13.25% on Item + Buyer Shipping, + $0.30 fixed fee <= $10 or $0.40 > $10)
 */
function computeEbayFeeBreakdown(itemPrice, buyerShipping = 1.12, actualPostageCost = 1.12, costBasis = 0) {
  const gross = Number(itemPrice || 0) + Number(buyerShipping || 0);
  const fixedFee = gross > 10 ? 0.40 : 0.30;
  const fvf = gross * 0.1325 + fixedFee;
  const netProceeds = Math.round((gross - fvf - Number(actualPostageCost || 0) - Number(costBasis || 0)) * 100) / 100;
  return {
    grossCollected: Math.round(gross * 100) / 100,
    ebayFee: Math.round(fvf * 100) / 100,
    actualPostageCost: Number(actualPostageCost || 0),
    netProceeds
  };
}

/**
 * Live 120-day eBay Browse API comp lookup for a single vintage card.
 * Also auto-disambiguates set name when denominator matches multiple sets, and infers rarity!
 */
async function compVintageCard(card, settings = {}) {
  const token = await getAppAccessToken();
  const hasExplicitConfirmedSet = card.set && card.set !== 'Unknown Vintage Set' && (!card.ambiguousSetCandidates || card.ambiguousSetCandidates.length <= 1);

  const queryParts = [
    'Pokemon',
    card.name,
    card.cardNumber,
    hasExplicitConfirmedSet ? card.set : '',
    card.edition === '1st Edition' ? '1st Edition' : (card.edition === 'Shadowless' ? 'Shadowless' : ''),
    card.finish === 'Reverse Holo' ? 'Reverse Holo' : (card.finish === 'Holo' ? 'Holo' : '')
  ].filter(Boolean);

  const query = queryParts.join(' ');
  const params = new URLSearchParams({
    q: query,
    category_ids: '183454',
    limit: '60',
    filter: 'buyingOptions:{FIXED_PRICE},itemLocationCountry:US'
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
    throw new Error(`eBay Browse comp failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  const rawItems = Array.isArray(data.itemSummaries) ? data.itemSummaries : [];
  const cutoffMs = Date.now() - 120 * 24 * 60 * 60 * 1000;

  const primaryNameToken = String(card.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .find(t => t.length >= 3) || '';

  const numPrefix = card.cardNumber ? String(card.cardNumber).split('/')[0].trim() : '';

  const filtered = [];
  const setVotes = {};
  const rarityVotes = { Common: 0, Uncommon: 0, Rare: 0 };

  for (const item of rawItems) {
    const title = item.title || '';
    const lower = title.toLowerCase();

    if (JUNK_EXCLUDE_REGEX.test(title)) continue;
    if (GRADED_REGEX.test(title)) continue;
    if (MULTI_QTY_REGEX.test(title)) continue;
    if (primaryNameToken && !lower.includes(primaryNameToken)) continue;

    // Require card number match if present
    if (card.cardNumber) {
      const exactSlash = lower.includes(card.cardNumber.toLowerCase());
      const paddedSlash = numPrefix ? new RegExp(`\\b0*${numPrefix}\\s*\\/`, 'i').test(title) : false;
      if (!exactSlash && !paddedSlash) continue;
    }

    // Edition guard
    if (card.edition === 'Unlimited') {
      if (/\b(1st\s*ed|first\s*ed|shadowless)\b/i.test(title)) continue;
    } else if (card.edition === '1st Edition') {
      if (!/\b(1st\s*ed|first\s*ed)\b/i.test(title)) continue;
    } else if (card.edition === 'Shadowless') {
      if (!/\bshadowless\b/i.test(title)) continue;
    }

    // Finish guard (Crucial for Non-Holo Vintage Bulk!)
    if (card.finish === 'Non-Holo') {
      if (/\brev(erse)?\s*holo\b/i.test(title)) continue;
      if (/\bholo(foil)?\b/i.test(title) && !/\bnon[-\s]*holo\b/i.test(title)) continue;
    } else if (card.finish === 'Reverse Holo') {
      if (!/\brev(erse)?\b|\bstamp(ed)?\b/i.test(title)) continue;
    }

    // 120-day recency check when present
    if (item.itemCreationDate) {
      const createdMs = Date.parse(item.itemCreationDate);
      if (!Number.isNaN(createdMs) && createdMs < cutoffMs) continue;
    }

    const itemVal = Number(item?.price?.value);
    const shipVal = Number(item?.shippingOptions?.[0]?.shippingCost?.value || 0);
    if (!Number.isFinite(itemVal) || itemVal <= 0 || itemVal > 500) continue;

    // Normalize Comp to Item-Equivalent Price (subtract ~$1.00 baked postage when seller offers Free Shipping on <$20 card)
    const deliveredTotal = Math.round((itemVal + (Number.isFinite(shipVal) ? shipVal : 0)) * 100) / 100;
    const itemOnlyEquiv = shipVal === 0 && deliveredTotal > 1.85
      ? Math.max(0.99, Math.round((deliveredTotal - 1.05) * 100) / 100)
      : itemVal;

    // Tally set & rarity mentions from real eBay titles!
    for (const s of VINTAGE_SETS) {
      if (card.cardNumber && card.cardNumber.includes('/')) {
        const d = Number(card.cardNumber.split('/')[1]);
        if (s.total !== d) continue;
      }
      const tokens = [s.name.toLowerCase(), ...s.aliases];
      if (tokens.some(t => lower.includes(t))) {
        setVotes[s.name] = (setVotes[s.name] || 0) + 1;
      }
    }
    if (/\buncommon\b/i.test(title)) rarityVotes.Uncommon++;
    else if (/\bcommon\b/i.test(title)) rarityVotes.Common++;
    else if (/\brare\b/i.test(title)) rarityVotes.Rare++;

    const highResImage = item.image?.imageUrl
      ? item.image.imageUrl.replace(/s-l\d+\./i, 's-l1600.')
      : null;

    filtered.push({
      itemId: item.itemId,
      title,
      itemPrice: itemVal,
      shipping: shipVal,
      deliveredTotal,
      itemOnlyEquiv,
      condition: item.condition || 'Ungraded',
      itemWebUrl: item.itemWebUrl || null,
      imageUrl: highResImage || item.image?.imageUrl || null
    });
  }

  // Outlier-filtered NM Max anchor -> Target Item Sale Price = 90% of NM Max (or MP/HP discount when explicitly damaged)
  const sortedEquiv = filtered.map(f => f.itemOnlyEquiv).sort((a, b) => a - b);
  const sortedDelivered = filtered.map(f => f.deliveredTotal).sort((a, b) => a - b);

  let nmItemAnchor = null;
  let nmMaxFiltered = null;
  let activeDeliveredAvg = null;
  if (sortedDelivered.length > 0) {
    const mid = Math.floor(sortedDelivered.length / 2);
    const allMed = sortedDelivered.length % 2
      ? sortedDelivered[mid]
      : Number(((sortedDelivered[mid - 1] + sortedDelivered[mid]) / 2).toFixed(2));
    const allCeiling = Math.max(allMed * 1.95, allMed + 2.75);
    const nmExplicit = filtered
      .filter(f => /\b(near\s*mint|\bnm\b|\bmint\b|nm\/m|m\/nm|nm\+)\b/i.test(f.title) && !/\b(lp|lightly|mp|hp|dmg|played)\b/i.test(f.title))
      .map(f => f.deliveredTotal)
      .filter(v => v <= allCeiling)
      .sort((a, b) => a - b);
    const cleanInliers = sortedDelivered.filter(v => v <= allCeiling);
    const activePool = nmExplicit.length >= 2 ? nmExplicit : cleanInliers;

    if (activePool.length > 0) {
      const pMid = Math.floor(activePool.length / 2);
      const anchor = activePool.length % 2 ? activePool[pMid] : (activePool[pMid - 1] + activePool[pMid]) / 2;
      const q1 = activePool[Math.floor((activePool.length - 1) * 0.25)];
      const q3 = activePool[Math.floor((activePool.length - 1) * 0.75)];
      const iqr = Math.max(q3 - q1, anchor * 0.15);
      const upperFence = activePool.length >= 4
        ? Math.min(q3 + 1.5 * iqr, anchor * 1.85, allCeiling)
        : Math.min(anchor * 1.65, allCeiling);
      const finalInliers = activePool.filter(v => v <= upperFence);
      nmMaxFiltered = finalInliers.length ? finalInliers[finalInliers.length - 1] : anchor;
      nmItemAnchor = nmMaxFiltered;
    }
    activeDeliveredAvg = Math.round((sortedDelivered.reduce((s, v) => s + v, 0) / sortedDelivered.length) * 100) / 100;
  }

  // Auto-resolve set if ambiguous or unknown
  let resolvedSet = card.set;
  let resolvedYear = card.year;
  let resolvedEra = card.era;
  let resolvedManufacturer = card.manufacturer;
  const topSetVote = Object.entries(setVotes).sort((a, b) => b[1] - a[1])[0];
  if (topSetVote && (card.set === 'Unknown Vintage Set' || (card.ambiguousSetCandidates && card.ambiguousSetCandidates.length > 1))) {
    const foundSet = VINTAGE_SETS.find(s => s.name === topSetVote[0]);
    if (foundSet) {
      resolvedSet = foundSet.name;
      resolvedYear = foundSet.year;
      resolvedEra = foundSet.era;
      resolvedManufacturer = foundSet.manufacturer;
    }
  }

  // Auto-resolve rarity if blank
  let resolvedRarity = card.rarity || '';
  if (!resolvedRarity) {
    const topRarity = Object.entries(rarityVotes).sort((a, b) => b[1] - a[1])[0];
    if (topRarity && topRarity[1] > 0) resolvedRarity = topRarity[0];
  }

  const condMeta = normalizeCondition(card.condition);
  const fallbackBase = resolvedRarity === 'Rare' ? 4.50 : (resolvedRarity === 'Uncommon' ? 2.50 : 2.25);
  const baseNm = nmItemAnchor !== null ? nmItemAnchor : fallbackBase;
  // Storefront rule: NM and LP cards target 90% of outlier-filtered NM Max (+ shipping on top); MP/HP apply condition discount
  const targetRatio = (condMeta.code === 'NM' || condMeta.code === 'LP') ? 0.90 : condMeta.multiplier;
  const rawConditionPrice = Math.round(baseNm * targetRatio * 100) / 100;

  const minFloor = Number(settings.minVariationPrice) || 1.99;
  const recommendedPrice = roundCollectorPrice(rawConditionPrice, minFloor);
  const shipCharge = recommendedPrice <= 20 ? (Number(settings.eseShippingCost) || 2.29) : (Number(settings.groundShippingCost) || 4.99);
  const actualPostage = recommendedPrice <= 20 ? 1.35 : 4.35;
  const feeBreakdown = computeEbayFeeBreakdown(recommendedPrice, shipCharge, actualPostage, Number(card.costBasis) || 0);

  const bestPhotoItem = filtered.find(f => f.imageUrl) || null;

  return {
    query,
    sampleSize: filtered.length,
    nmItemAnchor,
    activeDeliveredAvg,
    activeMinDelivered: sortedDelivered[0] ?? null,
    activeMaxDelivered: sortedDelivered[sortedDelivered.length - 1] ?? null,
    conditionMultiplier: condMeta.multiplier,
    conditionAdjustedRaw: rawConditionPrice,
    recommendedPrice,
    feeBreakdown,
    resolvedSet,
    resolvedYear,
    resolvedEra,
    resolvedManufacturer,
    resolvedRarity,
    referenceImageUrl: bestPhotoItem?.imageUrl || null,
    referenceEbayUrl: bestPhotoItem?.itemWebUrl || null,
    sampleListings: filtered.slice(0, 8),
    fetchedAt: new Date().toISOString()
  };
}

module.exports = {
  getEbayCredentials,
  getAppAccessToken,
  roundCollectorPrice,
  computeEbayFeeBreakdown,
  compVintageCard
};
