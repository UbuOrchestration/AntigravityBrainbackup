/**
 * PokéSniper Bulk Cards (VINTAGE & CHILDHOOD Priority Scanner) + Orlando 32825 Local Pickup Radar
 *
 * 1. Scans live eBay US, Poshmark, Mercari, and Depop for organic Bulk Pokémon Cards, Binders,
 *    Vintage (1999/WOTC/90s/Base/Jungle/Fossil/Rocket/Neo/EX) collections, and Childhood/Attic finds.
 * 2. Blocks commercial mystery/repack traps ("guaranteed ultra rare", "unique gift box", "custom pack", "1$ each").
 * 3. Scans live Orlando, FL 32825 (~30-35 mile radius) Local Pickups across eBay Local Pickup (32825)
 *    and Orlando Craigslist (32825), plus builds 1-Click Facebook Marketplace Orlando 32825 (`113943771949098`)
 *    & East Orlando Facebook Group deep-search launchers.
 */

const fs = require('fs');
const path = require('path');
const { getEbayCredentials } = require('./ebay_scanner');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BROWSER_BULK_FILE = path.join(__dirname, '..', 'data', 'browser_bulk_listings.json');

// Priority Flag Regexes (Genuine personal childhood / estate / attic collections — excludes "relive your childhood" ad copy)
const CHILDHOOD_RE = /\b(my\s+childhood|from\s+(my\s+)?childhood|childhood\s+(pokemon\s+|tcg\s+|card\s+){0,2}(collection|binder|lot|cards)|my\s+old\s+(pokemon|collection|binder|cards)|son'?s?\s+old|daughter'?s?\s+old|found\s+in\s+(closet|attic|garage|basement)|attic\s+find|closet\s+cleanout|garage\s+cleanout|parents'?s?\s+house|estate\s+find|storage\s+unit|old\s+school\s+pokemon\s+collection)\b/i;

const VINTAGE_RE = /\b(vintage|199[5-9]|200[0-7]|\b90'?s\b|wotc|wizards\s+of\s+the\s+coast|base\s+set|jungle|fossil|team\s+rocket|rocket\s+gang|gym\s+heroes|gym\s+challenge|neo\s+(genesis|discovery|revelation|destiny)|legendary\s+collection|e[\s-]*reader|expedition|aquapolis|skyridge|ex\s+era|1st\s+edition|first\s+edition|shadowless|yellow\s+border|old\s+school)\b/i;

const BINDER_RE = /\b(binder|portfolio|album|folder)\b/i;

const BULK_COLLECTION_RE = /\b(bulk|lot\s+of|card\s+lot|cards?\s+lot|\blot\b|collection|binder|shoebox|bundle\s+of\s+\d+|\d{2,5}\+?\s*cards?)\b/i;

// Commercial Repack / Non-TCG / Single-Card Toy / Video-Game / Buyer-Wanted Exclusions
const REPACK_OR_JUNK_RE = /\b(relive\s+(the\s+)?(your\s+)?childhood|premium\s+assortment|unique\s+gift\s+box|gift\s+box\s+bundle|guaranteed\s+(ultra|holo|vmax|vstar|ex|hit)|mystery\s+(box|pack|bag|lot|cards?)|suprise\s+pokemon|surprise\s+pokemon|\d+\s+cards?\s+per\s+pack|custom\s+(pack|repack)|repack|pick\s+your|choose\s+your|text\s+to\s+pick|1\$\s*each|\$1\s*each|code\s+cards?|ptcgl|digital|empty\s+binder|binder\s+only|no\s+cards|sleeves\s+only|burger\s+king|23k\s+gold|\blego\b|polybag|vinyl\s+figure|funko|action\s+figure|nintendo\s+switch|game\s*boy|3ds\s+game|ds\s+game|video\s+game|t[\s-]*shirt|long\s+sleeve|hoodie|sweater|plush|stuffed|beyblade|atari|handbook|game\s+cover|looking\s+for\s+pokemon|seeking\s+original|will\s+pay\s+cash|buying\s+pokemon|wanted)\b/i;

// Greater Orlando FL 3-digit postal prefixes (328xx Orlando/32825, 327xx Winter Park/Oviedo/Sanford/Winter Springs, 347xx Kissimmee/Winter Garden/Clermont)
const ORLANDO_ZIP_PREFIX_RE = /^(328|327|347)/;

let cachedEbayToken = null;
let cachedEbayExpiry = 0;

async function getAppToken() {
  const now = Date.now();
  if (cachedEbayToken && now < cachedEbayExpiry - 60000) return cachedEbayToken;
  const { appId, certId, configured } = getEbayCredentials();
  if (!configured) throw new Error('Missing eBay credentials');

  const basic = Buffer.from(`${appId}:${certId}`).toString('base64');
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basic}`
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'https://api.ebay.com/oauth/api_scope'
    })
  });
  const data = await res.json();
  cachedEbayToken = data.access_token;
  cachedEbayExpiry = now + (Number(data.expires_in) || 7200) * 1000;
  return cachedEbayToken;
}

/**
 * Extracts estimated card count from a bulk/lot title when stated (e.g. "1500+ Pokemon Bulk Cards", "Lot of 60 Cards", "500-600 Cards")
 */
function parseEstimatedCardCount(title) {
  // Strip year ranges like "1999-2003" or "1999-2010" first so years never parse as card counts!
  const t = String(title || '').replace(/\b(199\d|20[0-2]\d)\s*[-–to]+\s*(199\d|20[0-2]\d)\b/gi, ' ');
  // Range like "500-600 cards" or "500–600 cards"
  const rangeMatch = t.match(/\b(\d{2,5})\s*[-–]\s*(\d{2,5})\s*(?:pokemon\s+|tcg\s+)?cards?\b/i);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if ((a < 1995 || a > 2028) && (b < 1995 || b > 2028)) {
      return Math.round((a + b) / 2);
    }
  }
  // "4000+ Pokemon Cards" or "331 Card Lot" or "200+ cards"
  const beforeMatch = t.match(/\b(\d{2,5})\s*\+?\s*(?:pokemon\s+|tcg\s+|english\s+|mixed\s+|vintage\s+|bulk\s+){0,3}cards?\b/i);
  if (beforeMatch) {
    const n = Number(beforeMatch[1]);
    if (n >= 5 && (n < 1995 || n > 2027)) return n;
  }
  // "Lot of 60" / "Bundle of 280"
  const lotOfMatch = t.match(/\b(?:lot|bundle|collection)\s+of\s+(\d{2,5})\b/i);
  if (lotOfMatch) {
    const n = Number(lotOfMatch[1]);
    if (n >= 5 && (n < 1995 || n > 2027)) return n;
  }
  return null;
}

/**
 * Enriches and scores any Bulk / Collection / Local Orlando candidate
 */
function classifyBulkOrLocalItem(raw, { forceLocalOrlando = false } = {}) {
  const title = String(raw.title || '').trim();
  const price = Number(raw.price || 0);
  const shipping = Number(raw.shipping || 0);
  const landedPrice = Math.round((price + shipping) * 100) / 100;

  if (!title || price < 3 || price > 5000 || !raw.itemWebUrl) return null;
  if (REPACK_OR_JUNK_RE.test(title)) return null;

  // Exclude single graded slabs from Bulk view
  if (/\b(psa|bgs|cgc|sgc|tag)\s*\d+(\.\d)?\b/i.test(title) && !/\b(lot|collection|binder|bulk)\b/i.test(title)) {
    return null;
  }

  const isChildhood = CHILDHOOD_RE.test(title) || CHILDHOOD_RE.test(raw.description || '');
  const isVintage = VINTAGE_RE.test(title);
  const isBinder = BINDER_RE.test(title);
  // Must genuinely be a multi-card bulk lot / binder / collection (never a single 1-card listing!)
  const hasMultiCardSignal = BULK_COLLECTION_RE.test(title);
  const isBulk = hasMultiCardSignal && !/\b(1\s+card|single\s+card)\b/i.test(title);
  const isSealedBox = /\b(sealed|elite\s+trainer\s+box|\betb\b|booster\s+box|booster\s+bundle|super\s+premium|ultra\s+premium|blister\s+pack)\b/i.test(title) && !/\bwith\s+etb\b/i.test(title);

  const zipPrefix = String(raw.postalCode || '').replace(/[^0-9]/g, '').slice(0, 3);
  const isOrlandoLocal = Boolean(forceLocalOrlando || ORLANDO_ZIP_PREFIX_RE.test(zipPrefix));

  if (!isBulk && !isOrlandoLocal) return null;

  const estCards = parseEstimatedCardCount(title);
  const pricePerCard = estCards && estCards > 0
    ? Math.round((landedPrice / estCards) * 1000) / 1000
    : null;

  const flags = [];
  if (isChildhood) flags.push('CHILDHOOD');
  if (isVintage) flags.push('VINTAGE');
  if (isBinder) flags.push('BINDER');
  if (isOrlandoLocal) flags.push('ORLANDO 32825');
  if (isSealedBox) flags.push('SEALED');
  if (flags.length === 0 || (!isSealedBox && !flags.includes('BULK'))) {
    if (isBulk) flags.push('BULK');
  }

  // Eager Pickup Priority Score (Childhood + Vintage + Binder + Local Orlando + Best Offer + Low $/Card)
  let priorityScore = 40;
  if (isChildhood) priorityScore += 35;
  if (isVintage) priorityScore += 24;
  if (isBinder) priorityScore += 12;
  if (isOrlandoLocal) priorityScore += 18;
  if (raw.acceptsBestOffer) priorityScore += 6;
  if (pricePerCard !== null && !isVintage && pricePerCard <= 0.04) priorityScore += 14;
  if (pricePerCard !== null && isVintage && pricePerCard <= 1.50) priorityScore += 14;
  priorityScore = Math.min(99, priorityScore);

  const recommendedOffer = raw.acceptsBestOffer
    ? Math.round(price * 0.82 * 100) / 100
    : null;

  return {
    id: String(raw.itemId),
    marketplace: raw.marketplace || 'eBay US',
    title,
    productUrl: raw.itemWebUrl,
    imageUrl: raw.imageUrl || null,
    price,
    shipping,
    shippingEstimated: Boolean(raw.shippingEstimated),
    landedPrice,
    estCards,
    pricePerCard,
    isChildhood,
    isVintage,
    isBinder,
    isBulk,
    isSealedBox,
    isOrlandoLocal,
    flags,
    priorityScore,
    acceptsBestOffer: Boolean(raw.acceptsBestOffer),
    recommendedOffer,
    sellerUsername: raw.sellerUsername || raw.marketplace || 'Seller',
    location: raw.location || (isOrlandoLocal ? 'Orlando / 32825 Area, FL' : 'US'),
    listedAt: raw.listedAt || null
  };
}

async function fetchEbayBulkAndLocal32825() {
  const token = await getAppToken();

  const ebaySpecs = [
    // 1. Childhood Collections (Nationwide + FL)
    {
      q: 'Pokemon childhood (collection, binder, lot, cards) -repack -mystery',
      filter: 'buyingOptions:{FIXED_PRICE|BEST_OFFER},itemLocationCountry:US,price:[12..850],priceCurrency:USD',
      sort: 'newlyListed',
      limit: 22,
      local: false
    },
    // 2. Vintage WOTC / 1999 / 90s Binders & Collections
    {
      q: 'Pokemon vintage binder (collection, lot, cards, wotc, 1999) -repack -mystery -empty',
      filter: 'buyingOptions:{FIXED_PRICE|BEST_OFFER},itemLocationCountry:US,price:[15..650],priceCurrency:USD',
      sort: 'newlyListed',
      limit: 24,
      local: false
    },
    // 3. Large Organic Bulk Card Lots
    {
      q: 'Pokemon bulk cards lot (500, 1000, 2000, 3000, 4000, binder, collection) -repack -mystery -guaranteed -gift',
      filter: 'buyingOptions:{FIXED_PRICE|BEST_OFFER},itemLocationCountry:US,price:[15..400],priceCurrency:USD',
      sort: 'newlyListed',
      limit: 24,
      local: false
    },
    // 4. Local Pickup within 35 miles of Orlando 32825 (Bulk / Binders / Collections)
    {
      q: 'Pokemon (collection, binder, bulk, lot, vintage, childhood, cards) -repack -gift',
      filter: 'buyingOptions:{FIXED_PRICE|BEST_OFFER},deliveryOptions:{SELLER_ARRANGED_LOCAL_PICKUP},pickupCountry:US,pickupPostalCode:32825,pickupRadius:35,pickupRadiusUnit:mi,price:[10..900],priceCurrency:USD',
      sort: 'newlyListed',
      limit: 25,
      local: true
    },
    // 5. Local Pickup within 35 miles of Orlando 32825 (Sealed Boxes / ETBs / Booster Boxes)
    {
      q: 'Pokemon (sealed, "elite trainer box", "booster box", "booster bundle", etb, collection)',
      filter: 'buyingOptions:{FIXED_PRICE|BEST_OFFER},deliveryOptions:{SELLER_ARRANGED_LOCAL_PICKUP},pickupCountry:US,pickupPostalCode:32825,pickupRadius:35,pickupRadiusUnit:mi,price:[18..500],priceCurrency:USD',
      sort: 'newlyListed',
      limit: 25,
      local: true
    }
  ];

  const results = [];
  await Promise.all(ebaySpecs.map(async (spec) => {
    try {
      const params = new URLSearchParams({
        q: spec.q,
        category_ids: '2536',
        limit: String(spec.limit),
        filter: spec.filter
      });
      if (spec.sort) params.set('sort', spec.sort);

      const res = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?${params.toString()}`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US'
        }
      });
      if (!res.ok) return;
      const data = await res.json();
      for (const it of (data.itemSummaries || [])) {
        const price = Number(it.price?.value || 0);
        if (!price) continue;
        const shipping = spec.local ? 0 : Number(it.shippingOptions?.[0]?.shippingCost?.value || 0);
        const cleanUrl = (it.itemWebUrl || '').split('?')[0];
        const numId = (cleanUrl.match(/\/itm\/(\d+)/)?.[1]) || it.itemId;
        const postal = it.itemLocation?.postalCode || '';
        const state = it.itemLocation?.stateOrProvince || 'US';

        const classified = classifyBulkOrLocalItem({
          itemId: `ebay-${numId}`,
          marketplace: spec.local ? 'eBay Local 32825' : 'eBay US',
          title: it.title || '',
          price,
          shipping,
          itemWebUrl: cleanUrl,
          imageUrl: it.image?.imageUrl ? it.image.imageUrl.replace(/s-l\d+\./i, 's-l800.') : null,
          acceptsBestOffer: (it.buyingOptions || []).includes('BEST_OFFER'),
          sellerUsername: it.seller?.username || 'eBay Seller',
          postalCode: postal,
          location: spec.local ? `Local Pickup near 32825 (${postal || 'Orlando, FL'})` : `${postal ? postal + ' ' : ''}${state}`,
          listedAt: it.itemCreationDate || null
        }, { forceLocalOrlando: spec.local });

        if (classified) results.push(classified);
      }
    } catch (err) {
      console.warn('[BULK-EBAY] Warning:', err.message);
    }
  }));

  return results;
}

