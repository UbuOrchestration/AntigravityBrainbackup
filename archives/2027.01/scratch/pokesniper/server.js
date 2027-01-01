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
const { runBackup } = require('./scripts/archiver');

const app = express();
const PORT = Number(process.env.PORT) || 8767;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const RADAR_CACHE_FILE = path.join(DATA_DIR, 'radar_cache.json');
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

  const activeRadar = (cache.radar || [])
    .filter(item => !dismissedSet.has(String(item.id)))
    .map(item => ({ ...item, starred: starredSet.has(String(item.id)) }));

  const activeWatch = (cache.marketWatch || [])
    .filter(item => !dismissedSet.has(String(item.id)))
    .map(item => ({ ...item, starred: starredSet.has(String(item.id)) }));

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

app.get('/api/radar', (req, res) => {
  const state = getActiveCache();
  let items = [...state.radar];
  const includeWatch = req.query.includeWatch === 'true';
  if (includeWatch) {
    items = [...items, ...state.marketWatch];
  }

  const { tier, setCode, formatId, verdict, marketplace, bestOfferOnly, starredOnly, q } = req.query;
  if (tier && tier !== 'ALL') items = items.filter(i => i.setTier === tier.toUpperCase());
  if (setCode && setCode !== 'ALL') items = items.filter(i => i.setCode.toUpperCase() === setCode.toUpperCase());
  if (formatId && formatId !== 'ALL') items = items.filter(i => i.formatId === formatId);
  if (verdict && verdict !== 'ALL') items = items.filter(i => i.verdict === verdict);
  if (marketplace && marketplace !== 'ALL') items = items.filter(i => (i.marketplace || '').toLowerCase() === marketplace.toLowerCase());
  if (bestOfferOnly === 'true') items = items.filter(i => i.acceptsBestOffer);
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
        activeScanPromise = runLiveSealedScan({ userDismissedIds: overrides.dismissedIds })
          .finally(() => { activeScanPromise = null; });
      }
      const scanResult = await activeScanPromise;
      writeJson(RADAR_CACHE_FILE, scanResult);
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
