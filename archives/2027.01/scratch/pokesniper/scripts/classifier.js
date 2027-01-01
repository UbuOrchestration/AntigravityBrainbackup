/**
 * PokéSniper Sealed Integrity & Arbitrage Classifier
 *
 * Responsibilities:
 * 1. Automatically blocks Open / No-Pack / Empty Box / Accessory-Only junk ("Good job moving the No Pack / Open to Junk")
 * 2. Automatically blocks Counterfeit Traps (e.g. fake $44.99 English Pokémon 151 36-pack Booster Boxes, sub-$78 36-pack display traps)
 * 3. Filters out Non-English boxes (Japanese/Korean/Chinese), Graded/Single cards, Loose 1-pack listings, and Multi-box wholesale cases
 * 4. Computes Landed Price, $/Pack, % vs Official MSRP, % vs Sealed Market Value, Recommended Best Offer, and Snipe Verdict
 */

const { SEALED_FORMATS, MODERN_SETS, getFormatById } = require('./catalog');

// 1. Open / No-Pack / Empty / Accessory-Only / Ripped-Seal Junk Patterns
const OPEN_OR_EMPTY_PATTERNS = [
  { re: /\b(no\s+packs?|without\s+packs?|packs?\s+not\s+included|packs?\s+removed|no\s+booster\s+packs?|0\s+packs?|with\s+[1-3]\s+pok[eé]mon\s+packs?)\b/i, code: 'OPEN_NO_PACKS', label: 'OPEN · No/Partial Packs' },
  { re: /\b(empty\s+box|empty\s+etb|empty\s+tin|empty\s+case|empty\s+display|box\s+only|storage\s+box\s+only|etb\s+box\s+only)\b/i, code: 'EMPTY_BOX', label: 'EMPTY BOX' },
  { re: /\b(sleeves?\s+(and\s+dice\s+)?only|dice\s+only|dice\s+set|damage\s+counters?|65\s+sleeves|card\s+sleeves\s+pack|energy\s+cards?\s+pack|accessories\s+only|dividers?\s+only|player'?s?\s+guide(\s+only)?|binder\s+only|poster\s+only|playmat\s+only|coins?\s+only|promo\s+card(\s+only)?|promo\s+holo|promo\s+only|no\s+promo|black\s+star|from\s+[a-z0-9\s&'-]+\s+(etb|elite\s+trainer\s+box|upc)|\bsvp\s*\d+|\bpromo\s+svp\d*)\b/i, code: 'OPEN_NO_PACKS', label: 'PROMO / ACCESSORY ONLY' },
  { re: /\b(opened|open\s+box|unsealed|resealed|ripped\s+seal|torn\s+seal|broken\s+seal|with\s+rip|small\s+rip|small\s+tear|minor\s+tear|with\s+tear|tear\s+in\s+(plastic|seal|wrap)|damaged\s+seal)\b/i, code: 'OPEN_NO_PACKS', label: 'OPEN / DAMAGED SEAL' },
  { re: /\b(acrylic\s+case\s+only|protector\s+case\s+only|display\s+case\s+only|pet\s+protector|box\s+protector\s+only|magnetic\s+acrylic\s+case|no\s+etb\s+included|box\s+not\s+included)\b/i, code: 'EMPTY_BOX', label: 'PROTECTOR CASE ONLY' },
  { re: /\b(code\s+cards?|digital\s+code|ptcgl|tcg\s+live\s+code|online\s+code)\b/i, code: 'JUNK_NON_SEALED', label: 'DIGITAL CODE CARD' },
  { re: /\b(rip\s*(and|&|n)\s*ship|live\s+break|box\s+break|mystery\s+box|mystery\s+pack|repack|custom\s+pack)\b/i, code: 'JUNK_NON_SEALED', label: 'BREAK / MYSTERY REPACK' }
];

// 2. Explicit Fake / Proxy Patterns
const COUNTERFEIT_KEYWORD_RE = /\b(proxy|replica|reproduction|fan\s*made|custom\s+cards?|diy\s+cards?|fake|unauthentic|bootleg|inspired\s+cards?)\b/i;

// 3. Foreign Language Patterns (prevent $38 Korean/Japanese 30-pack boxes from polluting English US MSRP radar)
const FOREIGN_LANGUAGE_RE = /\b(japanese|korean|chinese|s-chinese|t-chinese|simplified\s+chinese|traditional\s+chinese|thai|indonesian|spanish|french|german|italian|portuguese|jpn\s+ver|kor\s+ver|sv2a|sv4a|sv6a|sv7a|sv8a|sv9a|s12a)\b/i;

