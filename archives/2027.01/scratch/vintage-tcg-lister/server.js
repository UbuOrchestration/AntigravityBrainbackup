const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const { runBackup } = require('./scripts/archiver');
const { VINTAGE_SETS, CONDITION_MAP, normalizeCondition, parseBulkBatchText } = require('./scripts/tcg_parser');
const { compVintageCard, computeEbayFeeBreakdown } = require('./scripts/ebay_comps');
const { classifyCardsPreview } = require('./scripts/hybrid_router');
const { generateHybridStagedListings } = require('./scripts/cassini_tcg');
const { auditSingleListing, runBatchSelfQc } = require('./scripts/self_qc');
const { runAndyAudit, ANDY_LOG_FILE } = require('./scripts/andy_assessor');
const {
  getSellerHealth,
  uploadBufferToEbayEps,
  verifyListingDryRun,
  publishListingLive,
  getManagedActiveTcgListings,
  endManagedTcgListing
} = require('./scripts/ebay_trading');

const app = express();
const PORT = process.env.PORT || 3009;

app.use(cors());
app.use(express.json({ limit: '35mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const dataDir = path.join(__dirname, 'data');
const archivesDir = path.join(__dirname, 'archives');
const uploadsDir = path.join(__dirname, 'public', 'images', 'uploads');

[dataDir, archivesDir, uploadsDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

const BULK_CARDS_FILE = path.join(dataDir, 'bulk_cards.json');
const STAGED_LISTINGS_FILE = path.join(dataDir, 'staged_listings.json');
const SETTINGS_FILE = path.join(dataDir, 'settings.json');
const POKEDEX_VAULT_FILE = path.join(__dirname, '..', 'pokedex', 'data', 'cards.json');

const DEFAULT_SETTINGS = {
  singleThreshold: 4.00,
  minSetCardsForVariation: 3,
  minVariationPrice: 1.25,
  eseShippingCost: 2.29,
  groundShippingCost: 4.99,
  postalCode: '53536',
  dispatchTimeMax: 1
};

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`[STORAGE] Failed reading ${path.basename(filePath)}:`, err.message);
    return fallback;
  }
}

function writeJson(filePath, payload) {
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
}

function readSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE, {}) };
}

function readBulkCards() {
  const arr = readJson(BULK_CARDS_FILE, []);
  return Array.isArray(arr) ? arr : [];
}

function readStagedListings() {
  const arr = readJson(STAGED_LISTINGS_FILE, []);
  return Array.isArray(arr) ? arr : [];
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || `card-${Date.now()}`;
}

// Health & System Summary
app.get('/api/health', async (req, res) => {
  const seller = await getSellerHealth();
  const cards = readBulkCards();
  const listings = readStagedListings();
  let pokedexCount = 0;
  try {
    if (fs.existsSync(POKEDEX_VAULT_FILE)) {
      pokedexCount = JSON.parse(fs.readFileSync(POKEDEX_VAULT_FILE, 'utf8')).length;
    }
  } catch {}

  res.json({
    status: 'ok',
    service: 'kannem-vintage-tcg-lister',
    port: PORT,
    seller,
    pokedexVaultIsolated: true,
    pokedexVaultCardsUntouched: pokedexCount,
    bulkDistinctCards: cards.length,
    bulkPhysicalCards: cards.reduce((s, c) => s + (Number(c.quantity) || 1), 0),
    stagedListingsCount: listings.length,
    activeListingsCount: listings.filter(l => l.status === 'ACTIVE').length,
    setsCatalogCount: VINTAGE_SETS.length,
    timestamp: new Date().toISOString()
  });
});

// Metadata reference for UI dropdowns
app.get('/api/meta', (req, res) => {
  res.json({
    sets: VINTAGE_SETS,
    conditions: CONDITION_MAP,
    settings: readSettings()
  });
});

app.get('/api/settings', (req, res) => {
  res.json(readSettings());
});

