/**
 * PokéSniper — Modern Sealed Snipedex Server (Port 8767)
 * Runs natively on the local host at http://localhost:8767/ using local eBay Browse API credentials.
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const { SEALED_FORMATS, SET_TIER_META, MODERN_SETS, getSetByCode, getFormatById, buildHuntLinks } = require('./scripts/catalog');
const { getEbayCredentials, runLiveSealedScan } = require('./scripts/ebay_scanner');
const { readCompletedSalesCache, refreshCompletedSalesCache, buildEbaySoldUrl } = require('./scripts/sold_comps');
const { runBulkAndOrlandoScan, buildOrlando32825FacebookLinks } = require('./scripts/bulk_orlando_scanner');
const { processOrlandoFacebookSkim } = require('./scripts/ingest_facebook_orlando');
const { attachSellerProfiles } = require('./scripts/seller_profiler');
const { runBackup } = require('./scripts/archiver');

const app = express();
const PORT = Number(process.env.PORT) || 8767;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const RADAR_CACHE_FILE = path.join(DATA_DIR, 'radar_cache.json');
const BULK_ORLANDO_CACHE_FILE = path.join(DATA_DIR, 'bulk_orlando_cache.json');
const FB_ORLANDO_FILE = path.join(DATA_DIR, 'facebook_orlando_listings.json');
const RAW_FB_ORLANDO_FILE = path.join(DATA_DIR, 'facebook_orlando_raw.json');
const OVERRIDES_FILE = path.join(DATA_DIR, 'user_overrides.json');

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function getOverrides() {
  const raw = readJson(OVERRIDES_FILE, {});
  return {
    dismissedIds: Array.isArray(raw.dismissedIds) ? raw.dismissedIds : [],
    starredIds: Array.isArray(raw.starredIds) ? raw.starredIds : [],
    manualJunkItems: Array.isArray(raw.manualJunkItems) ? raw.manualJunkItems : []
  };
}

function getActiveCache() {
  const cache = readJson(RADAR_CACHE_FILE, {
    scannedAt: null,
    rawEvaluatedCount: 0,
    radar: [],
    marketWatch: [],
    blockedJunk: []
  });
  const overrides = getOverrides();
  const dismissedSet = new Set(overrides.dismissedIds);
  const starredSet = new Set(overrides.starredIds);

  const rawRadar = (cache.radar || [])
    .filter(item => !dismissedSet.has(String(item.id)))
    .map(item => ({ ...item, starred: starredSet.has(String(item.id)) }));

  const rawWatch = (cache.marketWatch || [])
    .filter(item => !dismissedSet.has(String(item.id)))
    .map(item => ({ ...item, starred: starredSet.has(String(item.id)) }));

  const combinedPool = [...rawRadar, ...rawWatch];
  const activeRadar = attachSellerProfiles(rawRadar, combinedPool);
  const activeWatch = attachSellerProfiles(rawWatch, combinedPool);

  const blockedMap = new Map();
  for (const b of (overrides.manualJunkItems || [])) blockedMap.set(String(b.id), b);
  for (const b of (cache.blockedJunk || [])) {
    if (!blockedMap.has(String(b.id))) blockedMap.set(String(b.id), b);
  }

  return {
    scannedAt: cache.scannedAt,
    rawEvaluatedCount: cache.rawEvaluatedCount || 0,
    radar: activeRadar,
    marketWatch: activeWatch,
    blockedJunk: Array.from(blockedMap.values())
  };
}

function computeMarketplaceCounts(items) {
  const counts = { 'eBay US': 0, 'Poshmark': 0, 'Mercari': 0, 'Depop': 0 };
  for (const it of (items || [])) {
    const m = it.marketplace || 'eBay US';
    counts[m] = (counts[m] || 0) + 1;
  }
  return counts;
}

/**
 * Builds the complete Desirability Tier List response with live (#) Snipe Radar availability counts
 * (Open/No-Pack Junk & Counterfeit Traps are strictly excluded from all (#) counts!)
 */