async function fetchPoshmarkBulkCollections() {
  const queries = [
    'Pokemon cards childhood collection',
    'Pokemon vintage card binder lot',
    'Pokemon TCG bulk card lot'
  ];
  const out = [];

  await Promise.all(queries.map(async (q) => {
    try {
      const url = `https://poshmark.com/search?query=${encodeURIComponent(q)}&sort_by=added_desc&availability=available`;
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) return;
      const html = await res.text();
      const idx = html.indexOf('__INITIAL_STATE__');
      if (idx === -1) return;
      const jStart = html.indexOf('{', idx);
      const fnIdx = html.indexOf(';(function()', jStart);
      if (jStart === -1 || fnIdx === -1) return;

      const st = JSON.parse(html.slice(jStart, fnIdx).trim());
      const posts = st['$_search']?.gridData?.data || [];
      for (const p of posts) {
        const title = String(p.title || '');
        // Must explicitly be Pokemon cards/binder/TCG (skip clothing/shirts/toys on Poshmark)
        if (!/\bpok[eé]mon\b/i.test(title) || !/\b(cards?|tcg|binder|holo|wotc)\b/i.test(title)) continue;
        const price = Number(p.price_amount?.val || 0);
        const shipping = p.posh_pass_eligible ? 6.49 : 7.97;
        const slug = title.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 75) || 'Pokemon-Lot';

        const classified = classifyBulkOrLocalItem({
          itemId: `posh-bulk-${p.id}`,
          marketplace: 'Poshmark',
          title,
          description: p.description || '',
          price,
          shipping,
          itemWebUrl: `https://poshmark.com/listing/${slug}-${p.id}`,
          imageUrl: p.cover_shot?.url_large || p.cover_shot?.url_small || p.picture_url || null,
          acceptsBestOffer: true,
          sellerUsername: p.creator_username ? `@${p.creator_username}` : 'Poshmark Closet',
          listedAt: p.first_published_at || null
        });
        if (classified) out.push(classified);
      }
    } catch (err) {
      console.warn('[BULK-POSH] Warning:', err.message);
    }
  }));

  return out;
}

