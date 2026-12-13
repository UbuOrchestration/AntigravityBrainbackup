/**
 * Portfolio & Card Grading Analytics Engine
 * Computes spreads, grader-to-grader price differences, population shares,
 * $0 cost-basis valuation, and overall portfolio price movement timelines.
 */

const GRADERS = ['PSA', 'BGS', 'CGC'];
const GRADE_ORDER = ['4', '5', '6', '7', '8', '9', '9.5', '10'];

function round2(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return null;
  return Math.round(n * 100) / 100;
}

function pctDiff(a, b) {
  if (typeof a !== 'number' || typeof b !== 'number' || b === 0) return null;
  return round2(((a - b) / b) * 100);
}

function getCardReferenceValue(card) {
  const sold = card?.ebay120d?.soldAvgPrice;
  const pc = card?.platforms?.priceChartingRaw;
  const tcg = card?.platforms?.tcgplayerMarket;
  const active = card?.ebay120d?.activeAvgPrice;
  if (typeof sold === 'number' && sold > 0) return sold;
  if (typeof pc === 'number' && pc > 0) return pc;
  if (typeof tcg === 'number' && tcg > 0) return tcg;
  if (typeof active === 'number' && active > 0) return active;
  return 0;
}

function computeGraderComparisons(gradeObj, rawPrice, feeMap, totalPopByGrader) {
  const entries = {};
  let totalGradePop = 0;

  for (const g of GRADERS) {
    const info = gradeObj?.[g] || {};
    const pop = typeof info.pop === 'number' ? info.pop : null;
    if (pop !== null) totalGradePop += pop;
    entries[g] = {
      grader: g,
      price: typeof info.price === 'number' ? round2(info.price) : null,
      pop,
      note: info.note || null,
      source: info.source || null
    };
  }

  for (const g of GRADERS) {
    const e = entries[g];
    const graderTotalPop = totalPopByGrader?.[g];
    e.gradePopSharePct = (e.pop !== null && totalGradePop > 0)
      ? round2((e.pop / totalGradePop) * 100)
      : null;
    e.graderTotalSharePct = (e.pop !== null && typeof graderTotalPop === 'number' && graderTotalPop > 0)
      ? round2((e.pop / graderTotalPop) * 100)
      : null;

    const fee = typeof feeMap?.[g] === 'number' ? feeMap[g] : 20;
    e.gradingFee = fee;
    if (e.price !== null && typeof rawPrice === 'number') {
      e.netVsRaw = round2(e.price - rawPrice - fee);
      e.netProfitAtZeroBasis = round2(e.price - fee);
    } else {
      e.netVsRaw = null;
      e.netProfitAtZeroBasis = e.price !== null ? round2(e.price - fee) : null;
    }
  }

  const validPrices = GRADERS
    .map(g => ({ grader: g, price: entries[g].price }))
    .filter(x => x.price !== null);

  let spreadDollars = null;
  let spreadPct = null;
  let highestGrader = null;
  let lowestGrader = null;

  if (validPrices.length >= 2) {
    validPrices.sort((a, b) => b.price - a.price);
    highestGrader = validPrices[0];
    lowestGrader = validPrices[validPrices.length - 1];
    spreadDollars = round2(highestGrader.price - lowestGrader.price);
    spreadPct = pctDiff(highestGrader.price, lowestGrader.price);
  } else if (validPrices.length === 1) {
    highestGrader = validPrices[0];
    lowestGrader = validPrices[0];
    spreadDollars = 0;
    spreadPct = 0;
  }

  const pairs = [
    ['PSA', 'BGS'],
    ['PSA', 'CGC'],
    ['BGS', 'CGC']
  ].map(([left, right]) => {
    const lp = entries[left].price;
    const rp = entries[right].price;
    const diff = (lp !== null && rp !== null) ? round2(lp - rp) : null;
    const diffPct = (lp !== null && rp !== null) ? pctDiff(lp, rp) : null;
    return {
      pair: `${left} vs ${right}`,
      left,
      right,
      leftPrice: lp,
      rightPrice: rp,
      diffDollars: diff,
      diffPct
    };
  });

  return {
    graders: entries,
    totalGradePop,
    highestGrader,
    lowestGrader,
    spreadDollars,
    spreadPct,
    pairwiseDiffs: pairs
  };
}