app.put('/api/settings', (req, res) => {
  const current = readSettings();
  const updated = {
    ...current,
    singleThreshold: Math.max(1.0, Number(req.body.singleThreshold ?? current.singleThreshold)),
    minSetCardsForVariation: Math.max(2, parseInt(req.body.minSetCardsForVariation ?? current.minSetCardsForVariation, 10)),
    minVariationPrice: Math.max(0.99, Number(req.body.minVariationPrice ?? current.minVariationPrice)),
    eseShippingCost: Math.max(0, Number(req.body.eseShippingCost ?? current.eseShippingCost)),
    groundShippingCost: Math.max(0, Number(req.body.groundShippingCost ?? current.groundShippingCost)),
    postalCode: String(req.body.postalCode ?? current.postalCode).trim() || '53536',
    dispatchTimeMax: Math.max(1, parseInt(req.body.dispatchTimeMax ?? current.dispatchTimeMax, 10) || 1)
  };
  writeJson(SETTINGS_FILE, updated);
  res.json(updated);
});

// Preview parsed lines from Gemini phone paste without committing
app.post('/api/ingest/preview', (req, res) => {
  const rawText = String(req.body?.text || '');
  const defaults = {
    edition: req.body?.defaultEdition || 'Unlimited',
    finish: req.body?.defaultFinish || 'Non-Holo',
    condition: req.body?.defaultCondition || 'LP',
    set: req.body?.defaultSet || ''
  };
  const parsed = parseBulkBatchText(rawText, defaults);
  res.json({
    count: parsed.length,
    totalPhysicalCards: parsed.reduce((s, c) => s + (Number(c.quantity) || 1), 0),
    cards: parsed
  });
});