async function fetchOrlandoCraigslist32825() {
  const out = [];
  try {
    const url = 'https://orlando.craigslist.org/search/sss?postal=32825&search_distance=30&query=pokemon';
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) return out;
    const html = await res.text();
    const blocks = [...html.matchAll(/<li class="cl-static-search-result"[^>]*title="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g)];

    for (const b of blocks) {
      const title = b[1].trim();
      if (!/\bpok[eé]mon\b/i.test(title)) continue;
      const href = (b[2].match(/href="([^"]+)"/) || [])[1];
      const priceRaw = (b[2].match(/class="price"[^>]*>\$([0-9,]+)/) || [])[1];
      const locRaw = (b[2].match(/class="location"[^>]*>([\s\S]*?)<\/div>/) || [])[1]?.trim();
      const price = priceRaw ? Number(priceRaw.replace(/,/g, '')) : 0;
      if (!href || price < 5 || price > 4000) continue;

      const idSlug = (href.match(/\/([a-zA-Z0-9]+)$/) || [])[1] || Buffer.from(href).toString('base64').slice(0, 14);
      const classified = classifyBulkOrLocalItem({
        itemId: `cl32825-${idSlug}`,
        marketplace: 'Craigslist 32825',
        title,
        price,
        shipping: 0,
        itemWebUrl: href,
        imageUrl: null,
        acceptsBestOffer: true,
        sellerUsername: 'Orlando Local Seller',
        location: locRaw ? `${locRaw}, FL (near 32825)` : 'Orlando 32825 Area, FL'
      }, { forceLocalOrlando: true });

      if (classified) out.push(classified);
    }
  } catch (err) {
    console.warn('[ORLANDO-CL] Warning:', err.message);
  }
  return out;
}

function loadBrowserBulkListings() {
  try {
    if (!fs.existsSync(BROWSER_BULK_FILE)) return { note: null, items: [] };
    const parsed = JSON.parse(fs.readFileSync(BROWSER_BULK_FILE, 'utf8'));
    const items = [];
    for (const raw of (parsed.listings || [])) {
      const classified = classifyBulkOrLocalItem({
        itemId: `${String(raw.marketplace || 'ext').toLowerCase()}-bulk-${raw.itemId}`,
        marketplace: raw.marketplace,
        title: raw.title,
        price: Number(raw.price || 0),
        shipping: raw.shipping !== null && raw.shipping !== undefined ? Number(raw.shipping) : 6.99,
        shippingEstimated: raw.shippingEstimated !== false,
        itemWebUrl: raw.itemWebUrl,
        imageUrl: raw.imageUrl || null,
        acceptsBestOffer: true,
        sellerUsername: raw.sellerUsername || `${raw.marketplace} Seller`,
        location: raw.location || 'US'
      }, { forceLocalOrlando: raw.marketplace === 'Facebook Orlando' });
      if (classified) items.push(classified);
    }
    return { note: parsed.facebookMarketplaceNote || null, items };
  } catch {
    return { note: null, items: [] };
  }
}

/**
 * 1-Click Facebook Marketplace Orlando 32825 (`113943771949098`, 40km / ~25mi radius around 32825)
 * + Local East Orlando Buy/Sell Group Search Links
 */
function buildOrlando32825FacebookLinks() {
  const fbBase = 'https://www.facebook.com/marketplace/113943771949098/search/?deliveryMethod=local_pick_up&sortBy=creation_time_descend&exact=false&radius=40';
  return {
    zipCode: '32825',
    areaLabel: 'East Orlando / Central FL (32825 · ~25 mi Radius)',
    marketplaceSearches: [
      {
        label: '🔥 Childhood & Old Pokémon Collections (32825)',
        tag: 'CHILDHOOD',
        url: `${fbBase}&query=${encodeURIComponent('pokemon childhood collection binder')}`
      },
      {
        label: '⚡ Vintage 90s / WOTC Pokémon Cards & Binders (32825)',
        tag: 'VINTAGE',
        url: `${fbBase}&query=${encodeURIComponent('vintage pokemon cards binder')}`
      },
      {
        label: '📦 Pokémon Bulk Cards, Lots & Shoeboxes (32825)',
        tag: 'BULK',
        url: `${fbBase}&query=${encodeURIComponent('pokemon bulk cards lot')}`
      },
      {
        label: '🎯 Sealed Pokémon ETBs, Bundles & Booster Boxes (32825)',
        tag: 'SEALED',
        url: `${fbBase}&query=${encodeURIComponent('pokemon sealed elite trainer box booster')}`
      },
      {
        label: '💵 Under-$100 Local Pokémon Deals Listed Last 7 Days (32825)',
        tag: 'QUICK PICKUP',
        url: `${fbBase}&maxPrice=100&daysSinceListed=7&query=${encodeURIComponent('pokemon cards')}`
      }
    ],
    localGroups: [
      { name: 'Orlando Buy/Sell/Trade (OTDSalesOrlando)', url: 'https://www.facebook.com/groups/OTDSalesOrlando/search/?q=pokemon' },
      { name: 'Orlando Flea Market (orlandofm)', url: 'https://www.facebook.com/groups/orlandofm/search/?q=pokemon' },
      { name: 'East Orlando / Waterford 32825 Buy & Sell', url: 'https://www.facebook.com/groups/1431624140473124/search/?q=pokemon' },
      { name: 'Central Florida Marketplace Group', url: 'https://www.facebook.com/groups/612687676287092/search/?q=pokemon' }
    ]
  };
}

async function runBulkAndOrlandoScan() {
  const [ebayItems, poshItems, clItems] = await Promise.all([
    fetchEbayBulkAndLocal32825(),
    fetchPoshmarkBulkCollections(),
    fetchOrlandoCraigslist32825()
  ]);
  const browserBulk = loadBrowserBulkListings();

  const dedupMap = new Map();
  for (const item of [...browserBulk.items, ...ebayItems, ...poshItems, ...clItems]) {
    const urlKey = item.productUrl || item.id;
    if (!dedupMap.has(urlKey)) {
      dedupMap.set(urlKey, item);
    } else {
      // Merge Orlando local flag if matched in both national + local pickup queries
      const existing = dedupMap.get(urlKey);
      if (item.isOrlandoLocal && !existing.isOrlandoLocal) {
        existing.isOrlandoLocal = true;
        existing.marketplace = item.marketplace;
        existing.location = item.location;
        if (!existing.flags.includes('ORLANDO 32825')) existing.flags.push('ORLANDO 32825');
        existing.priorityScore = Math.min(99, existing.priorityScore + 15);
      }
    }
  }

  const all = Array.from(dedupMap.values()).sort((a, b) => {
    // Pin Childhood + Vintage to top!
    if (a.isChildhood !== b.isChildhood) return a.isChildhood ? -1 : 1;
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return a.landedPrice - b.landedPrice;
  });

  // Cap at 2 listings per seller so a single storefront doesn't crowd out private Childhood/Orlando finds
  const capBySeller = (arr, maxPerSeller = 2) => {
    const counts = {};
    const out = [];
    for (const item of arr) {
      const sKey = `${item.marketplace}::${item.sellerUsername}`;
      const allowMore = item.sellerUsername === 'Orlando Local Seller' || item.sellerUsername.endsWith(' Seller') || item.sellerUsername === 'Poshmark Closet';
      counts[sKey] = (counts[sKey] || 0) + 1;
      if (allowMore || counts[sKey] <= maxPerSeller) out.push(item);
    }
    return out;
  };

  const bulkCollectionItems = capBySeller(all.filter(i => i.isBulk));
  const orlandoLocalItems = capBySeller(all.filter(i => i.isOrlandoLocal)).sort((a, b) => b.priorityScore - a.priorityScore);

  return {
    scannedAt: new Date().toISOString(),
    facebookNote: browserBulk.note,
    facebookOrlandoHub: buildOrlando32825FacebookLinks(),
    counts: {
      totalBulkAndCollections: bulkCollectionItems.length,
      childhoodCount: bulkCollectionItems.filter(i => i.isChildhood).length,
      vintageCount: bulkCollectionItems.filter(i => i.isVintage).length,
      binderCount: bulkCollectionItems.filter(i => i.isBinder).length,
      orlandoLocalCount: orlandoLocalItems.length
    },
    bulkItems: bulkCollectionItems,
    orlandoItems: orlandoLocalItems
  };
}

module.exports = {
  runBulkAndOrlandoScan,
  buildOrlando32825FacebookLinks
};