function computeCardAnalytics(card) {
  const qty = Math.max(1, Number(card.quantity) || 1);
  const soldAvg = typeof card?.ebay120d?.soldAvgPrice === 'number' ? round2(card.ebay120d.soldAvgPrice) : null;
  const activeAvg = typeof card?.ebay120d?.activeAvgPrice === 'number' ? round2(card.ebay120d.activeAvgPrice) : null;
  const refValue = round2(getCardReferenceValue(card));
  const totalValue = round2(refValue * qty);

  const askVsSoldDollars = (activeAvg !== null && soldAvg !== null) ? round2(activeAvg - soldAvg) : null;
  const askVsSoldPct = (activeAvg !== null && soldAvg !== null) ? pctDiff(activeAvg, soldAvg) : null;

  // Price movement over stored snapshots
  const history = Array.isArray(card.priceHistory)
    ? [...card.priceHistory].sort((a, b) => String(a.date).localeCompare(String(b.date)))
    : [];

  let baselineSold = null;
  let latestSold = soldAvg;
  let changeDollars = 0;
  let changePct = 0;

  if (history.length >= 2) {
    const first = history[0];
    const last = history[history.length - 1];
    baselineSold = first.ebaySold120d ?? first.priceChartingRaw ?? first.tcgplayerMarket ?? first.ebayActive120d ?? 0;
    const current = last.ebaySold120d ?? last.priceChartingRaw ?? last.tcgplayerMarket ?? last.ebayActive120d ?? baselineSold;
    latestSold = round2(current);
    changeDollars = round2(current - baselineSold);
    changePct = baselineSold > 0 ? pctDiff(current, baselineSold) : 0;
  } else if (history.length === 1) {
    baselineSold = history[0].ebaySold120d ?? history[0].priceChartingRaw ?? history[0].tcgplayerMarket ?? history[0].ebayActive120d ?? 0;
  }

  // Grading matrix computations
  const gradesMap = card?.grading?.grades || {};
  const feeMap = card?.grading?.gradingFeeEstimate || { PSA: 25, BGS: 22, CGC: 15 };
  const totalPopByGrader = card?.grading?.totalPopByGrader || {};
  const rawPrice = card?.grading?.raw?.avgPrice ?? soldAvg ?? refValue;

  const gradeAnalytics = {};
  for (const grade of GRADE_ORDER) {
    gradeAnalytics[grade] = computeGraderComparisons(
      gradesMap[grade] || {},
      rawPrice,
      feeMap,
      totalPopByGrader
    );
  }

  // Cross-platform differences
  const platforms = card.platforms || {};
  const platformPrices = [
    { key: 'ebaySold120d', label: 'eBay Sold (120d)', price: soldAvg },
    { key: 'ebayActive120d', label: 'eBay Active (120d)', price: activeAvg },
    { key: 'tcgplayerMarket', label: 'TCGplayer Market', price: typeof platforms.tcgplayerMarket === 'number' ? round2(platforms.tcgplayerMarket) : null },
    { key: 'priceChartingRaw', label: 'PriceCharting Raw', price: typeof platforms.priceChartingRaw === 'number' ? round2(platforms.priceChartingRaw) : null }
  ];

  return {
    ...card,
    costBasis: 0,
    computed: {
      qty,
      refValue,
      totalValue,
      netGainFromZeroBasis: totalValue,
      askVsSoldDollars,
      askVsSoldPct,
      baselineSold: baselineSold !== null ? round2(baselineSold) : null,
      latestSold,
      changeDollars,
      changePct,
      platformPrices,
      gradeAnalytics
    }
  };
}