function buildTiersPayload(state) {
  const radar = state.radar || [];
  const blocked = state.blockedJunk || [];
  const marketplaceCounts = computeMarketplaceCounts(radar);

  // 1. Sealed Box / Pack Format Priority Table
  const formatsWithCounts = SEALED_FORMATS.map(fmt => {
    const matching = radar.filter(r => r.formatId === fmt.id);
    const bestDeal = matching.length > 0
      ? [...matching].sort((a, b) => a.landedPrice - b.landedPrice)[0]
      : null;
    return {
      ...fmt,
      radarCount: matching.length,
      bestLandedPrice: bestDeal ? bestDeal.landedPrice : null,
      bestMarketplace: bestDeal ? bestDeal.marketplace : null,
      bestIsRegularPerson: bestDeal ? Boolean(bestDeal.isRegularPerson) : false,
      bestSellerBadge: bestDeal ? bestDeal.sellerBadge : null,
      bestProductUrl: bestDeal ? bestDeal.productUrl : null,
      bestTitle: bestDeal ? bestDeal.title : null,
      huntLinks: buildHuntLinks(null, fmt)
    };
  });

  // 2. Modern Set Desirability Tier List (All 23 Sets across S / A / B / C)
  const setsWithCounts = MODERN_SETS.map(setObj => {
    const matching = radar.filter(r => r.setCode === setObj.code);
    const blockedForSet = blocked.filter(b => b.setCode === setObj.code);
    const bestDeal = matching.length > 0
      ? [...matching].sort((a, b) => a.vsMarketPct - b.vsMarketPct)[0]
      : null;

    // Summarize notable blocked trap for UI badge (e.g. "fake $44.99 trap blocked" or "empty ETB blocked")
    let blockedNote = null;
    if (blockedForSet.length > 0) {
      const fakeTrap = blockedForSet.find(b => b.blockCode === 'COUNTERFEIT_TRAP');
      const emptyTrap = blockedForSet.find(b => b.blockCode === 'EMPTY_BOX' || b.blockCode === 'OPEN_NO_PACKS');
      if (fakeTrap) {
        blockedNote = `fake $${Number(fakeTrap.landedPrice || 0).toFixed(2)} trap blocked`;
      } else if (emptyTrap) {
        blockedNote = `open/empty box blocked`;
      } else {
        blockedNote = `${blockedForSet.length} junk blocked`;
      }
    }

    return {
      code: setObj.code,
      name: setObj.name,
      searchAlias: setObj.searchAlias,
      era: setObj.era,
      releaseYear: setObj.releaseYear,
      tier: setObj.tier,
      isSpecialSet: setObj.isSpecialSet,
      headliner: setObj.headliner,
      marketEst: setObj.marketEst,
      radarCount: matching.length,
      blockedCount: blockedForSet.length,
      blockedNote,
      bestDeal: bestDeal ? {
        id: bestDeal.id,
        title: bestDeal.title,
        marketplace: bestDeal.marketplace,
        isRegularPerson: Boolean(bestDeal.isRegularPerson),
        sellerBadge: bestDeal.sellerBadge,
        sellerUsername: bestDeal.sellerUsername,
        formatShort: bestDeal.formatShort,
        landedPrice: bestDeal.landedPrice,
        price: bestDeal.price,
        shippingEstimated: bestDeal.shippingEstimated,
        pricePerPack: bestDeal.pricePerPack,
        vsMarketPct: bestDeal.vsMarketPct,
        vsMsrpPct: bestDeal.vsMsrpPct,
        acceptsBestOffer: bestDeal.acceptsBestOffer,
        productUrl: bestDeal.productUrl
      } : null,
      huntLinks: buildHuntLinks(setObj, null),
      formatHuntLinks: SEALED_FORMATS
        .filter(f => !(f.mainlineOnly && setObj.isSpecialSet))
        .map(f => ({
          formatId: f.id,
          formatShort: f.shortName,
          msrp: f.msrp,
          marketEst: setObj.marketEst?.[f.id] || f.msrp,
          links: buildHuntLinks(setObj, f)
        }))
    };
  });

  const tierGroups = ['S', 'A', 'B', 'C'].map(tierKey => {
    const setsInTier = setsWithCounts.filter(s => s.tier === tierKey);
    const totalInTier = setsInTier.reduce((sum, s) => sum + s.radarCount, 0);
    return {
      ...SET_TIER_META[tierKey],
      radarCount: totalInTier,
      setsCount: setsInTier.length,
      sets: setsInTier
    };
  });

  return {
    scannedAt: state.scannedAt,
    totalRadarCount: radar.length,
    totalBlockedCount: blocked.length,
    marketplaceCounts,
    formats: formatsWithCounts,
    setTiers: tierGroups,
    allSets: setsWithCounts
  };
}