// Commit batch ingestion + live 120-day eBay Browse comping (concurrency = 4)
app.post('/api/ingest/commit', async (req, res) => {
  try {
    const settings = readSettings();
    let incoming = Array.isArray(req.body?.cards) ? req.body.cards : null;
    if (!incoming) {
      incoming = parseBulkBatchText(String(req.body?.text || ''), {
        edition: req.body?.defaultEdition || 'Unlimited',
        finish: req.body?.defaultFinish || 'Non-Holo',
        condition: req.body?.defaultCondition || 'LP',
        set: req.body?.defaultSet || ''
      });
    }
    if (!incoming || incoming.length === 0) {
      return res.status(400).json({ error: 'No valid card lines found to ingest.' });
    }

    const autoComp = req.body?.autoComp !== false;
    const existing = readBulkCards();
    const now = new Date().toISOString();

    const prepared = incoming.map((raw, idx) => {
      const cond = normalizeCondition(raw.condition);
      return {
        id: `${slugify(`${raw.name}-${raw.cardNumber || ''}-${cond.code}`)}-${Date.now().toString(36)}-${idx}`,
        name: String(raw.name || '').trim(),
        cardNumber: String(raw.cardNumber || '').trim(),
        set: String(raw.set || 'Unknown Vintage Set').trim(),
        year: raw.year || null,
        era: raw.era || 'Vintage',
        manufacturer: raw.manufacturer || 'Nintendo',
        ambiguousSetCandidates: raw.ambiguousSetCandidates || [],
        edition: raw.edition || 'Unlimited',
        finish: raw.finish || 'Non-Holo',
        rarity: raw.rarity || '',
        condition: cond.code,
        quantity: Math.max(1, parseInt(raw.quantity, 10) || 1),
        costBasis: Number(raw.costBasis) || 0,
        nmItemAnchor: null,
        activeDeliveredAvg: null,
        compSampleSize: 0,
        recommendedPrice: Number(raw.recommendedPrice) || settings.minVariationPrice,
        feeBreakdown: null,
        referenceImageUrl: null,
        referenceEbayUrl: null,
        localPhotos: [],
        epsHostedUrls: [],
        trackOverride: raw.trackOverride || null,
        status: 'UNLISTED',
        ebayItemId: null,
        notes: String(raw.notes || ''),
        createdAt: now,
        updatedAt: now
      };
    });

    if (autoComp) {
      const CONCURRENCY = 4;
      for (let i = 0; i < prepared.length; i += CONCURRENCY) {
        const batch = prepared.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map(async (card) => {
          try {
            const comp = await compVintageCard(card, settings);
            card.set = comp.resolvedSet || card.set;
            card.year = comp.resolvedYear || card.year;
            card.era = comp.resolvedEra || card.era;
            card.manufacturer = comp.resolvedManufacturer || card.manufacturer;
            card.rarity = comp.resolvedRarity || card.rarity;
            card.nmItemAnchor = comp.nmItemAnchor;
            card.activeDeliveredAvg = comp.activeDeliveredAvg;
            card.compSampleSize = comp.sampleSize;
            if (!raw.explicitSalePrice) {
              card.recommendedPrice = comp.recommendedPrice;
              card.feeBreakdown = comp.feeBreakdown;
            } else {
              const ship = card.recommendedPrice <= 20 ? settings.eseShippingCost : settings.groundShippingCost;
              card.feeBreakdown = computeEbayFeeBreakdown(card.recommendedPrice, ship, ship, 0);
            }
            card.referenceImageUrl = card.referenceImageUrl || comp.referenceImageUrl;
            card.referenceEbayUrl = comp.referenceEbayUrl;
            card.ambiguousSetCandidates = [];
          } catch (err) {
            console.warn(`[COMP] Fallback price for ${card.name}:`, err.message);
            const ship = settings.eseShippingCost;
            card.feeBreakdown = computeEbayFeeBreakdown(card.recommendedPrice, ship, ship, 0);
          }
        }));
      }
    }

    // Merge identical unlisted stacks (same Name + CardNumber + Set + Edition + Finish + Condition)
    for (const card of prepared) {
      const matchIdx = existing.findIndex(e =>
        e.status === 'UNLISTED' &&
        e.name.toLowerCase() === card.name.toLowerCase() &&
        String(e.cardNumber).toLowerCase() === String(card.cardNumber).toLowerCase() &&
        e.set.toLowerCase() === card.set.toLowerCase() &&
        e.edition === card.edition &&
        e.finish === card.finish &&
        e.condition === card.condition
      );
      if (matchIdx >= 0) {
        existing[matchIdx].quantity += card.quantity;
        existing[matchIdx].recommendedPrice = card.recommendedPrice || existing[matchIdx].recommendedPrice;
        existing[matchIdx].nmItemAnchor = card.nmItemAnchor ?? existing[matchIdx].nmItemAnchor;
        existing[matchIdx].referenceImageUrl = existing[matchIdx].referenceImageUrl || card.referenceImageUrl;
        existing[matchIdx].updatedAt = now;
      } else {
        existing.unshift(card);
      }
    }

    writeJson(BULK_CARDS_FILE, existing);
    runBackup('ingest');

    res.status(201).json({
      ingestedCount: prepared.length,
      totalCardsInDb: existing.length,
      routingPreview: classifyCardsPreview(existing, settings).counts,
      cards: prepared
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List all bulk cards + live hybrid routing summary
app.get('/api/cards', (req, res) => {
  const cards = readBulkCards();
  const settings = readSettings();
  const routing = classifyCardsPreview(cards, settings);
  res.json({
    cards,
    routingSummary: routing.counts,
    settings
  });
});

// Update single bulk card (price, condition, set, qty, trackOverride)
app.put('/api/cards/:id', (req, res) => {
  const cards = readBulkCards();
  const idx = cards.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Card not found' });

  const settings = readSettings();
  const cur = cards[idx];
  const cond = normalizeCondition(req.body.condition ?? cur.condition);
  const price = req.body.recommendedPrice !== undefined ? Number(req.body.recommendedPrice) : cur.recommendedPrice;
  const ship = price <= 20 ? settings.eseShippingCost : settings.groundShippingCost;

  const updated = {
    ...cur,
    name: req.body.name !== undefined ? String(req.body.name).trim() : cur.name,
    cardNumber: req.body.cardNumber !== undefined ? String(req.body.cardNumber).trim() : cur.cardNumber,
    set: req.body.set !== undefined ? String(req.body.set).trim() : cur.set,
    year: req.body.year !== undefined ? req.body.year : cur.year,
    era: req.body.era !== undefined ? req.body.era : cur.era,
    edition: req.body.edition !== undefined ? req.body.edition : cur.edition,
    finish: req.body.finish !== undefined ? req.body.finish : cur.finish,
    rarity: req.body.rarity !== undefined ? req.body.rarity : cur.rarity,
    condition: cond.code,
    quantity: req.body.quantity !== undefined ? Math.max(1, parseInt(req.body.quantity, 10) || 1) : cur.quantity,
    recommendedPrice: price,
    feeBreakdown: computeEbayFeeBreakdown(price, ship, ship, cur.costBasis || 0),
    trackOverride: req.body.trackOverride !== undefined ? (req.body.trackOverride || null) : cur.trackOverride,
    notes: req.body.notes !== undefined ? String(req.body.notes) : cur.notes,
    updatedAt: new Date().toISOString()
  };

  cards[idx] = updated;
  writeJson(BULK_CARDS_FILE, cards);
  runBackup('update-card');
  res.json(updated);
});

// Re-comp single card against live 120-day eBay Browse API
app.post('/api/cards/:id/recomp', async (req, res) => {
  try {
    const cards = readBulkCards();
    const idx = cards.findIndex(c => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Card not found' });

    const settings = readSettings();
    const card = cards[idx];
    const comp = await compVintageCard(card, settings);

    card.set = comp.resolvedSet || card.set;
    card.year = comp.resolvedYear || card.year;
    card.era = comp.resolvedEra || card.era;
    card.manufacturer = comp.resolvedManufacturer || card.manufacturer;
    card.rarity = comp.resolvedRarity || card.rarity;
    card.nmItemAnchor = comp.nmItemAnchor;
    card.activeDeliveredAvg = comp.activeDeliveredAvg;
    card.compSampleSize = comp.sampleSize;
    card.recommendedPrice = comp.recommendedPrice;
    card.feeBreakdown = comp.feeBreakdown;
    card.referenceImageUrl = comp.referenceImageUrl || card.referenceImageUrl;
    card.referenceEbayUrl = comp.referenceEbayUrl || card.referenceEbayUrl;
    card.updatedAt = new Date().toISOString();

    cards[idx] = card;
    writeJson(BULK_CARDS_FILE, cards);
    res.json({ card, comp });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete bulk card
app.delete('/api/cards/:id', (req, res) => {
  const cards = readBulkCards();
  const idx = cards.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Card not found' });
  const [removed] = cards.splice(idx, 1);
  writeJson(BULK_CARDS_FILE, cards);
  runBackup('delete-card');
  res.json({ deleted: true, id: removed.id });
});

// Upload actual card photo (base64 dataURL) -> saves locally AND hosts on eBay EPS (https://i.ebayimg.com/...)
app.post('/api/cards/:id/upload-photo', async (req, res) => {
  try {
    const cards = readBulkCards();
    const idx = cards.findIndex(c => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Card not found' });

    const dataUrl = String(req.body?.dataUrl || '');
    const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!m) return res.status(400).json({ error: 'Valid image base64 dataUrl required' });

    const mimeType = m[1];
    const buffer = Buffer.from(m[2], 'base64');
    const ext = mimeType.includes('png') ? '.png' : (mimeType.includes('webp') ? '.webp' : '.jpg');
    const fileName = `${slugify(cards[idx].name)}-${Date.now().toString(36)}${ext}`;
    const localDiskPath = path.join(uploadsDir, fileName);
    fs.writeFileSync(localDiskPath, buffer);

    const epsUrl = await uploadBufferToEbayEps(buffer, fileName, mimeType);

    if (!Array.isArray(cards[idx].localPhotos)) cards[idx].localPhotos = [];
    if (!Array.isArray(cards[idx].epsHostedUrls)) cards[idx].epsHostedUrls = [];
    cards[idx].localPhotos.push(`/images/uploads/${fileName}`);
    cards[idx].epsHostedUrls.push(epsUrl);
    cards[idx].updatedAt = new Date().toISOString();

    cards[idx] = cards[idx];
    writeJson(BULK_CARDS_FILE, cards);
    runBackup('upload-card-photo');

    res.json({
      localPath: `/images/uploads/${fileName}`,
      epsUrl,
      card: cards[idx]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload photo directly onto a staged listing (e.g. Bulk Lot flat-lay photo or Set cover photo)
app.post('/api/listings/:id/upload-photo', async (req, res) => {
  try {
    const listings = readStagedListings();
    const idx = listings.findIndex(l => l.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Listing not found' });

    const dataUrl = String(req.body?.dataUrl || '');
    const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!m) return res.status(400).json({ error: 'Valid image base64 dataUrl required' });

    const mimeType = m[1];
    const buffer = Buffer.from(m[2], 'base64');
    const ext = mimeType.includes('png') ? '.png' : (mimeType.includes('webp') ? '.webp' : '.jpg');
    const fileName = `${slugify(listings[idx].sku)}-${Date.now().toString(36)}${ext}`;
    fs.writeFileSync(path.join(uploadsDir, fileName), buffer);

    const epsUrl = await uploadBufferToEbayEps(buffer, fileName, mimeType);
    const replaceReference = req.body?.replaceReference !== false;

    if (replaceReference && listings[idx].photoAuthenticityMode !== 'CUSTOM_UPLOADED') {
      listings[idx].imageUrls = [epsUrl];
    } else {
      listings[idx].imageUrls = [epsUrl, ...(listings[idx].imageUrls || [])].slice(0, 12);
    }
    listings[idx].photoAuthenticityMode = 'CUSTOM_UPLOADED';
    listings[idx].qcReport = auditSingleListing(listings[idx]);
    listings[idx].status = listings[idx].qcReport.passed ? 'QC_PASSED' : 'QC_FAILED';
    listings[idx].updatedAt = new Date().toISOString();

    writeJson(STAGED_LISTINGS_FILE, listings);
    runBackup('upload-listing-photo');
    res.json({ epsUrl, listing: listings[idx] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Stage Hybrid Listings + Run Programmatic Self-QC Audit
app.post('/api/listings/stage', (req, res) => {
  const cards = readBulkCards();
  const settings = readSettings();
  const existingListings = readStagedListings();

  // Keep already ACTIVE listings untouched
  const activeListings = existingListings.filter(l => l.status === 'ACTIVE');
  const { listings: freshDrafts, summary } = generateHybridStagedListings(cards, settings);

  for (const draft of freshDrafts) {
    const qc = auditSingleListing(draft);
    draft.qcReport = qc;
    draft.status = qc.passed ? 'QC_PASSED' : 'QC_FAILED';
  }

  const combined = [...freshDrafts, ...activeListings];
  writeJson(STAGED_LISTINGS_FILE, combined);
  runBackup('stage-listings');

  const batchQc = runBatchSelfQc(freshDrafts);
  res.json({
    stagedCount: freshDrafts.length,
    routingSummary: summary,
    qcSummary: {
      totalEvaluated: batchQc.totalEvaluated,
      passedCount: batchQc.passedCount,
      failedCount: batchQc.failedCount,
      isClean: batchQc.isClean
    },
    listings: combined
  });
});

// Get all staged & active listings
app.get('/api/listings', (req, res) => {
  const listings = readStagedListings();
  const drafts = listings.filter(l => l.status !== 'ACTIVE');
  const qc = runBatchSelfQc(drafts);
  res.json({
    listings,
    qcSummary: {
      totalEvaluated: qc.totalEvaluated,
      passedCount: qc.passedCount,
      failedCount: qc.failedCount,
      isClean: qc.isClean
    }
  });
});

// Edit a staged listing (title, price, shipping, description, variations) & re-run Self-QC
app.put('/api/listings/:id', (req, res) => {
  const listings = readStagedListings();
  const idx = listings.findIndex(l => l.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Listing not found' });

  const cur = listings[idx];
  if (cur.status === 'ACTIVE') {
    return res.status(400).json({ error: 'Active live listings cannot be overwritten as drafts.' });
  }

  const newPrice = req.body.price !== undefined ? Number(req.body.price) : cur.price;
  const newShipCost = req.body.shippingCost !== undefined ? Number(req.body.shippingCost) : cur.shippingCost;
  const newShipService = req.body.shippingService !== undefined ? req.body.shippingService : cur.shippingService;

  const updated = {
    ...cur,
    title: req.body.title !== undefined ? String(req.body.title).trim() : cur.title,
    description: req.body.description !== undefined ? String(req.body.description) : cur.description,
    price: newPrice,
    quantity: req.body.quantity !== undefined ? Math.max(1, parseInt(req.body.quantity, 10) || 1) : cur.quantity,
    shippingService: newShipService,
    shippingCost: newShipCost,
    variations: Array.isArray(req.body.variations) ? req.body.variations : cur.variations,
    feeBreakdown: cur.listingType === 'VARIATION_SET'
      ? cur.feeBreakdown
      : computeEbayFeeBreakdown(newPrice, newShipCost, newShipCost, 0),
    updatedAt: new Date().toISOString()
  };

  updated.qcReport = auditSingleListing(updated);
  updated.status = updated.qcReport.passed ? 'QC_PASSED' : 'QC_FAILED';

  listings[idx] = updated;
  writeJson(STAGED_LISTINGS_FILE, listings);
  runBackup('edit-listing');
  res.json(updated);
});

app.delete('/api/listings/:id', (req, res) => {
  const listings = readStagedListings();
  const idx = listings.findIndex(l => l.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Listing not found' });
  if (listings[idx].status === 'ACTIVE') {
    return res.status(400).json({ error: 'End the active eBay listing before deleting its record.' });
  }
  const [removed] = listings.splice(idx, 1);
  writeJson(STAGED_LISTINGS_FILE, listings);
  res.json({ deleted: true, id: removed.id });
});

// Live eBay VerifyAddFixedPriceItem Dry-Run (100% safe, zero live side effects)
app.post('/api/listings/:id/verify-ebay', async (req, res) => {
  try {
    const listings = readStagedListings();
    const idx = listings.findIndex(l => l.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Listing not found' });

    const settings = readSettings();
    const verifyRes = await verifyListingDryRun(listings[idx], settings);
    listings[idx].lastDryRun = {
      ok: verifyRes.ok,
      ack: verifyRes.ack,
      errors: verifyRes.ebayErrors,
      warnings: verifyRes.ebayWarnings || [],
      verifiedAt: new Date().toISOString()
    };
    if (verifyRes.ok && listings[idx].status !== 'ACTIVE') {
      listings[idx].status = 'VERIFIED_DRY_RUN';
    }
    writeJson(STAGED_LISTINGS_FILE, listings);
    res.json({ verifyResult: verifyRes, listing: listings[idx] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Publish single listing LIVE to eBay (AddFixedPriceItem)
app.post('/api/listings/:id/publish', async (req, res) => {
  try {
    const listings = readStagedListings();
    const idx = listings.findIndex(l => l.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Listing not found' });
    if (listings[idx].status === 'ACTIVE' && listings[idx].ebayItemId) {
      return res.status(400).json({ error: `Already active on eBay (${listings[idx].ebayItemId})` });
    }

    const settings = readSettings();
    const allowReferencePhotos = Boolean(req.body?.allowReferencePhotos);
    const pub = await publishListingLive(listings[idx], settings, { allowReferencePhotos });

    listings[idx].status = 'ACTIVE';
    listings[idx].ebayItemId = pub.itemId;
    listings[idx].ebayViewUrl = pub.viewUrl;
    listings[idx].publishedAt = new Date().toISOString();
    listings[idx].updatedAt = new Date().toISOString();
    writeJson(STAGED_LISTINGS_FILE, listings);

    // Mark constituent cards as LISTED
    const cards = readBulkCards();
    const idSet = new Set(listings[idx].cardIds || []);
    for (const c of cards) {
      if (idSet.has(c.id)) {
        c.status = 'LISTED';
        c.ebayItemId = pub.itemId;
        c.updatedAt = new Date().toISOString();
      }
    }
    writeJson(BULK_CARDS_FILE, cards);
    runBackup('publish-live');

    res.json({ published: pub, listing: listings[idx] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// View ONLY TCG-KANNEM-* listings active on rapid_shipel
app.get('/api/ebay/managed-active', async (req, res) => {
  try {
    const data = await getManagedActiveTcgListings();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// End a TCG-KANNEM-* listing on eBay
app.post('/api/ebay/end/:itemId', async (req, res) => {
  try {
    const sku = String(req.body?.sku || '');
    const out = await endManagedTcgListing(req.params.itemId, sku);

    const listings = readStagedListings();
    const idx = listings.findIndex(l => String(l.ebayItemId) === String(req.params.itemId));
    if (idx >= 0) {
      listings[idx].status = 'ENDED';
      listings[idx].updatedAt = new Date().toISOString();
      writeJson(STAGED_LISTINGS_FILE, listings);
    }
    runBackup('end-listing');
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ANDY, THE ASSESSOR ENDPOINTS ====================
app.get('/api/andy/logs', (req, res) => {
  const logs = readJson(ANDY_LOG_FILE, []);
  res.json({ logs, latest: logs[0] || null });
});

app.post('/api/andy/run', async (req, res) => {
  try {
    const { report, latestMdPath } = await runAndyAudit();
    res.json({ report, latestMdPath });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`[VINTAGE-TCG-LISTER] KANNEM Vintage Pokemon Bulk Lister running at http://localhost:${PORT}`);
});
