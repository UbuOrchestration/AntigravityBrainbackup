/**
 * PokéSniper Seller Type Profiler
 *
 * Distinguishes an AVERAGE, REGULAR PERSON (casual individual / closet / home cleanout)
 * from a RETAILER / CARD SHOP / SCALPER using 4 cross-checked signals:
 *   1. Seller Handle Analysis (TCG/card/poke/shop/collectibles/stock/breaks/hobby keywords)
 *   2. Feedback Volume Analysis (eBay feedbackScore >= 1,200 = commercial/pro seller)
 *   3. Listing Title Commercial Footprint (warehouse SKUs like "10446", "Doorbuster", "In Stock", "Ships NOW", "US Shop")
 *   4. Multi-Box Scalper Footprint (sellers carrying multiple modern sealed Pokémon listings simultaneously)
 */

// 1. Card Shop / TCG Storefront / Reseller / Scalper Handle Keywords
const TCG_SHOP_HANDLE_RE = /(poke|pkmn|pkm|tcg|card|collect|hobby|shop\b|store|vault|slab|grade|psa|cgc|break|ripz?|rips|pack|game|gaming|comic|anime|otaku|kanto|zard|charizard|pikachu|eevee|mewtwo|gengar|distro|stock|supply|wholesale|flip|resell|sales\b|bangerz|rares\b|rarez|arbitrage|mart\b|emporium|exchange|authentic|memorabilia|sportsmem|bullion|mint|loot|nerd|geek|wizard|arena|stadium|deck|binder)/i;

// 2. Commercial / Warehouse / Scalper Listing Title Signals
const COMMERCIAL_TITLE_RE = /\b(in\s+stock|ships\s+now|bf\s+doorbuster|doorbuster|presale|pre[\s-]*sale|us\s+shop|authorized\s+dealer|wholesale|4\s+boxes|price\s+per|multiple\s+available|case\s+fresh|in\s+hand\s+ready|\b10\d{3}\s*$)\b/i;

// Generic placeholder handles when individual handle wasn't shown on card grid
const UNKNOWN_GENERIC_HANDLES = new Set([
  'ebay seller',
  'mercari seller',
  'depop seller',
  'poshmark closet',
  'closet seller',
  'seller'
]);

/**
 * Counts how many listings each real seller handle has across a pool of listings
 * so multi-box scalpers (2+ sealed modern boxes) are caught even if they use a personal-sounding username.
 */
function buildSellerListingFrequency(items = []) {
  const freq = new Map();
  for (const it of items) {
    const rawHandle = String(it.sellerUsername || '').trim().toLowerCase().replace(/^@/, '');
    if (!rawHandle || UNKNOWN_GENERIC_HANDLES.has(rawHandle) || rawHandle === 'orlando local seller') continue;
    const key = `${String(it.marketplace || '').toLowerCase()}::${rawHandle}`;
    freq.set(key, (freq.get(key) || 0) + 1);
  }
  return freq;
}

/**
 * Classifies a listing's seller into:
 * - sellerType: 'REGULAR_PERSON' | 'CASUAL_SELLER' | 'SHOP_SCALPER'
 * - isRegularPerson: boolean (true ONLY for verified Regular Person / Personal Seller)
 * - sellerBadge: display label
 * - sellerReason: concise explanation shown on hover tooltip
 */
