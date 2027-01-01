const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const { runBackup } = require('./scripts/archiver');
const { computeCardAnalytics, computePortfolioSummary, GRADE_ORDER } = require('./scripts/analytics');
const { getEbayCredentials, searchActiveEbay120d } = require('./scripts/ebay');

const app = express();
const PORT = process.env.PORT || 3007;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const dataDir = path.join(__dirname, 'data');
const archivesDir = path.join(__dirname, 'archives');
const cardImagesDir = path.join(__dirname, 'public', 'images', 'cards');

[dataDir, archivesDir, cardImagesDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

const CARDS_FILE = path.join(dataDir, 'cards.json');

function readCards() {
  try {
    if (!fs.existsSync(CARDS_FILE)) return [];
    const raw = fs.readFileSync(CARDS_FILE, 'utf8');
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('[DATA] Failed reading cards.json:', err.message);
    return [];
  }
}

function writeCards(cards) {
  fs.writeFileSync(CARDS_FILE, JSON.stringify(cards, null, 2), 'utf8');
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || `card-${Date.now()}`;
}

function buildDefaultGrades(existingGrades = {}) {
  const result = {};
  for (const g of GRADE_ORDER) {
    const src = existingGrades[g] || {};
    result[g] = {
      PSA: { price: src.PSA?.price ?? null, pop: src.PSA?.pop ?? null, note: src.PSA?.note || null, source: src.PSA?.source || null },
      BGS: { price: src.BGS?.price ?? null, pop: src.BGS?.pop ?? null, note: src.BGS?.note || null, source: src.BGS?.source || null },
      CGC: { price: src.CGC?.price ?? null, pop: src.CGC?.pop ?? null, note: src.CGC?.note || null, source: src.CGC?.source || null }
    };
  }
  return result;
}

function normalizeCardInput(body, existing = null) {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const name = String(body.name ?? existing?.name ?? '').trim();
  const set = String(body.set ?? existing?.set ?? '').trim();
  const cardNumber = String(body.cardNumber ?? existing?.cardNumber ?? '').trim();
  const finish = String(body.finish ?? existing?.finish ?? 'Holo').trim();
  const edition = String(body.edition ?? existing?.edition ?? 'Unlimited').trim();

  const id = existing?.id || body.id || slugify(`${set}-${cardNumber}-${name}-${edition}-${finish}`);

  const ebay120d = {
    windowDays: 120,
    activeAvgPrice: body.ebay120d?.activeAvgPrice ?? existing?.ebay120d?.activeAvgPrice ?? null,
    activeMinPrice: body.ebay120d?.activeMinPrice ?? existing?.ebay120d?.activeMinPrice ?? null,
    activeMaxPrice: body.ebay120d?.activeMaxPrice ?? existing?.ebay120d?.activeMaxPrice ?? null,
    activeSampleSize: body.ebay120d?.activeSampleSize ?? existing?.ebay120d?.activeSampleSize ?? 0,
    activeSource: body.ebay120d?.activeSource ?? existing?.ebay120d?.activeSource ?? 'eBay Browse API (Active <= 120d)',
    soldAvgPrice: body.ebay120d?.soldAvgPrice ?? existing?.ebay120d?.soldAvgPrice ?? null,
    soldMinPrice: body.ebay120d?.soldMinPrice ?? existing?.ebay120d?.soldMinPrice ?? null,
    soldMaxPrice: body.ebay120d?.soldMaxPrice ?? existing?.ebay120d?.soldMaxPrice ?? null,
    soldSampleSize: body.ebay120d?.soldSampleSize ?? existing?.ebay120d?.soldSampleSize ?? 0,
    soldSource: body.ebay120d?.soldSource ?? existing?.ebay120d?.soldSource ?? 'eBay Completed-Sold <= 120d',
    lastUpdated: body.ebay120d?.lastUpdated ?? existing?.ebay120d?.lastUpdated ?? now
  };

  const platforms = {
    ebaySold120d: body.platforms?.ebaySold120d ?? ebay120d.soldAvgPrice ?? existing?.platforms?.ebaySold120d ?? null,
    ebayActive120d: body.platforms?.ebayActive120d ?? ebay120d.activeAvgPrice ?? existing?.platforms?.ebayActive120d ?? null,
    priceChartingRaw: body.platforms?.priceChartingRaw ?? existing?.platforms?.priceChartingRaw ?? null,
    tcgplayerMarket: body.platforms?.tcgplayerMarket ?? existing?.platforms?.tcgplayerMarket ?? null
  };

  const grading = {
    raw: {
      avgPrice: body.grading?.raw?.avgPrice ?? existing?.grading?.raw?.avgPrice ?? ebay120d.soldAvgPrice ?? platforms.priceChartingRaw ?? null,
      lowPrice: body.grading?.raw?.lowPrice ?? existing?.grading?.raw?.lowPrice ?? ebay120d.soldMinPrice ?? null,
      highPrice: body.grading?.raw?.highPrice ?? existing?.grading?.raw?.highPrice ?? ebay120d.soldMaxPrice ?? null
    },
    grades: buildDefaultGrades(body.grading?.grades || existing?.grading?.grades),
    totalPopByGrader: {
      PSA: body.grading?.totalPopByGrader?.PSA ?? existing?.grading?.totalPopByGrader?.PSA ?? null,
      BGS: body.grading?.totalPopByGrader?.BGS ?? existing?.grading?.totalPopByGrader?.BGS ?? null,
      CGC: body.grading?.totalPopByGrader?.CGC ?? existing?.grading?.totalPopByGrader?.CGC ?? null
    },
    gradingFeeEstimate: {
      PSA: body.grading?.gradingFeeEstimate?.PSA ?? existing?.grading?.gradingFeeEstimate?.PSA ?? 25,
      BGS: body.grading?.gradingFeeEstimate?.BGS ?? existing?.grading?.gradingFeeEstimate?.BGS ?? 22,
      CGC: body.grading?.gradingFeeEstimate?.CGC ?? existing?.grading?.gradingFeeEstimate?.CGC ?? 15
    },
    popSource: body.grading?.popSource ?? existing?.grading?.popSource ?? 'GemRate / PSA / BGS / CGC Pop Reports',
    popUpdatedAt: body.grading?.popUpdatedAt ?? existing?.grading?.popUpdatedAt ?? now
  };

  let priceHistory = Array.isArray(body.priceHistory)
    ? body.priceHistory
    : (Array.isArray(existing?.priceHistory) ? [...existing.priceHistory] : []);

  if (priceHistory.length === 0) {
    priceHistory.push({
      date: today,
      ebaySold120d: platforms.ebaySold120d,
      ebayActive120d: platforms.ebayActive120d,
      tcgplayerMarket: platforms.tcgplayerMarket,
      priceChartingRaw: platforms.priceChartingRaw
    });
  }

  return {
    id,
    name,
    set,
    year: body.year ?? existing?.year ?? null,
    cardNumber,
    finish,
    edition,
    language: String(body.language ?? existing?.language ?? 'English').trim(),
    quantity: Math.max(1, Number(body.quantity ?? existing?.quantity ?? 1) || 1),
    estimatedCondition: String(body.estimatedCondition ?? existing?.estimatedCondition ?? 'Ungraded').trim(),
    costBasis: 0,
    image: {
      localPath: body.image?.localPath ?? existing?.image?.localPath ?? null,
      sourceUrl: body.image?.sourceUrl ?? existing?.image?.sourceUrl ?? null,
      ebayItemUrl: body.image?.ebayItemUrl ?? existing?.image?.ebayItemUrl ?? null,
      confirmed: Boolean(body.image?.confirmed ?? existing?.image?.confirmed ?? false),
      fetchedAt: body.image?.fetchedAt ?? existing?.image?.fetchedAt ?? null
    },
    ebay120d,
    platforms,
    grading,
    priceHistory,
    notes: String(body.notes ?? existing?.notes ?? ''),
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
}

// Health check
app.get('/api/health', (req, res) => {
  const ebayCreds = getEbayCredentials();
  res.json({
    status: 'ok',
    service: 'kannem-pokedex',
    port: PORT,
    ebayConfigured: ebayCreds.configured,
    cardCount: readCards().length,
    timestamp: new Date().toISOString()
  });
});

// Full portfolio endpoint
app.get('/api/portfolio', (req, res) => {
  const cards = readCards();
  const payload = computePortfolioSummary(cards);
  res.json(payload);
});

// Single card endpoint
app.get('/api/cards/:id', (req, res) => {
  const cards = readCards();
  const found = cards.find(c => c.id === req.params.id);
  if (!found) return res.status(404).json({ error: 'Card not found' });
  res.json(computeCardAnalytics(found));
});

// Create card
app.post('/api/cards', (req, res) => {
  if (!req.body || !req.body.name) {
    return res.status(400).json({ error: 'Card name is required' });
  }
  const cards = readCards();
  const normalized = normalizeCardInput(req.body);
  if (cards.some(c => c.id === normalized.id)) {
    normalized.id = `${normalized.id}-${Date.now().toString().slice(-4)}`;
  }
  cards.push(normalized);
  writeCards(cards);
  runBackup();
  res.status(201).json(computeCardAnalytics(normalized));
});

// Update card
app.put('/api/cards/:id', (req, res) => {
  const cards = readCards();
  const idx = cards.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Card not found' });

  const updated = normalizeCardInput(req.body, cards[idx]);
  cards[idx] = updated;
  writeCards(cards);
  runBackup();
  res.json(computeCardAnalytics(updated));
});

// Delete card
app.delete('/api/cards/:id', (req, res) => {
  const cards = readCards();
  const idx = cards.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Card not found' });

  const [removed] = cards.splice(idx, 1);
  writeCards(cards);
  runBackup();
  res.json({ deleted: true, id: removed.id });
});

// Append or update a price history snapshot for a card
app.post('/api/cards/:id/snapshot', (req, res) => {
  const cards = readCards();
  const idx = cards.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Card not found' });

  const card = cards[idx];
  const date = String(req.body.date || new Date().toISOString().slice(0, 10));
  const snapshot = {
    date,
    ebaySold120d: req.body.ebaySold120d ?? card.ebay120d?.soldAvgPrice ?? null,
    ebayActive120d: req.body.ebayActive120d ?? card.ebay120d?.activeAvgPrice ?? null,
    tcgplayerMarket: req.body.tcgplayerMarket ?? card.platforms?.tcgplayerMarket ?? null,
    priceChartingRaw: req.body.priceChartingRaw ?? card.platforms?.priceChartingRaw ?? null
  };

  if (!Array.isArray(card.priceHistory)) card.priceHistory = [];
  const existingIdx = card.priceHistory.findIndex(p => p.date === date);
  if (existingIdx >= 0) {
    card.priceHistory[existingIdx] = snapshot;
  } else {
    card.priceHistory.push(snapshot);
  }
  card.priceHistory.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  // Also keep top-level latest prices synchronized
  if (snapshot.ebaySold120d !== null) {
    card.ebay120d.soldAvgPrice = snapshot.ebaySold120d;
    card.platforms.ebaySold120d = snapshot.ebaySold120d;
  }
  if (snapshot.ebayActive120d !== null) {
    card.ebay120d.activeAvgPrice = snapshot.ebayActive120d;
    card.platforms.ebayActive120d = snapshot.ebayActive120d;
  }
  if (snapshot.tcgplayerMarket !== null) card.platforms.tcgplayerMarket = snapshot.tcgplayerMarket;
  if (snapshot.priceChartingRaw !== null) card.platforms.priceChartingRaw = snapshot.priceChartingRaw;

  card.ebay120d.lastUpdated = new Date().toISOString();
  card.updatedAt = new Date().toISOString();

  cards[idx] = card;
  writeCards(cards);
  runBackup();
  res.json(computeCardAnalytics(card));
});

// Live eBay Browse API search (120-day active listings & confirmed photos)
app.post('/api/ebay/search', async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ error: 'Search query is required' });
    const result = await searchActiveEbay120d(query, {
      windowDays: Number(req.body?.windowDays) || 120,
      limit: Number(req.body?.limit) || 50,
      excludeGraded: Boolean(req.body?.excludeGraded),
      mustContain: req.body?.mustContain,
      mustExclude: req.body?.mustExclude,
      maxReasonablePrice: req.body?.maxReasonablePrice
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Refresh a card's 120-day eBay Active Listing average live
app.post('/api/cards/:id/refresh-ebay', async (req, res) => {
  try {
    const cards = readCards();
    const idx = cards.findIndex(c => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Card not found' });

    const card = cards[idx];
    const queryParts = [
      'Pokemon',
      card.name,
      card.set,
      card.cardNumber,
      card.edition && card.edition !== 'Unlimited' ? card.edition : '',
      card.finish
    ].filter(Boolean);
    const query = String(req.body?.customQuery || queryParts.join(' '));

    const mustContain = [card.name.split(' ')[0]];
    const mustExclude = ['japanese', 'jpn'];
    if (/reverse/i.test(card.finish || '')) {
      mustContain.push('reverse');
    } else if (/holo/i.test(card.finish || '')) {
      mustExclude.push('reverse');
    }
    if (/unlimited/i.test(card.edition || '')) {
      mustExclude.push('1st edition', 'first edition', 'shadowless');
    }

    const result = await searchActiveEbay120d(query, {
      windowDays: 120,
      excludeGraded: true,
      mustContain,
      mustExclude
    });
    if (result.activeAvgPrice !== null) {
      card.ebay120d.activeAvgPrice = result.activeAvgPrice;
      card.ebay120d.activeMinPrice = result.activeMinPrice;
      card.ebay120d.activeMaxPrice = result.activeMaxPrice;
      card.ebay120d.activeSampleSize = result.sampleSize;
      card.ebay120d.activeSource = `eBay Browse API (Active <= 120d, n=${result.sampleSize})`;
      card.ebay120d.lastUpdated = result.fetchedAt;
      card.platforms.ebayActive120d = result.activeAvgPrice;

      const today = new Date().toISOString().slice(0, 10);
      if (!Array.isArray(card.priceHistory)) card.priceHistory = [];
      const existingPt = card.priceHistory.find(p => p.date === today);
      if (existingPt) {
        existingPt.ebayActive120d = result.activeAvgPrice;
      } else {
        card.priceHistory.push({
          date: today,
          ebaySold120d: card.ebay120d.soldAvgPrice,
          ebayActive120d: result.activeAvgPrice,
          tcgplayerMarket: card.platforms.tcgplayerMarket,
          priceChartingRaw: card.platforms.priceChartingRaw
        });
      }
      card.updatedAt = result.fetchedAt;
      cards[idx] = card;
      writeCards(cards);
      runBackup();
    }

    res.json({
      card: computeCardAnalytics(card),
      ebayResult: result
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Download confirmed eBay card image locally so image URLs never expire
app.post('/api/images/download', async (req, res) => {
  try {
    const imageUrl = String(req.body?.imageUrl || '').trim();
    const filenameBase = slugify(req.body?.slug || `card-${Date.now()}`);
    if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
      return res.status(400).json({ error: 'Valid http(s) imageUrl required' });
    }

    const response = await fetch(imageUrl);
    if (!response.ok) {
      return res.status(502).json({ error: `Failed to download image (${response.status})` });
    }

    const contentType = response.headers.get('content-type') || 'image/jpeg';
    let ext = '.jpg';
    if (contentType.includes('png')) ext = '.png';
    else if (contentType.includes('webp')) ext = '.webp';

    const buffer = Buffer.from(await response.arrayBuffer());
    const fileName = `${filenameBase}${ext}`;
    const destPath = path.join(cardImagesDir, fileName);
    fs.writeFileSync(destPath, buffer);

    res.json({
      localPath: `/images/cards/${fileName}`,
      bytes: buffer.length,
      contentType
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Manual backup
app.post('/api/backup', (req, res) => {
  const record = runBackup();
  res.json(record);
});

app.listen(PORT, () => {
  console.log(`[POKEDEX] KANNEM Vintage Card Portfolio running at http://localhost:${PORT}`);
});
