/**
 * Cassini 2026 Vintage Pokémon TCG Title, Item Specifics & Mobile Description Generator
 * Enforces <= 80 character search-dense titles with zero punctuation spam.
 */

const { normalizeCondition } = require('./tcg_parser');
const { priceBulkLot, classifyCardsPreview } = require('./hybrid_router');
const { computeEbayFeeBreakdown } = require('./ebay_comps');

function sanitizeCassiniTitle(raw) {
  let cleaned = String(raw || '')
    // Keep alphanumeric, spaces, slash (for card numbers like 46/102), and apostrophe (for Blaine's / Sabrina's)
    .replace(/[^a-zA-Z0-9\s/'&]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (cleaned.length <= 80) return cleaned;

  // Trim whole words gracefully to stay <= 80 characters
  const words = cleaned.split(' ');
  let acc = '';
  for (const w of words) {
    const candidate = acc ? `${acc} ${w}` : w;
    if (candidate.length > 80) break;
    acc = candidate;
  }
  return acc.trim();
}

function formatFinishToken(finish) {
  if (finish === 'Reverse Holo') return 'Reverse Holo';
  if (finish === 'Holo') return 'Holo';
  return 'Non Holo';
}

function buildSingleTitle(card) {
  const finishTok = formatFinishToken(card.finish);
  const edTok = card.edition === '1st Edition' ? '1st Edition' : (card.edition === 'Shadowless' ? 'Shadowless' : 'Unlimited');
  const setClean = card.set && card.set !== 'Unknown Vintage Set' ? card.set : 'Vintage';
  const parts = [
    'Pokemon',
    card.name,
    card.cardNumber || '',
    setClean,
    card.year ? String(card.year) : '',
    edTok,
    finishTok,
    card.rarity || '',
    card.condition || 'LP',
    'Vintage TCG'
  ].filter(Boolean);

  return sanitizeCassiniTitle(parts.join(' '));
}

function buildVariationSetTitle(group) {
  const edTok = group.edition === '1st Edition' ? '1st Edition' : (group.edition === 'Shadowless' ? 'Shadowless' : 'Unlimited');
  const eraTok = /wotc/i.test(group.era || '') ? 'WotC' : 'Vintage';
  const parts = [
    'Pokemon',
    group.set,
    group.year ? String(group.year) : '',
    edTok,
    'Pick Your Card Complete Your Set',
    eraTok,
    'TCG'
  ].filter(Boolean);

  return sanitizeCassiniTitle(parts.join(' '));
}

function buildBulkLotTitle(lot) {
  const uniqueSets = [...new Set(lot.cards.map(c => c.set).filter(s => s && s !== 'Unknown Vintage Set'))];
  const topSets = uniqueSets.slice(0, 3).join(' ');
  const eraTok = /wotc/i.test(lot.era || '') ? 'WotC Vintage' : `${lot.era || 'Vintage'}`;
  const parts = [
    'Pokemon',
    eraTok,
    'Unlimited Non Holo Bulk Lot',
    `${lot.totalPhysicalCards} Cards`,
    topSets,
    'TCG'
  ].filter(Boolean);

  return sanitizeCassiniTitle(parts.join(' '));
}

function buildSingleListingPayload(card, settings = {}) {
  const condMeta = normalizeCondition(card.condition);
  const price = Number(card.recommendedPrice) || 4.49;
  const useEse = price <= 20.00;
  const shippingService = useEse ? 'US_eBayStandardEnvelope' : 'USPSParcel';
  const shippingCost = useEse ? (Number(settings.eseShippingCost) || 1.12) : (Number(settings.groundShippingCost) || 4.99);
  const addlShipCost = useEse ? 0.15 : 0.25;
  const fees = computeEbayFeeBreakdown(price, shippingCost, shippingCost, Number(card.costBasis) || 0);

  const skuBase = `${card.set}-${card.cardNumber || '00'}-${card.name}-${card.condition}`
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 34);
  const sku = `TCG-KANNEM-SGL-${skuBase}`;

  const title = buildSingleTitle(card);
  const itemSpecifics = {
    Game: 'Pokémon TCG',
    'Card Name': card.name,
    Character: card.name.replace(/^(Dark|Light|Brock's|Misty's|Lt\. Surge's|Erika's|Koga's|Sabrina's|Blaine's|Giovanni's|Team Magma's|Team Aqua's)\s+/i, ''),
    Set: card.set && card.set !== 'Unknown Vintage Set' ? card.set : 'Vintage Pokémon',
    ...(card.cardNumber ? { 'Card Number': card.cardNumber } : {}),
    ...(card.rarity ? { Rarity: card.rarity } : {}),
    Finish: card.finish === 'Non-Holo' ? 'Regular' : card.finish,
    ...(card.edition === '1st Edition' ? { Features: '1st Edition' } : (card.edition === 'Shadowless' ? { Features: 'Shadowless' } : { Features: 'Unlimited' })),
    ...(card.year ? { 'Year Manufactured': String(card.year) } : {}),
    Manufacturer: card.manufacturer || 'Nintendo',
    Language: 'English',
    Vintage: 'Yes',
    'Card Size': 'Standard'
  };

  const description = [
    `Authentic Vintage Pokémon TCG Single: ${card.name} ${card.cardNumber ? `(${card.cardNumber})` : ''} — ${card.set} (${card.edition}, ${card.finish}).`,
    '',
    `• Condition: ${condMeta.label} (${condMeta.code}) — authentic ${card.year || 'vintage'} English print. Items should be assumed to contain signs of play & wear.`,
    `• Edition & Finish: ${card.edition} | ${card.finish}${card.rarity ? ` | ${card.rarity}` : ''}`,
    `• Packaging: Ships securely inside a penny sleeve, rigid toploader, and team bag.`,
    `• Tracked US Domestic Shipping: ${useEse ? `eBay Standard Envelope with tracking ($${shippingCost.toFixed(2)} first card, +$0.20 each additional card — US Only, no international).` : 'USPS Ground Advantage with full tracking in bubble mailer (US Only).'}`,
    `• Multi-Card Discount: Combine multiple vintage singles or "You Pick" cards in your cart to save automatically!`,
    '',
    'Item received may be a different card than the one shown depending on stock availability.'
  ].join('\n');

  const customEps = Array.isArray(card.epsHostedUrls) ? card.epsHostedUrls.filter(Boolean) : [];
  const imageUrls = customEps.length > 0
    ? customEps
    : (card.referenceImageUrl ? [card.referenceImageUrl] : []);

  return {
    id: `lst-sgl-${card.id}`,
    sku,
    listingType: 'SINGLE',
    categoryId: '183454',
    title,
    description,
    price,
    quantity: Math.max(1, Number(card.quantity) || 1),
    conditionId: condMeta.ebayConditionId,
    conditionDescriptorId: condMeta.descriptorId,
    conditionDescriptorValueId: condMeta.descriptorValueId,
    conditionCode: condMeta.code,
    shippingService,
    shippingCost,
    additionalShippingCost: addlShipCost,
    itemSpecifics,
    imageUrls,
    photoAuthenticityMode: customEps.length > 0 ? 'CUSTOM_UPLOADED' : (imageUrls.length > 0 ? 'REFERENCE_SCAN' : 'MISSING'),
    variations: [],
    cardIds: [card.id],
    feeBreakdown: fees,
    status: 'DRAFT',
    ebayItemId: null,
    ebayViewUrl: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function buildVariationSetListingPayload(group, settings = {}) {
  const setSlug = `${group.set}-${group.edition}`
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const sku = `TCG-KANNEM-SET-${setSlug}`;
  const title = buildVariationSetTitle(group);

  const minFloor = Number(settings.minVariationPrice) || 1.25;
  const shippingCost = Number(settings.eseShippingCost) || 1.12;

  // Build variation rows (up to 250 per eBay spec)
  const usedLabels = new Set();
  const variations = group.cards.slice(0, 250).map((c, idx) => {
    const numPad = c.cardNumber ? `#${c.cardNumber} ` : '';
    let optionLabel = `${numPad}${c.name} (${c.condition})`.slice(0, 60);
    if (usedLabels.has(optionLabel)) {
      optionLabel = `${numPad}${c.name} (${c.condition}) [${idx + 1}]`.slice(0, 60);
    }
    usedLabels.add(optionLabel);

    const varPrice = Math.min(19.99, Math.max(minFloor, Number(c.recommendedPrice) || minFloor));
    const customEps = Array.isArray(c.epsHostedUrls) ? c.epsHostedUrls.filter(Boolean) : [];
    const varImage = customEps[0] || c.referenceImageUrl || null;

    return {
      cardId: c.id,
      sku: `${sku}-${idx + 1}`.slice(0, 50),
      optionName: 'Card',
      optionValue: optionLabel,
      name: c.name,
      cardNumber: c.cardNumber,
      condition: c.condition,
      price: varPrice,
      quantity: Math.max(1, Number(c.quantity) || 1),
      imageUrl: varImage
    };
  });

  // Dominant condition descriptor across the set for listing-level 183454 ConditionDescriptor
  const condCounts = {};
  for (const c of group.cards) {
    condCounts[c.condition] = (condCounts[c.condition] || 0) + (Number(c.quantity) || 1);
  }
  const topCondCode = Object.entries(condCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'LP';
  const condMeta = normalizeCondition(topCondCode);

  const galleryImages = [
    ...new Set(variations.map(v => v.imageUrl).filter(Boolean))
  ].slice(0, 12);

  const hasCustomPhotos = group.cards.some(c => Array.isArray(c.epsHostedUrls) && c.epsHostedUrls.length > 0);
  const minPrice = Math.min(...variations.map(v => v.price));
  const avgPrice = Math.round((variations.reduce((s, v) => s + v.price, 0) / Math.max(1, variations.length)) * 100) / 100;
  const totalQty = variations.reduce((s, v) => s + v.quantity, 0);

  // Simulate a typical 3-card buyer checkout for realistic fee/net reporting
  const typical3CardFees = computeEbayFeeBreakdown(avgPrice * 3, shippingCost + 0.30, shippingCost + 0.20, 0);

  const itemSpecifics = {
    Game: 'Pokémon TCG',
    Set: group.set,
    Finish: 'Regular',
    Features: group.edition === '1st Edition' ? '1st Edition' : (group.edition === 'Shadowless' ? 'Shadowless' : 'Unlimited'),
    ...(group.year ? { 'Year Manufactured': String(group.year) } : {}),
    Manufacturer: group.manufacturer || 'Nintendo',
    Language: 'English',
    Vintage: 'Yes',
    'Card Size': 'Standard'
  };

  const description = [
    `Complete Your Vintage ${group.year ? `${group.year} ` : ''}${group.set} (${group.edition}) Pokémon Set — Pick Your Exact Cards from the Dropdown Menu!`,
    '',
    `• 100% Authentic Vintage English Pokémon TCG singles (${group.edition} print, primarily Non-Holo Commons, Uncommons & Rares).`,
    `• Condition & Wear: Items should be assumed to contain signs of play & wear. Every dropdown option displays that card's condition tier.`,
    `• Combined Tracked US Shipping: Only $${shippingCost.toFixed(2)} eBay Standard Envelope tracked shipping on your first card, plus just $0.20 for each additional card (US Domestic Only, no international)! Orders over $20 or 15+ cards automatically upgrade to USPS Ground Advantage bubble mailer protection.`,
    `• Secure Protection: Cards ship sleeved in rigid toploaders / semi-rigid card savers inside a sealed team bag.`,
    `• Tip: Use "Add to Cart" for each card you need from the dropdown before checking out so combined shipping & multi-card savings apply automatically!`,
    '',
    'Item received may be a different card than the one shown depending on stock availability.'
  ].join('\n');

  return {
    id: `lst-set-${setSlug.toLowerCase()}`,
    sku,
    listingType: 'VARIATION_SET',
    categoryId: '183454',
    title,
    description,
    price: minPrice,
    avgVariationPrice: avgPrice,
    quantity: totalQty,
    conditionId: condMeta.ebayConditionId,
    conditionDescriptorId: condMeta.descriptorId,
    conditionDescriptorValueId: condMeta.descriptorValueId,
    conditionCode: condMeta.code,
    shippingService: 'US_eBayStandardEnvelope',
    shippingCost,
    additionalShippingCost: 0.15,
    itemSpecifics,
    imageUrls: galleryImages,
    photoAuthenticityMode: hasCustomPhotos ? 'CUSTOM_UPLOADED' : (galleryImages.length > 0 ? 'REFERENCE_SCAN' : 'MISSING'),
    variations,
    cardIds: group.cards.map(c => c.id),
    feeBreakdown: typical3CardFees,
    feeNote: 'Estimated on typical 3-card combined checkout',
    status: 'DRAFT',
    ebayItemId: null,
    ebayViewUrl: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function buildBulkLotListingPayload(lot, index, settings = {}) {
  const pricing = priceBulkLot(lot.cards, settings);
  const eraSlug = String(lot.era || 'VINTAGE').toUpperCase().replace(/[^A-Z0-9]+/g, '-');
  const sku = `TCG-KANNEM-LOT-${eraSlug}-${index + 1}`;
  const title = buildBulkLotTitle(lot);

  const uniqueSets = [...new Set(lot.cards.map(c => c.set).filter(s => s && s !== 'Unknown Vintage Set'))];
  const customImages = lot.cards.flatMap(c => Array.isArray(c.epsHostedUrls) ? c.epsHostedUrls : []).filter(Boolean);
  const refImages = lot.cards.map(c => c.referenceImageUrl).filter(Boolean);
  const imageUrls = [...new Set([...customImages, ...refImages])].slice(0, 12);

  const manifestLines = lot.cards.slice(0, 35).map(c =>
    `• ${c.quantity}x ${c.name}${c.cardNumber ? ` (${c.cardNumber})` : ''} — ${c.set} [${c.condition}]`
  );
  if (lot.cards.length > 35) {
    manifestLines.push(`• ...plus ${lot.cards.length - 35} additional vintage cards!`);
  }

  const itemSpecifics = {
    Game: 'Pokémon TCG',
    'Card Type': 'Pokémon',
    Set: uniqueSets.slice(0, 2).join(', ') || 'Mixed Vintage Sets',
    'Number of Cards': String(pricing.totalPhysical),
    Finish: 'Regular',
    Features: 'Unlimited',
    Language: 'English',
    Vintage: 'Yes',
    Manufacturer: /wotc/i.test(lot.era || '') ? 'Wizards of the Coast' : 'Nintendo'
  };

  const description = [
    `Curated Vintage Pokémon TCG Unlimited Non-Holo Bulk Lot — ${pricing.totalPhysical} Total Authentic Cards (${lot.era})!`,
    '',
    `No mystery filler — here is the exact itemized card list included in this lot:`,
    ...manifestLines,
    '',
    `• Sets Included: ${uniqueSets.join(', ') || 'Authentic Vintage Pokémon Sets'}`,
    `• Condition & Wear: Vintage bulk — items should be assumed to contain signs of play & wear.`,
    `• Protection & Shipping: Ships securely sleeved & team-bagged via tracked USPS Ground Advantage.`,
    '',
    'Item received may be a different card than the one shown depending on stock availability.'
  ].join('\n');

  return {
    id: `lst-lot-${eraSlug.toLowerCase()}-${index + 1}`,
    sku,
    listingType: 'BULK_LOT',
    categoryId: '183455', // CCG Mixed Card Lots
    title,
    description,
    price: pricing.listPrice,
    retailSumValue: pricing.retailSum,
    quantity: 1,
    totalPhysicalCards: pricing.totalPhysical,
    conditionId: '3000', // Used (official 183455 condition ID)
    conditionDescriptorId: null,
    conditionDescriptorValueId: null,
    conditionCode: 'LP-MP Mix',
    shippingService: 'USPSParcel', // Official USPS Ground Advantage code
    shippingCost: pricing.shippingCost,
    additionalShippingCost: 1.00,
    itemSpecifics,
    imageUrls,
    photoAuthenticityMode: customImages.length > 0 ? 'CUSTOM_UPLOADED' : (imageUrls.length > 0 ? 'REFERENCE_SCAN' : 'MISSING'),
    variations: [],
    cardIds: lot.cards.map(c => c.id),
    feeBreakdown: pricing.feeBreakdown,
    status: 'DRAFT',
    ebayItemId: null,
    ebayViewUrl: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Generate full set of staged listings from current unlisted bulk inventory
 */
function generateHybridStagedListings(cards, settings = {}) {
  const classified = classifyCardsPreview(cards, settings);
  const listings = [];

  for (const singleCard of classified.singles) {
    listings.push(buildSingleListingPayload(singleCard, settings));
  }

  for (const varGroup of classified.variationSets) {
    listings.push(buildVariationSetListingPayload(varGroup, settings));
  }

  classified.bulkLots.forEach((lot, idx) => {
    listings.push(buildBulkLotListingPayload(lot, idx, settings));
  });

  return {
    listings,
    summary: classified.counts
  };
}

module.exports = {
  sanitizeCassiniTitle,
  buildSingleTitle,
  buildVariationSetTitle,
  buildBulkLotTitle,
  buildSingleListingPayload,
  buildVariationSetListingPayload,
  buildBulkLotListingPayload,
  generateHybridStagedListings
};
