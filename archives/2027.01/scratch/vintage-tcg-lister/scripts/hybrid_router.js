/**
 * Hybrid Vintage TCG Listing Router
 * Routes ingested bulk cards into 3 high-converting tracks:
 *   1. SINGLE        -> High-value non-holos (>= singleThreshold, default $4.00)
 *   2. VARIATION_SET -> Set-based "You Pick / Complete Your Set" dropdowns (>= minSetCardsForVariation, default 3)
 *   3. BULK_LOT      -> Curated Era / Mixed Vintage Non-Holo Bulk Lots (category 183455)
 */

const { roundCollectorPrice, computeEbayFeeBreakdown } = require('./ebay_comps');

function classifyCardsPreview(cards, settings = {}) {
  const singleThreshold = Number(settings.singleThreshold) || 4.00;
  const minSetCards = Number(settings.minSetCardsForVariation) || 3;

  const eligible = cards.filter(c => !c.ebayItemId && c.status !== 'LISTED');
  const singles = [];
  const remainderBySet = {};

  for (const card of eligible) {
    const price = Number(card.recommendedPrice) || 1.50;
    if (card.trackOverride === 'SINGLE' || (!card.trackOverride && price >= singleThreshold)) {
      singles.push(card);
    } else if (card.trackOverride === 'BULK_LOT') {
      const lotKey = `__FORCE_LOT__${card.era || 'Vintage'}`;
      if (!remainderBySet[lotKey]) remainderBySet[lotKey] = [];
      remainderBySet[lotKey].push(card);
    } else {
      const setKey = `${card.set || 'Unknown Vintage Set'}||${card.edition || 'Unlimited'}`;
      if (!remainderBySet[setKey]) remainderBySet[setKey] = [];
      remainderBySet[setKey].push(card);
    }
  }

  const variationSets = [];
  const bulkLotPool = [];

  for (const [key, group] of Object.entries(remainderBySet)) {
    if (key.startsWith('__FORCE_LOT__')) {
      bulkLotPool.push(...group);
      continue;
    }
    const hasForcedVar = group.some(c => c.trackOverride === 'VARIATION_SET');
    if (hasForcedVar || group.length >= minSetCards) {
      const [setName, edition] = key.split('||');
      variationSets.push({
        set: setName,
        edition,
        year: group[0]?.year || null,
        era: group[0]?.era || 'Vintage',
        manufacturer: group[0]?.manufacturer || 'Nintendo',
        cards: group.sort((a, b) => {
          const na = parseInt(String(a.cardNumber || '999').split('/')[0], 10) || 999;
          const nb = parseInt(String(b.cardNumber || '999').split('/')[0], 10) || 999;
          return na - nb;
        })
      });
    } else {
      bulkLotPool.push(...group);
    }
  }

  // Group remaining loose bulk cards by Era into curated transparent lots (up to 40 total cards per lot)
  const lotsByEra = {};
  for (const c of bulkLotPool) {
    const eraKey = c.era || 'Vintage';
    if (!lotsByEra[eraKey]) lotsByEra[eraKey] = [];
    lotsByEra[eraKey].push(c);
  }

  const bulkLots = [];
  for (const [era, eraCards] of Object.entries(lotsByEra)) {
    // Chunk into lots of <= 50 physical cards so shipping weight stays clean (~4-6 oz Ground Advantage)
    let currentChunk = [];
    let currentPhysCount = 0;
    for (const card of eraCards) {
      const qty = Math.max(1, Number(card.quantity) || 1);
      if (currentChunk.length > 0 && currentPhysCount + qty > 50) {
        bulkLots.push({ era, cards: currentChunk, totalPhysicalCards: currentPhysCount });
        currentChunk = [];
        currentPhysCount = 0;
      }
      currentChunk.push(card);
      currentPhysCount += qty;
    }
    if (currentChunk.length > 0) {
      bulkLots.push({ era, cards: currentChunk, totalPhysicalCards: currentPhysCount });
    }
  }

  return {
    singles,
    variationSets,
    bulkLots,
    counts: {
      eligibleDistinct: eligible.length,
      singlesCount: singles.length,
      variationSetListings: variationSets.length,
      variationCardsIncluded: variationSets.reduce((s, g) => s + g.cards.length, 0),
      bulkLotListings: bulkLots.length,
      bulkLotPhysicalCards: bulkLots.reduce((s, l) => s + l.totalPhysicalCards, 0)
    }
  };
}

/**
 * Compute bundle price for a Curated Vintage Bulk Lot (~84% of summed individual prices, min $0.35/card floor)
 */
function priceBulkLot(cards, settings = {}) {
  let retailSum = 0;
  let totalPhysical = 0;
  for (const c of cards) {
    const qty = Math.max(1, Number(c.quantity) || 1);
    const unit = Number(c.recommendedPrice) || 1.25;
    retailSum += unit * qty;
    totalPhysical += qty;
  }
  const discounted = Math.max(totalPhysical * 0.45, retailSum * 0.84, 5.95);
  const listPrice = roundCollectorPrice(discounted, 5.95);
  const groundShip = Number(settings.groundShippingCost) || 4.99;
  const fees = computeEbayFeeBreakdown(listPrice, groundShip, groundShip, 0);
  return {
    totalPhysical,
    retailSum: Math.round(retailSum * 100) / 100,
    listPrice,
    shippingCost: groundShip,
    feeBreakdown: fees
  };
}

module.exports = {
  classifyCardsPreview,
  priceBulkLot
};