// 4. Multi-Unit Wholesale Cases / Lots / Costco 2-Packs (exclude from single-box MSRP comparison)
const MULTI_UNIT_CASE_RE = /\b(sealed\s+case|case\s+of\s+\d+|\d+\s+box\s+case|10\s*box|6\s*box|4\s*box|10\s*lots?|\blot\b|2[\s-]*pack|two[\s-]*pack|selling\s+both|w\/\s*booster\s+bundle|\+\s*booster\s+bundle|and\s+booster\s+bundle|booster\s+bundles\b|lot\s+of\s+[2-9]|lot\s+of\s+\d{2}|bundle\s+of\s+[2-9]|set\s+of\s+[2-9]|art\s+set\s+of|[2-9]x\s+|x[2-9]\b|x10\b|pair\s+of\s+etb|both\s+etbs?)\b/i;

// 5. Single Cards / Slabs / Loose 1-Pack Blisters / Multi-Choice Variation Dropdowns
const SINGLE_CARD_OR_LOOSE_PACK_RE = /\b(psa\s*\d+|bgs\s*\d+|cgc\s*\d+|sgc\s*\d+|tag\s*\d+|graded\s+card|single\s+card|sleeved\s+booster\s+pack|1\s+booster\s+pack|single\s+booster\s+pack|checklane\s+blister|coin\s+blister|3\s+pack\s+blister|three\s+pack\s+blister|mini\s+tin|poke\s*ball\s+tin|build\s*&\s*battle\s+box|build\s+and\s+battle\s+box|half\s+booster\s+box|18\s+packs?|pick\s+your|choose\s+your|you\s+pick|select\s+your)\b/i;

/**
 * Infers which Sealed Format a listing title actually represents
 */
function detectSealedFormat(title) {
  const t = String(title || '').toLowerCase();

  // Check Ultra / Super-Premium Collection first
  if (/\b(ultra[\s-]*premium\s+collection|super[\s-]*premium\s+collection|\bupc\b|\bspc\b)\b/i.test(t)) {
    return 'UPC_SPC';
  }

  // Check Booster Bundle (6-pack) BEFORE Booster Box so "Booster Bundle Box" doesn't misclassify as 36-pack!
  if (/\b(booster\s+bundle|6[\s-]*pack\s+bundle|6\s+booster\s+packs\s+bundle)\b/i.test(t)) {
    return 'BOOSTER_BUNDLE';
  }

  // Check Pokémon Center Exclusive ETB BEFORE Standard ETB
  if (/\b(pok[eé]mon\s+center|\bpkc\b|\bpc\s+etb\b|\bpc\s+exclusive\b)\b/i.test(t) && /\b(elite\s+trainer\s+box|\betb\b)\b/i.test(t)) {
    return 'PC_ETB';
  }

  // Check Standard ETB
  if (/\b(elite\s+trainer\s+box|\betb\b)\b/i.test(t)) {
    return 'STANDARD_ETB';
  }

  // Check 36-Pack Booster Display Box
  if (/\b(booster\s+box|booster\s+display\s+box|36\s*packs?|36[\s-]*pack|36\s*ct)\b/i.test(t)) {
    return 'BOOSTER_BOX';
  }

  // Check Collection / Special Box (Poster, Binder, Ex Box, Figure Collection, Tech Sticker / 4-6 pack boxes)
  if (/\b(poster\s+collection|binder\s+collection|figure\s+collection|special\s+collection|premium\s+collection|illustration\s+collection|ex\s+box|collection\s+box|alakazam\s+ex|zapdos\s+ex|surprise\s+box|blooming\s+waters)\b/i.test(t)) {
    return 'COLLECTION_BOX';
  }

  return null;
}

/**
 * Verifies the title actually belongs to the target Set (and not a different set keyword stuffed)
 */