// ==================== API ENDPOINTS ====================

app.get('/api/health', (req, res) => {
  const creds = getEbayCredentials();
  const state = getActiveCache();
  res.json({
    status: 'ok',
    service: 'PokéSniper — Modern Sealed Snipedex',
    port: PORT,
    url: `http://localhost:${PORT}/`,
    ebayConfigured: creds.configured,
    scannedAt: state.scannedAt,
    rawEvaluatedCount: state.rawEvaluatedCount,
    radarCount: state.radar.length,
    marketplaceCounts: computeMarketplaceCounts(state.radar),
    marketWatchCount: state.marketWatch.length,
    blockedJunkCount: state.blockedJunk.length,
    setsCatalogCount: MODERN_SETS.length,
    formatsCatalogCount: SEALED_FORMATS.length
  });
});

app.get('/api/tiers', (req, res) => {
  const state = getActiveCache();
  res.json(buildTiersPayload(state));
});

// Dedicated Local Orlando FL (32825) Facebook Marketplace Hourly Skim Feed
app.get('/api/facebook-orlando', (req, res) => {
  const dismissed = new Set(getOverrides().dismissedIds);
  const raw = readJson(FB_ORLANDO_FILE, {
    lastSkimmedAt: null,
    scheduleLabel: 'Hourly Skim · 6:00 AM – 2:00 AM ET (Orlando, FL 32825 · ~25 mi)',
    statusMessage: 'Pending hourly Orlando FL Facebook Marketplace skim.',
    listings: []
  });
  const listings = attachSellerProfiles(
    (raw.listings || []).filter(i => !dismissed.has(String(i.id))),
    raw.listings || []
  );

  res.json({
    lastSkimmedAt: raw.lastSkimmedAt,
    scheduleLabel: raw.scheduleLabel || 'Hourly Skim · 6:00 AM – 2:00 AM ET (Orlando, FL 32825 · ~25 mi)',
    statusMessage: raw.statusMessage || '',
    facebookOrlandoHub: buildOrlando32825FacebookLinks(),
    counts: {
      total: listings.length,
      newThisHour: listings.filter(x => x.isNewThisHour).length,
      regularPerson: listings.filter(x => x.isRegularPerson).length,
      childhood: listings.filter(x => x.isChildhood).length,
      vintage: listings.filter(x => x.isVintage).length,
      sealedBelowSold: listings.filter(x => x.vsSoldPct !== null && x.vsSoldPct <= 0).length
    },
    listings
  });
});