function computePortfolioSummary(cards) {
  const enriched = cards.map(computeCardAnalytics);

  let totalUniqueCards = enriched.length;
  let totalQuantity = 0;
  let totalSoldValue = 0;
  let totalActiveValue = 0;
  let totalTcgValue = 0;
  let totalPriceChartingValue = 0;
  let totalPortfolioValue = 0;
  let totalBaselineValue = 0;

  // Aggregate unique dates across all card histories for overall price movement graph
  const allDatesSet = new Set();
  for (const c of enriched) {
    const qty = c.computed.qty;
    totalQuantity += qty;
    totalPortfolioValue += c.computed.totalValue;
    totalSoldValue += (c.ebay120d?.soldAvgPrice || 0) * qty;
    totalActiveValue += (c.ebay120d?.activeAvgPrice || 0) * qty;
    totalTcgValue += (c.platforms?.tcgplayerMarket || 0) * qty;
    totalPriceChartingValue += (c.platforms?.priceChartingRaw || 0) * qty;
    totalBaselineValue += ((c.computed.baselineSold ?? c.computed.refValue) || 0) * qty;

    if (Array.isArray(c.priceHistory)) {
      for (const pt of c.priceHistory) {
        if (pt && pt.date) allDatesSet.add(pt.date);
      }
    }
  }

  const sortedDates = Array.from(allDatesSet).sort();

  // Carry-forward aggregation per date so portfolio totals stay continuous across dates
  const portfolioHistory = sortedDates.map(date => {
    let ebaySold120d = 0;
    let ebayActive120d = 0;
    let tcgplayerMarket = 0;
    let priceChartingRaw = 0;
    let cardCountOnDate = 0;

    for (const c of enriched) {
      const qty = c.computed.qty;
      const hist = Array.isArray(c.priceHistory)
        ? [...c.priceHistory].sort((a, b) => String(a.date).localeCompare(String(b.date)))
        : [];
      // Find latest point <= date
      let chosen = null;
      for (const pt of hist) {
        if (pt.date <= date) chosen = pt;
      }
      if (chosen) {
        cardCountOnDate += qty;
        ebaySold120d += (chosen.ebaySold120d || 0) * qty;
        ebayActive120d += (chosen.ebayActive120d || 0) * qty;
        tcgplayerMarket += (chosen.tcgplayerMarket || 0) * qty;
        priceChartingRaw += (chosen.priceChartingRaw || 0) * qty;
      }
    }

    return {
      date,
      cardCount: cardCountOnDate,
      ebaySold120d: round2(ebaySold120d),
      ebayActive120d: round2(ebayActive120d),
      tcgplayerMarket: round2(tcgplayerMarket),
      priceChartingRaw: round2(priceChartingRaw)
    };
  });

  const overallAskVsSoldDollars = (totalActiveValue > 0 && totalSoldValue > 0)
    ? round2(totalActiveValue - totalSoldValue)
    : null;
  const overallAskVsSoldPct = (totalActiveValue > 0 && totalSoldValue > 0)
    ? pctDiff(totalActiveValue, totalSoldValue)
    : null;

  const netMovementDollars = round2(totalPortfolioValue - totalBaselineValue);
  const netMovementPct = totalBaselineValue > 0
    ? pctDiff(totalPortfolioValue, totalBaselineValue)
    : 0;

  return {
    summary: {
      totalUniqueCards,
      totalQuantity,
      costBasis: 0,
      totalPortfolioValue: round2(totalPortfolioValue),
      totalSoldValue: round2(totalSoldValue),
      totalActiveValue: round2(totalActiveValue),
      totalTcgValue: round2(totalTcgValue),
      totalPriceChartingValue: round2(totalPriceChartingValue),
      overallAskVsSoldDollars,
      overallAskVsSoldPct,
      netMovementDollars,
      netMovementPct,
      lastUpdated: new Date().toISOString()
    },
    portfolioHistory,
    cards: enriched
  };
}

module.exports = {
  GRADERS,
  GRADE_ORDER,
  computeCardAnalytics,
  computePortfolioSummary,
  round2
};