function detectMatchingSet(title, hintedSet = null) {
  const t = String(title || '').toLowerCase();

  if (hintedSet) {
    const matchesHint = hintedSet.aliases.some(a => t.includes(a.toLowerCase())) ||
      t.includes(hintedSet.name.toLowerCase()) ||
      t.includes(hintedSet.searchAlias.toLowerCase());
    if (matchesHint) {
      // Special guard for "Mega Evolution" (ME01) so ME02/ME03/ME04/ME05/ME06 don't get bucketed into ME01
      if (hintedSet.code === 'ME01') {
        const otherMe = ['phantasmal flames', 'ascended heroes', 'perfect order', 'chaos rising', 'pitch black', 'delta reign', '30th'];
        if (otherMe.some(o => t.includes(o))) return null;
      }
      // Special guard for "Scarlet & Violet Base" (SV01) so "Scarlet & Violet 151" or "Scarlet & Violet Prismatic" don't bucket into SV01
      if (hintedSet.code === 'SV01') {
        const otherSv = MODERN_SETS.filter(s => s.code !== 'SV01');
        if (otherSv.some(s => t.includes(s.name.toLowerCase()) || s.aliases.some(a => t.includes(a.toLowerCase())))) {
          return null;
        }
      }
      return hintedSet;
    }
  }

  // Fallback scan across all sets (most specific first: non-base sets before ME01/SV01)
  const ordered = [...MODERN_SETS].sort((a, b) => {
    if (a.code === 'SV01' || a.code === 'ME01') return 1;
    if (b.code === 'SV01' || b.code === 'ME01') return -1;
    return b.name.length - a.name.length;
  });

  for (const s of ordered) {
    if (t.includes(s.name.toLowerCase()) || s.aliases.some(a => t.includes(a.toLowerCase()))) {
      return s;
    }
  }
  return null;
}

/**
 * Classifies a raw marketplace listing into:
 * - status: 'CLEAN_RADAR' | 'MARKET_WATCH' | 'BLOCKED_JUNK' | 'IGNORED_NON_TARGET'
 */