function profileSeller(item, sellerFreqMap = null) {
  const marketplace = String(item.marketplace || 'eBay US');
  const rawHandle = String(item.sellerUsername || '').trim();
  const cleanHandle = rawHandle.toLowerCase().replace(/^@/, '');
  const title = String(item.title || '');
  const isGenericHandle = !cleanHandle || UNKNOWN_GENERIC_HANDLES.has(cleanHandle);

  const feedbackScore = (item.sellerFeedbackScore !== null && item.sellerFeedbackScore !== undefined)
    ? Number(item.sellerFeedbackScore)
    : null;

  const freqKey = `${marketplace.toLowerCase()}::${cleanHandle}`;
  const activeCountOnRadar = (!isGenericHandle && sellerFreqMap) ? (sellerFreqMap.get(freqKey) || 1) : 1;

  const hasShopHandle = !isGenericHandle && TCG_SHOP_HANDLE_RE.test(cleanHandle);
  const hasCommercialTitle = COMMERCIAL_TITLE_RE.test(title);
  const isHighVolumeBulk5k = /\b([3-9]\d{3}|1\d{4})\s*\+?\s*(pokemon\s+)?(bulk\s+)?cards?\b/i.test(title);

  // Rule 1: Explicit Card Shop / TCG Handle
  if (hasShopHandle) {
    return {
      sellerType: 'SHOP_SCALPER',
      isRegularPerson: false,
      sellerBadge: 'SHOP / SCALPER',
      sellerReason: `Storefront/TCG handle ("${rawHandle}")`
    };
  }

  // Rule 2: High-volume eBay commercial store (>= 1,000 feedback)
  if (marketplace.includes('eBay') && feedbackScore !== null && feedbackScore >= 1000) {
    return {
      sellerType: 'SHOP_SCALPER',
      isRegularPerson: false,
      sellerBadge: 'SHOP / PRO SELLER',
      sellerReason: `High-volume commercial eBay store (${feedbackScore.toLocaleString()} feedback)`
    };
  }

  // Rule 3: Multi-listing scalper (3+ Pokémon listings simultaneously on radar, or 2+ modern sealed boxes)
  const isModernSealed = Boolean(item.setCode || item.isSealedBox);
  if (activeCountOnRadar >= 3 || (isModernSealed && activeCountOnRadar >= 2)) {
    return {
      sellerType: 'SHOP_SCALPER',
      isRegularPerson: false,
      sellerBadge: 'MULTI-BOX SCALPER',
      sellerReason: `Seller has ${activeCountOnRadar} active Pokémon listings on radar`
    };
  }

  // Rule 4: Commercial warehouse SKU / doorbuster / 4,000+ bulk dealer title
  if (hasCommercialTitle || isHighVolumeBulk5k) {
    return {
      sellerType: 'SHOP_SCALPER',
      isRegularPerson: false,
      sellerBadge: 'RESELLER / DEALER',
      sellerReason: hasCommercialTitle
        ? 'Commercial retail/SKU phrasing in title ("In Stock" / "Ships NOW" / SKU)'
        : 'Commercial multi-thousand card bulk dealer'
    };
  }

  // Rule 5: Mid-volume eBay seller (350 - 999 feedback) -> Casual Reseller (not high-volume shop, but experienced eBay seller)
  if (marketplace.includes('eBay') && feedbackScore !== null && feedbackScore >= 350) {
    return {
      sellerType: 'CASUAL_SELLER',
      isRegularPerson: false,
      sellerBadge: 'CASUAL RESELLER',
      sellerReason: `Experienced individual eBay seller (${feedbackScore} feedback)`
    };
  }

  // Rule 6: Mercari generic handle where seller username wasn't on search card -> inspect title style
  if (isGenericHandle && marketplace === 'Mercari') {
    // Casual conversational titles or single personal box/childhood lot vs sterile "Factory Sealed 36 Packs English 2026"
    const looksCommercialMercari = /\b(factory\s+sealed\s+36|in\s+hand|on\s+hand|not\s+presale|x[2-9]\b)\b/i.test(title);
    if (looksCommercialMercari) {
      return {
        sellerType: 'CASUAL_SELLER',
        isRegularPerson: false,
        sellerBadge: 'RESELLER',
        sellerReason: 'Reseller-formatted Mercari listing title'
      };
    }
    return {
      sellerType: 'REGULAR_PERSON',
      isRegularPerson: true,
      sellerBadge: 'REGULAR PERSON',
      sellerReason: 'Individual casual Mercari listing (non-storefront title, single unit)'
    };
  }

  // Rule 7: Craigslist local private party (as long as not multi-pack retail copy)
  if (marketplace.includes('Craigslist')) {
    return {
      sellerType: 'REGULAR_PERSON',
      isRegularPerson: true,
      sellerBadge: 'REGULAR PERSON',
      sellerReason: 'Private local Orlando Craigslist individual'
    };
  }

  // Rule 8: Verified Regular Person!
  // - Personal non-TCG handle on Depop / Poshmark / eBay
  // - Only 1 Pokémon listing on radar
  // - Low/personal eBay feedback (< 350) when on eBay
  // - Zero commercial SKUs or shop copy
  const fbDetail = (marketplace.includes('eBay') && feedbackScore !== null)
    ? `, only ${feedbackScore} personal feedback`
    : '';
  return {
    sellerType: 'REGULAR_PERSON',
    isRegularPerson: true,
    sellerBadge: 'REGULAR PERSON',
    sellerReason: `Personal account (${rawHandle}${fbDetail}), single listing, no shop/scalper markers`
  };
}

function attachSellerProfiles(items = [], freqPool = null) {
  const freqMap = buildSellerListingFrequency(freqPool || items);
  return items.map(it => {
    const prof = profileSeller(it, freqMap);
    return {
      ...it,
      sellerType: prof.sellerType,
      isRegularPerson: prof.isRegularPerson,
      sellerBadge: prof.sellerBadge,
      sellerReason: prof.sellerReason
    };
  });
}

module.exports = {
  buildSellerListingFrequency,
  profileSeller,
  attachSellerProfiles
};