// Endpoint for hourly skim jobs to push fresh raw Orlando Facebook Marketplace items directly
app.post('/api/facebook-orlando/ingest', (req, res) => {
  try {
    writeJson(RAW_FB_ORLANDO_FILE, {
      skimmedAt: new Date().toISOString(),
      statusMessage: req.body?.statusMessage || null,
      listings: Array.isArray(req.body?.listings) ? req.body.listings : []
    });
    const out = processOrlandoFacebookSkim();
    res.json({ ok: true, counts: out.counts, lastSkimmedAt: out.lastSkimmedAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk Cards (VINTAGE & CHILDHOOD Flags) + Orlando 32825 Local Pickup & Facebook Hub
app.get('/api/bulk-orlando', async (req, res) => {
  try {
    let data = readJson(BULK_ORLANDO_CACHE_FILE, null);
    if (!data || !Array.isArray(data.bulkItems)) {
      data = await runBulkAndOrlandoScan();
      writeJson(BULK_ORLANDO_CACHE_FILE, data);
    }
    const dismissed = new Set(getOverrides().dismissedIds);
    const rawBulk = (data.bulkItems || []).filter(i => !dismissed.has(String(i.id)));
    const rawOrlando = (data.orlandoItems || []).filter(i => !dismissed.has(String(i.id)));
    const bulkPool = [...rawBulk, ...rawOrlando];

    const bulkItems = attachSellerProfiles(rawBulk, bulkPool).map(it => ({
      ...it,
      priorityScore: Math.min(99, it.priorityScore + (it.isRegularPerson ? 10 : -8))
    })).sort((a, b) => (b.isChildhood ? 1 : 0) - (a.isChildhood ? 1 : 0) || (b.isRegularPerson ? 1 : 0) - (a.isRegularPerson ? 1 : 0) || b.priorityScore - a.priorityScore);

    const orlandoItems = attachSellerProfiles(rawOrlando, bulkPool).sort((a, b) => (b.isRegularPerson ? 1 : 0) - (a.isRegularPerson ? 1 : 0) || b.priorityScore - a.priorityScore);

    res.json({
      scannedAt: data.scannedAt,
      facebookNote: data.facebookNote,
      facebookOrlandoHub: data.facebookOrlandoHub || buildOrlando32825FacebookLinks(),
      counts: {
        totalBulkAndCollections: bulkItems.length,
        childhoodCount: bulkItems.filter(i => i.isChildhood).length,
        vintageCount: bulkItems.filter(i => i.isVintage).length,
        binderCount: bulkItems.filter(i => i.isBinder).length,
        regularPersonBulkCount: bulkItems.filter(i => i.isRegularPerson).length,
        orlandoLocalCount: orlandoItems.length,
        regularPersonOrlandoCount: orlandoItems.filter(i => i.isRegularPerson).length
      },
      bulkItems,
      orlandoItems
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Dedicated MSRP x eBay SOLD Margin Board (/api/margins)
 * Filters to clean factory-sealed items with close or favorable margins to Completed eBay SOLD pricing,
 * and moves items CLOSEST TO OFFICIAL MSRP (and under MSRP) to the very top by default.
 */
app.get('/api/margins', (req, res) => {
  const state = getActiveCache();
  const maxSoldPct = req.query.maxSoldPct !== undefined ? Number(req.query.maxSoldPct) : 6.0;
  const marketplace = req.query.marketplace || 'ALL';
  const regularOnly = req.query.regularOnly === 'true';
  const sortMode = req.query.sort || 'msrp-closest';

  const byId = new Map();
  for (const it of [...(state.radar || []), ...(state.marketWatch || [])]) {
    if (!byId.has(String(it.id))) byId.set(String(it.id), it);
  }

  let candidates = [];
  for (const it of byId.values()) {
    const soldPrice = Number(it.completedSoldPrice || it.marketEst || 0);
    if (soldPrice <= 0) continue;
    const vsSoldPct = Math.round(((it.landedPrice - soldPrice) / soldPrice) * 1000) / 10;
    if (vsSoldPct > maxSoldPct) continue;
    if (regularOnly && !it.isRegularPerson) continue;
    if (marketplace !== 'ALL' && (it.marketplace || 'eBay US').toLowerCase() !== marketplace.toLowerCase()) continue;

    const msrpDiffDollar = Math.round((it.landedPrice - it.msrp) * 100) / 100;
    const soldDiffDollar = Math.round((it.landedPrice - soldPrice) * 100) / 100;
    const absSoldPct = Math.round(Math.abs(vsSoldPct) * 10) / 10;

    candidates.push({
      ...it,
      soldPrice,
      vsSoldPct,
      absSoldPct,
      msrpDiffDollar,
      soldDiffDollar
    });
  }

  // Sort first by landedPrice asc within each (Set + Format + Marketplace) so we keep top 2 cleanest listings per bucket
  candidates.sort((a, b) => a.landedPrice - b.landedPrice);
  const bucketCounts = {};
  const deduped = [];
  for (const c of candidates) {
    const bKey = `${c.setCode}::${c.formatId}::${c.marketplace}`;
    bucketCounts[bKey] = (bucketCounts[bKey] || 0) + 1;
    if (bucketCounts[bKey] <= 2) deduped.push(c);
  }

  // Primary ordering: Move items CLOSEST TO MSRP (sub-MSRP negative % first, then smallest +%) to the top!
  if (sortMode === 'sold-tightest') {
    deduped.sort((a, b) => a.absSoldPct - b.absSoldPct || a.vsMsrpPct - b.vsMsrpPct);
  } else if (sortMode === 'sold-deepest') {
    deduped.sort((a, b) => a.vsSoldPct - b.vsSoldPct || a.vsMsrpPct - b.vsMsrpPct);
  } else if (sortMode === 'pack-asc') {
    deduped.sort((a, b) => a.pricePerPack - b.pricePerPack || a.vsMsrpPct - b.vsMsrpPct);
  } else {
    // Default: 'msrp-closest' -> Sub-MSRP and closest-to-MSRP moved straight to the top, tie-broken by best margin vs SOLD
    deduped.sort((a, b) => a.vsMsrpPct - b.vsMsrpPct || a.vsSoldPct - b.vsSoldPct);
  }

  const nearMsrpCount = deduped.filter(x => x.vsMsrpPct <= 25).length;
  const subMsrpCount = deduped.filter(x => x.vsMsrpPct <= 0).length;
  const belowSoldCount = deduped.filter(x => x.vsSoldPct <= 0).length;
  const regularPersonCount = deduped.filter(x => x.isRegularPerson).length;

  res.json({
    scannedAt: state.scannedAt,
    maxSoldPct,
    sortMode,
    totalCount: deduped.length,
    subMsrpCount,
    nearMsrpCount,
    belowSoldCount,
    regularPersonCount,
    marketplaceCounts: computeMarketplaceCounts(deduped),
    items: deduped
  });
});

// Dedicated eBay Recent Sales & Completed Comps Ledger (all 23 sets x 6 formats)
app.get('/api/sold-comps', async (req, res) => {
  try {
    let soldCache = readCompletedSalesCache();
    if (!soldCache.totalBenchmarks) {
      soldCache = await refreshCompletedSalesCache({ force: false });
    }
    const state = getActiveCache();
    const allListings = [...(state.radar || []), ...(state.marketWatch || [])];

    // Enrich each benchmark with lowest live eBay BIN and lowest cross-market (Depop/Poshmark/Mercari) listing
    const rows = Object.values(soldCache.bySetFormat || {}).map(b => {
      const matching = allListings.filter(i => i.setCode === b.setCode && i.formatId === b.formatId);
      const ebayItems = matching.filter(i => i.marketplace === 'eBay US').sort((x, y) => x.landedPrice - y.landedPrice);
      const closetItems = matching.filter(i => i.marketplace !== 'eBay US').sort((x, y) => x.landedPrice - y.landedPrice);

      const lowestEbay = ebayItems[0] || null;
      const lowestCloset = closetItems[0] || null;
      const strictTarget = lowestEbay && lowestEbay.landedPrice < b.soldMarketPrice
        ? lowestEbay.landedPrice
        : b.soldMarketPrice;

      let closetCompetitive = null;
      if (lowestCloset) {
        const diffPct = Math.round(((lowestCloset.landedPrice - strictTarget) / strictTarget) * 1000) / 10;
        closetCompetitive = {
          marketplace: lowestCloset.marketplace,
          title: lowestCloset.title,
          price: lowestCloset.price,
          shipping: lowestCloset.shipping,
          landedPrice: lowestCloset.landedPrice,
          productUrl: lowestCloset.productUrl,
          diffVsSoldPct: diffPct,
          beatsSold: lowestCloset.landedPrice <= strictTarget,
          maxCompetitiveOffer: Math.round(Math.max(10, strictTarget * 0.90 - lowestCloset.shipping) * 100) / 100
        };
      }

      return {
        ...b,
        strictBenchmark: strictTarget,
        lowestEbay: lowestEbay ? {
          landedPrice: lowestEbay.landedPrice,
          price: lowestEbay.price,
          shipping: lowestEbay.shipping,
          acceptsBestOffer: lowestEbay.acceptsBestOffer,
          productUrl: lowestEbay.productUrl,
          title: lowestEbay.title
        } : null,
        lowestCloset: closetCompetitive
      };
    });

    const tierRank = { S: 0, A: 1, B: 2, C: 3 };
    rows.sort((a, b) => (tierRank[a.setTier] ?? 9) - (tierRank[b.setTier] ?? 9) || b.soldMarketPrice - a.soldMarketPrice);

    res.json({
      updatedAt: soldCache.updatedAt,
      totalBenchmarks: rows.length,
      rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/radar', (req, res) => {
  const state = getActiveCache();
  let items = [...state.radar];
  const includeWatch = req.query.includeWatch === 'true';
  if (includeWatch) {
    items = [...items, ...state.marketWatch];
  }

  const { tier, setCode, formatId, verdict, marketplace, bestOfferOnly, regularOnly, starredOnly, q } = req.query;
  if (tier && tier !== 'ALL') items = items.filter(i => i.setTier === tier.toUpperCase());
  if (setCode && setCode !== 'ALL') items = items.filter(i => i.setCode.toUpperCase() === setCode.toUpperCase());
  if (formatId && formatId !== 'ALL') items = items.filter(i => i.formatId === formatId);
  if (verdict && verdict !== 'ALL') items = items.filter(i => i.verdict === verdict);
  if (marketplace && marketplace !== 'ALL') items = items.filter(i => (i.marketplace || '').toLowerCase() === marketplace.toLowerCase());
  if (bestOfferOnly === 'true') items = items.filter(i => i.acceptsBestOffer);
  if (regularOnly === 'true') items = items.filter(i => i.isRegularPerson);
  if (starredOnly === 'true') items = items.filter(i => i.starred);
  if (q && String(q).trim()) {
    const needle = String(q).trim().toLowerCase();
    items = items.filter(i =>
      i.title.toLowerCase().includes(needle) ||
      i.setName.toLowerCase().includes(needle) ||
      i.setCode.toLowerCase().includes(needle) ||
      i.formatName.toLowerCase().includes(needle)
    );
  }

  const subMsrpCount = state.radar.filter(i => i.landedPrice <= i.msrp).length;
  const bestOfferCount = state.radar.filter(i => i.acceptsBestOffer).length;
  const regularPersonCount = state.radar.filter(i => i.isRegularPerson).length;
  const bestPackDeal = state.radar.length > 0
    ? [...state.radar].sort((a, b) => a.pricePerPack - b.pricePerPack)[0]
    : null;

  res.json({
    scannedAt: state.scannedAt,
    rawEvaluatedCount: state.rawEvaluatedCount,
    totalRadarCount: state.radar.length,
    marketplaceCounts: computeMarketplaceCounts(state.radar),
    filteredCount: items.length,
    kpis: {
      totalRadar: state.radar.length,
      regularPersonCount,
      subMsrpCount,
      bestOfferCount,
      blockedJunkCount: state.blockedJunk.length,
      lowestPricePerPack: bestPackDeal ? bestPackDeal.pricePerPack : null,
      lowestPackSet: bestPackDeal ? `${bestPackDeal.setName} (${bestPackDeal.formatShort})` : null,
      lowestPackUrl: bestPackDeal ? bestPackDeal.productUrl : null
    },
    items,
    marketWatch: state.marketWatch,
    blockedJunk: state.blockedJunk
  });
});

// Trigger Live eBay Browse API Scan (Full 23-Set Scan or Single-Set Fast Refresh)
let activeScanPromise = null;

app.post('/api/scan', async (req, res) => {
  try {
    const targetSetCode = req.body?.setCode ? String(req.body.setCode).trim().toUpperCase() : null;
    const overrides = getOverrides();

    if (!targetSetCode) {
      if (!activeScanPromise) {
        activeScanPromise = Promise.all([
          runLiveSealedScan({ userDismissedIds: overrides.dismissedIds }),
          runBulkAndOrlandoScan()
        ]).finally(() => { activeScanPromise = null; });
      }
      const [scanResult, bulkOrlandoResult] = await activeScanPromise;
      writeJson(RADAR_CACHE_FILE, scanResult);
      writeJson(BULK_ORLANDO_CACHE_FILE, bulkOrlandoResult);
      runBackup('full-live-scan');
      const state = getActiveCache();
      return res.json({
        ok: true,
        mode: 'FULL_23_SETS',
        scannedAt: state.scannedAt,
        radarCount: state.radar.length,
        blockedJunkCount: state.blockedJunk.length,
        tiers: buildTiersPayload(state)
      });
    } else {
      // Single-set refresh merges cleanly into existing cache
      const setObj = getSetByCode(targetSetCode);
      if (!setObj) return res.status(404).json({ error: `Unknown set code: ${targetSetCode}` });

      const partial = await runLiveSealedScan({
        setCode: setObj.code,
        userDismissedIds: overrides.dismissedIds
      });

      const current = readJson(RADAR_CACHE_FILE, { radar: [], marketWatch: [], blockedJunk: [] });
      const mergedRadar = [
        ...partial.radar,
        ...(current.radar || []).filter(i => i.setCode !== setObj.code)
      ].sort((a, b) => b.snipeScore - a.snipeScore);

      const mergedWatch = [
        ...partial.marketWatch,
        ...(current.marketWatch || []).filter(i => i.setCode !== setObj.code)
      ];

      const mergedBlocked = [
        ...partial.blockedJunk,
        ...(current.blockedJunk || []).filter(i => i.setCode !== setObj.code)
      ];

      const updatedCache = {
        scannedAt: new Date().toISOString(),
        rawEvaluatedCount: (current.rawEvaluatedCount || 0) + partial.rawEvaluatedCount,
        radar: mergedRadar,
        marketWatch: mergedWatch,
        blockedJunk: mergedBlocked
      };

      writeJson(RADAR_CACHE_FILE, updatedCache);
      runBackup(`scan-${setObj.code}`);
      const state = getActiveCache();
      return res.json({
        ok: true,
        mode: 'SINGLE_SET',
        setCode: setObj.code,
        setRadarCount: partial.radar.length,
        totalRadarCount: state.radar.length,
        tiers: buildTiersPayload(state)
      });
    }
  } catch (err) {
    console.error('[SCAN ERROR]', err);
    res.status(500).json({ error: err.message });
  }
});

// Move any listing manually to Junk ("We don't want any of those")
app.post('/api/junk/dismiss', (req, res) => {
  const item = req.body?.item;
  const itemId = String(req.body?.id || item?.id || '').trim();
  if (!itemId) return res.status(400).json({ error: 'Listing id required' });

  const overrides = getOverrides();
  if (!overrides.dismissedIds.includes(itemId)) {
    overrides.dismissedIds.push(itemId);
  }
  if (item && !overrides.manualJunkItems.some(x => String(x.id) === itemId)) {
    overrides.manualJunkItems.unshift({
      id: itemId,
      title: item.title || 'Dismissed Listing',
      productUrl: item.productUrl || '#',
      imageUrl: item.imageUrl || null,
      price: item.price || item.landedPrice || 0,
      shipping: item.shipping || 0,
      landedPrice: item.landedPrice || 0,
      setCode: item.setCode || '',
      setName: item.setName || 'Modern Set',
      tier: item.setTier || 'B',
      formatId: item.formatId || '',
      blockCode: 'USER_JUNK',
      blockBadge: 'MOVED TO JUNK',
      blockReason: req.body?.reason || 'Manually moved to Junk from Snipe Radar'
    });
  }
  writeJson(OVERRIDES_FILE, overrides);
  res.json({ ok: true, id: itemId, dismissedTotal: overrides.dismissedIds.length });
});

// Restore an item from manual Junk
app.post('/api/junk/restore', (req, res) => {
  const itemId = String(req.body?.id || '').trim();
  if (!itemId) return res.status(400).json({ error: 'Listing id required' });

  const overrides = getOverrides();
  overrides.dismissedIds = overrides.dismissedIds.filter(id => id !== itemId);
  overrides.manualJunkItems = overrides.manualJunkItems.filter(x => String(x.id) !== itemId);
  writeJson(OVERRIDES_FILE, overrides);
  res.json({ ok: true, id: itemId });
});

// Star / Watchlist toggle
app.post('/api/watchlist/toggle', (req, res) => {
  const itemId = String(req.body?.id || '').trim();
  if (!itemId) return res.status(400).json({ error: 'Listing id required' });

  const overrides = getOverrides();
  const exists = overrides.starredIds.includes(itemId);
  if (exists) {
    overrides.starredIds = overrides.starredIds.filter(id => id !== itemId);
  } else {
    overrides.starredIds.push(itemId);
  }
  writeJson(OVERRIDES_FILE, overrides);
  res.json({ ok: true, id: itemId, starred: !exists });
});

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`[POKÉSNIPER] Modern Sealed Snipedex live at http://localhost:${PORT}/`);
  // Auto-warm live eBay Sealed Radar cache on first startup if empty
  const existing = readJson(RADAR_CACHE_FILE, null);
  if (!existing || !existing.scannedAt || !Array.isArray(existing.radar) || existing.radar.length === 0) {
    console.log('[POKÉSNIPER] Performing initial live 23-set eBay Sealed Radar scan...');
    try {
      const overrides = getOverrides();
      const result = await runLiveSealedScan({ userDismissedIds: overrides.dismissedIds });
      writeJson(RADAR_CACHE_FILE, result);
      runBackup('initial-boot-scan');
      console.log(`[POKÉSNIPER] Initial scan complete: ${result.radarCount} live snipes, ${result.blockedCount} junk/traps blocked.`);
    } catch (err) {
      console.error('[POKÉSNIPER] Initial scan error:', err.message);
    }
  }
});