function classifySealedListing(rawItem, hintedSet = null, userDismissedIds = new Set()) {
  const title = String(rawItem.title || '').trim();
  const itemId = String(rawItem.itemId || '');
  const price = Number(rawItem.price || 0);
  const shipping = Number(rawItem.shipping || 0);
  const landedPrice = Math.round((price + shipping) * 100) / 100;
  const condition = String(rawItem.condition || '');
  const buyingOptions = Array.isArray(rawItem.buyingOptions) ? rawItem.buyingOptions : ['FIXED_PRICE'];
  const acceptsBestOffer = buyingOptions.includes('BEST_OFFER');
  const isAuction = buyingOptions.includes('AUCTION') && !buyingOptions.includes('FIXED_PRICE');

  if (!title || price <= 0 || landedPrice <= 0 || !rawItem.itemWebUrl || !buyingOptions.includes('FIXED_PRICE')) {
    return { status: 'IGNORED_NON_TARGET', reason: 'Auction-only without Buy-It-Now price or missing direct URL' };
  }

  const matchedSet = detectMatchingSet(title, hintedSet);
  if (!matchedSet) {
    return { status: 'IGNORED_NON_TARGET', reason: 'Title does not match target modern set' };
  }

  // User manually moved to Junk
  if (userDismissedIds.has(itemId)) {
    return {
      status: 'BLOCKED_JUNK',
      blockCode: 'USER_JUNK',
      blockBadge: 'USER MOVED TO JUNK',
      blockReason: 'Manually dismissed to Junk by user',
      setCode: matchedSet.code,
      setName: matchedSet.name,
      tier: matchedSet.tier,
      formatId: detectSealedFormat(title) || 'UNKNOWN',
      landedPrice,
      price,
      shipping,
      rawItem
    };
  }

  // Check Open / No-Pack / Empty Box Junk FIRST (so user sees blocked junk caught!)
  for (const rule of OPEN_OR_EMPTY_PATTERNS) {
    if (rule.re.test(title)) {
      return {
        status: 'BLOCKED_JUNK',
        blockCode: rule.code,
        blockBadge: rule.label,
        blockReason: `Excluded open/empty/no-pack listing ("${title.slice(0, 72)}")`,
        setCode: matchedSet.code,
        setName: matchedSet.name,
        tier: matchedSet.tier,
        formatId: detectSealedFormat(title) || 'STANDARD_ETB',
        landedPrice,
        price,
        shipping,
        rawItem
      };
    }
  }

  // Check Pre-Owned / Used condition on eBay (sealed products must be New / Factory Sealed)
  if (/\b(used|pre-owned|open box|for parts)\b/i.test(condition)) {
    return {
      status: 'BLOCKED_JUNK',
      blockCode: 'OPEN_NO_PACKS',
      blockBadge: `OPEN · ${condition.toUpperCase()}`,
      blockReason: `Listing condition is "${condition}" instead of Factory Sealed New`,
      setCode: matchedSet.code,
      setName: matchedSet.name,
      tier: matchedSet.tier,
      formatId: detectSealedFormat(title) || 'STANDARD_ETB',
      landedPrice,
      price,
      shipping,
      rawItem
    };
  }

  // Check Counterfeit Keywords
  if (COUNTERFEIT_KEYWORD_RE.test(title)) {
    return {
      status: 'BLOCKED_JUNK',
      blockCode: 'COUNTERFEIT_TRAP',
      blockBadge: 'COUNTERFEIT / PROXY TRAP',
      blockReason: 'Title contains proxy/replica/custom counterfeit indicator',
      setCode: matchedSet.code,
      setName: matchedSet.name,
      tier: matchedSet.tier,
      formatId: detectSealedFormat(title) || 'BOOSTER_BOX',
      landedPrice,
      price,
      shipping,
      rawItem
    };
  }

  // Check Foreign Language Set / Box
  if (
    FOREIGN_LANGUAGE_RE.test(title) ||
    (Array.isArray(matchedSet.japaneseTrapTerms) && matchedSet.japaneseTrapTerms.some(term => title.toLowerCase().includes(term)))
  ) {
    return {
      status: 'IGNORED_NON_TARGET',
      reason: 'Non-English language release'
    };
  }

  // Exclude multi-box cases, single cards, graded slabs, or 1-pack blisters
  if (MULTI_UNIT_CASE_RE.test(title) || SINGLE_CARD_OR_LOOSE_PACK_RE.test(title)) {
    return {
      status: 'IGNORED_NON_TARGET',
      reason: 'Multi-box case, graded slab, or single loose pack'
    };
  }

  const formatId = detectSealedFormat(title);
  if (!formatId) {
    return {
      status: 'IGNORED_NON_TARGET',
      reason: 'Not one of the 6 tracked sealed box formats'
    };
  }

  const formatObj = getFormatById(formatId);

  // CRITICAL COUNTERFEIT TRAP #1: Special Set claiming to be an English 36-Pack Booster Box!
  // (e.g. Fake $44.99 English Pokémon 151 Booster Box!)
  if (formatId === 'BOOSTER_BOX' && matchedSet.isSpecialSet) {
    return {
      status: 'BLOCKED_JUNK',
      blockCode: 'COUNTERFEIT_TRAP',
      blockBadge: 'FAKE 36PK TRAP',
      blockReason: `${matchedSet.name} (#${matchedSet.code}) is a Special Set and NEVER released an English 36-pack Booster Box — counterfeit trap blocked.`,
      setCode: matchedSet.code,
      setName: matchedSet.name,
      tier: matchedSet.tier,
      formatId,
      landedPrice,
      price,
      shipping,
      rawItem
    };
  }

  // CRITICAL COUNTERFEIT TRAP #2: Price below authentic wholesale floor (e.g. $44.99 Booster Box or $15 ETB)
  if (!isAuction && landedPrice < formatObj.minAuthenticFloor) {
    return {
      status: 'BLOCKED_JUNK',
      blockCode: 'COUNTERFEIT_TRAP',
      blockBadge: 'SUB-FLOOR FAKE / EMPTY TRAP',
      blockReason: `Landed price ($${landedPrice.toFixed(2)}) is below authentic floor ($${formatObj.minAuthenticFloor.toFixed(2)}) for ${formatObj.shortName} — high counterfeit or empty-box trap risk.`,
      setCode: matchedSet.code,
      setName: matchedSet.name,
      tier: matchedSet.tier,
      formatId,
      landedPrice,
      price,
      shipping,
      rawItem
    };
  }

  // Seller feedback safety check (block 0-feedback burner accounts and <92% feedback sellers)
  const feedbackScore = rawItem.sellerFeedbackScore !== null && rawItem.sellerFeedbackScore !== undefined
    ? Number(rawItem.sellerFeedbackScore)
    : 0;
  const feedbackPct = rawItem.sellerFeedbackPct !== null && rawItem.sellerFeedbackPct !== undefined
    ? Number(rawItem.sellerFeedbackPct)
    : 0;
  if (feedbackScore < 3 || feedbackPct < 92) {
    return {
      status: 'BLOCKED_JUNK',
      blockCode: 'LOW_FEEDBACK_RISK',
      blockBadge: feedbackScore < 3 ? `0-FEEDBACK RISK (${feedbackScore})` : `LOW SELLER ${feedbackPct}%`,
      blockReason: feedbackScore < 3
        ? `Unverified burner/new seller (${feedbackScore} feedback) blocked for sealed box safety.`
        : `Seller feedback (${feedbackPct}%) is below PokéSniper's 92% sealed authenticity threshold.`,
      setCode: matchedSet.code,
      setName: matchedSet.name,
      tier: matchedSet.tier,
      formatId,
      landedPrice,
      price,
      shipping,
      rawItem
    };
  }

  // Compute Arbitrage & Snipe Telemetry (uses live dynamic market median when passed, otherwise catalog baseline)
  const msrp = formatObj.msrp;
  const dynamicEst = Number(rawItem.dynamicMarketEst || 0);
  const marketEst = dynamicEst > 0
    ? dynamicEst
    : ((matchedSet.marketEst && matchedSet.marketEst[formatId]) ? matchedSet.marketEst[formatId] : msrp);

  // Reject wildly overpriced museum listings (> 2.25x marketEst) so radar stays clean
  if (landedPrice > marketEst * 2.25) {
    return { status: 'IGNORED_NON_TARGET', reason: 'Overpriced outlier (>2.25x market)' };
  }

  const packs = formatObj.packs;
  const pricePerPack = Math.round((landedPrice / packs) * 100) / 100;
  const vsMsrpPct = Math.round(((landedPrice - msrp) / msrp) * 1000) / 10;
  const vsMarketPct = Math.round(((landedPrice - marketEst) / marketEst) * 1000) / 10;
  const savingsVsMarket = Math.round((marketEst - landedPrice) * 100) / 100;
  const estResaleAfterFees = Math.round((marketEst * 0.8675 - landedPrice) * 100) / 100;

  // Determine whether this listing qualifies for the active Snipe Radar (#)
  // Tier-aware snipe rules matching the Desirability Tier List:
  // - S-Tier: <= MSRP * 1.08 OR <= marketEst * 0.94 OR (acceptsBestOffer && <= marketEst * 1.03)
  // - A-Tier: <= MSRP * 1.03 OR <= marketEst * 0.93 OR (acceptsBestOffer && <= marketEst * 1.00)
  // - B-Tier: <= MSRP * 0.98 OR <= marketEst * 0.92 OR (acceptsBestOffer && <= MSRP * 1.05)
  // - C-Tier: <= MSRP * 0.90 (10%-20% below MSRP!) OR (acceptsBestOffer && <= MSRP * 0.96)
  // Plus Collection Box rule: best sniped <= ~$22 landed (or <= 88% of market on S-tier sets)
  let qualifiesForRadar = false;
  let verdict = 'MARKET_WATCH';
  let verdictLabel = 'At Market';

  if (formatId === 'COLLECTION_BOX' && matchedSet.tier !== 'S' && landedPrice > 24.50 && !acceptsBestOffer) {
    qualifiesForRadar = false;
  } else if (matchedSet.tier === 'S') {
    if (landedPrice <= msrp * 1.05 || vsMarketPct <= -12) {
      qualifiesForRadar = true;
      verdict = landedPrice <= msrp ? 'UNDER_MSRP' : 'GRAIL_SNIPE';
      verdictLabel = landedPrice <= msrp ? 'GRAIL ≤ MSRP' : `GRAIL ${vsMarketPct}% MKT`;
    } else if (vsMarketPct <= -5) {
      qualifiesForRadar = true;
      verdict = 'BELOW_MARKET';
      verdictLabel = `${vsMarketPct}% vs Market`;
    } else if (acceptsBestOffer && vsMarketPct <= 4) {
      qualifiesForRadar = true;
      verdict = 'OFFER_TARGET';
      verdictLabel = 'SEND OFFER TARGET';
    }
  } else if (matchedSet.tier === 'A') {
    if (landedPrice <= msrp) {
      qualifiesForRadar = true;
      verdict = 'UNDER_MSRP';
      verdictLabel = `${vsMsrpPct}% UNDER MSRP`;
    } else if (vsMarketPct <= -7) {
      qualifiesForRadar = true;
      verdict = 'BELOW_MARKET';
      verdictLabel = `${vsMarketPct}% vs Market`;
    } else if (acceptsBestOffer && vsMarketPct <= 2) {
      qualifiesForRadar = true;
      verdict = 'OFFER_TARGET';
      verdictLabel = 'SEND OFFER TARGET';
    }
  } else if (matchedSet.tier === 'B') {
    if (landedPrice <= msrp * 0.96) {
      qualifiesForRadar = true;
      verdict = 'UNDER_MSRP';
      verdictLabel = `${vsMsrpPct}% UNDER MSRP`;
    } else if (vsMarketPct <= -7) {
      qualifiesForRadar = true;
      verdict = 'BELOW_MARKET';
      verdictLabel = `${vsMarketPct}% vs Market`;
    } else if (acceptsBestOffer && (landedPrice <= msrp * 1.04 || vsMarketPct <= 0)) {
      qualifiesForRadar = true;
      verdict = 'OFFER_TARGET';
      verdictLabel = 'OFFER SUB-MSRP';
    }
  } else {
    // C-Tier: Target when landed cost is sub-MSRP or >=10% below live market median
    if (landedPrice <= msrp * 0.92) {
      qualifiesForRadar = true;
      verdict = 'UNDER_MSRP';
      verdictLabel = `${vsMsrpPct}% SUB-MSRP`;
    } else if (vsMarketPct <= -10) {
      qualifiesForRadar = true;
      verdict = 'BELOW_MARKET';
      verdictLabel = `${vsMarketPct}% vs Market`;
    } else if (acceptsBestOffer && (landedPrice <= msrp || vsMarketPct <= -4)) {
      qualifiesForRadar = true;
      verdict = 'OFFER_TARGET';
      verdictLabel = 'SEND OFFER TARGET';
    }
  }

  // Recommended instant offer price when Best Offer is active (typically 86% of ask, capped at target ceiling)
  const recommendedOffer = acceptsBestOffer
    ? Math.round(Math.max(formatObj.minAuthenticFloor + 2, Math.min(price * 0.86, marketEst * 0.88 - shipping)) * 100) / 100
    : null;

  // Snipe Score (0-100) for ranking best live opportunities at top of grid
  const tierBonus = matchedSet.tier === 'S' ? 24 : (matchedSet.tier === 'A' ? 16 : (matchedSet.tier === 'B' ? 9 : 2));
  const formatBonus = formatObj.tier === 'S' ? 14 : (formatObj.tier === 'A' ? 10 : (formatObj.tier === 'B' ? 6 : 2));
  const discountScore = Math.max(-20, Math.min(50, -vsMarketPct * 1.8));
  const offerBonus = acceptsBestOffer ? 7 : 0;
  const snipeScore = Math.max(1, Math.min(99, Math.round(35 + tierBonus + formatBonus + discountScore + offerBonus)));

  return {
    status: qualifiesForRadar ? 'CLEAN_RADAR' : 'MARKET_WATCH',
    item: {
      id: itemId,
      title,
      marketplace: rawItem.marketplace || 'eBay US',
      productUrl: rawItem.itemWebUrl, // DIRECT link to product sales page for instant Buy / Offer!
      imageUrl: rawItem.imageUrl || null,
      setCode: matchedSet.code,
      setName: matchedSet.name,
      setTier: matchedSet.tier,
      era: matchedSet.era,
      isSpecialSet: matchedSet.isSpecialSet,
      formatId: formatObj.id,
      formatName: formatObj.name,
      formatShort: formatObj.shortName,
      formatTier: formatObj.tier,
      packs,
      price,
      shipping,
      shippingEstimated: Boolean(rawItem.shippingEstimated),
      landedPrice,
      pricePerPack,
      msrp,
      marketEst,
      vsMsrpPct,
      vsMarketPct,
      savingsVsMarket,
      estResaleAfterFees,
      buyingOptions,
      acceptsBestOffer,
      isAuction,
      recommendedOffer,
      verdict,
      verdictLabel,
      snipeScore,
      sellerUsername: rawItem.sellerUsername || 'eBay Seller',
      sellerFeedbackPct: feedbackPct,
      sellerFeedbackScore: rawItem.sellerFeedbackScore || null,
      itemLocation: rawItem.itemLocation || 'US',
      listedAt: rawItem.itemCreationDate || null,
      scannedAt: new Date().toISOString()
    }
  };
}

module.exports = {
  classifySealedListing,
  detectSealedFormat,
  detectMatchingSet
};
