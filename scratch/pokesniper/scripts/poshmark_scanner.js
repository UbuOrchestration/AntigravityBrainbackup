/**
 * PokéSniper Live Poshmark Closet Scanner
 * Fetches public Poshmark US search results (HTTP 200 SSR __INITIAL_STATE__, zero auth/CAPTCHA)
 * to discover underpriced factory-sealed ETBs, Booster Bundles, Booster Boxes, and UPCs from casual closets.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const POSHMARK_QUERIES = [
  { q: 'Pokemon Elite Trainer Box Sealed', sort: 'added_desc' },
  { q: 'Pokemon Elite Trainer Box Sealed', sort: 'price_asc' },
  { q: 'Pokemon Booster Bundle Sealed', sort: 'added_desc' },
  { q: 'Pokemon Booster Box 36 Sealed', sort: 'added_desc' },
  { q: 'Pokemon Center Elite Trainer Box Sealed', sort: 'added_desc' },
  { q: 'Pokemon Prismatic Evolutions Sealed', sort: 'added_desc' },
  { q: 'Pokemon 151 Sealed Bundle ETB', sort: 'added_desc' },
  { q: 'Pokemon 30th Celebration Sealed', sort: 'added_desc' },
  { q: 'Pokemon Ascended Heroes Sealed', sort: 'added_desc' },
  { q: 'Pokemon Phantasmal Flames Sealed', sort: 'added_desc' },
  { q: 'Pokemon Destined Rivals ETB Bundle Sealed', sort: 'added_desc' },
  { q: 'Pokemon Surging Sparks ETB Bundle Sealed', sort: 'added_desc' },
  { q: 'Pokemon Delta Reign Sealed', sort: 'added_desc' },
  { q: 'Pokemon Paldean Fates Sealed ETB Bundle', sort: 'added_desc' },
  { q: 'Pokemon Black Bolt White Flare Sealed', sort: 'added_desc' },
  { q: 'Pokemon Twilight Masquerade ETB Sealed', sort: 'added_desc' },
  { q: 'Pokemon Chaos Rising Pitch Black Sealed', sort: 'added_desc' },
  { q: 'Pokemon Journey Together Sealed Box ETB', sort: 'added_desc' }
];

function slugifyPoshTitle(title) {
  return String(title || 'Pokemon-Sealed')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 75) || 'Pokemon-Sealed';
}

async function fetchPoshmarkSearch(query, sort = 'added_desc') {
  const url = `https://poshmark.com/search?query=${encodeURIComponent(query)}&sort_by=${encodeURIComponent(sort)}&availability=available`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });
  if (!res.ok) {
    throw new Error(`Poshmark HTTP ${res.status}`);
  }
  const html = await res.text();
  const idx = html.indexOf('__INITIAL_STATE__');
  if (idx === -1) return [];
  const jsonStart = html.indexOf('{', idx);
  const fnIdx = html.indexOf(';(function()', jsonStart);
  if (jsonStart === -1 || fnIdx === -1) return [];

  const st = JSON.parse(html.slice(jsonStart, fnIdx).trim());
  const posts = st['$_search']?.gridData?.data || [];

  const normalized = [];
  for (const p of posts) {
    if (!p || !p.id) continue;
    if (p.inventory && p.inventory.status && p.inventory.status !== 'available') continue;

    const price = Number(p.price_amount?.val ?? p.price ?? 0);
    if (!Number.isFinite(price) || price < 12 || price > 450) continue;

    // Standard Poshmark US shipping ($6.49 Posh Pass / discounted closet shipping, $7.97 standard)
    const shipping = p.posh_pass_eligible ? 6.49 : 7.97;
    const isNwt = String(p.condition || '').toLowerCase() === 'nwt';

    // Append critical description warnings into title check if description admits "no packs" / "empty" / "opened"
    const desc = String(p.description || '');
    let effectiveTitle = String(p.title || '').trim();
    if (/\b(no\s+packs|empty\s+box|without\s+packs|packs\s+removed|opened|accessories\s+only|japanese|korean)\b/i.test(desc)) {
      const matchWord = desc.match(/\b(no\s+packs|empty\s+box|without\s+packs|packs\s+removed|opened|accessories\s+only|japanese|korean)\b/i)?.[0];
      if (matchWord && !effectiveTitle.toLowerCase().includes(matchWord.toLowerCase())) {
        effectiveTitle = `${effectiveTitle} [${matchWord}]`;
      }
    }

    const slug = slugifyPoshTitle(p.title);
    const directUrl = `https://poshmark.com/listing/${slug}-${p.id}`;
    const img = p.cover_shot?.url_large || p.cover_shot?.url_small || p.picture_url || null;

    normalized.push({
      itemId: `posh-${p.id}`,
      marketplace: 'Poshmark',
      title: effectiveTitle,
      price,
      shipping,
      shippingEstimated: false,
      condition: isNwt ? 'New' : 'Pre-Owned',
      buyingOptions: ['FIXED_PRICE', 'BEST_OFFER'], // Poshmark natively supports Make an Offer on every listing
      itemWebUrl: directUrl,
      imageUrl: img,
      sellerUsername: p.creator_username ? `@${p.creator_username}` : 'Poshmark Closet',
      sellerFeedbackPct: 100,
      sellerFeedbackScore: 25,
      itemLocation: 'US',
      itemCreationDate: p.first_published_at || p.created_at || null
    });
  }

  return normalized;
}

async function scanLivePoshmark() {
  const byId = new Map();
  const CONCURRENCY = 4;
  for (let i = 0; i < POSHMARK_QUERIES.length; i += CONCURRENCY) {
    const batch = POSHMARK_QUERIES.slice(i, i + CONCURRENCY);
    await Promise.all(batch.map(async (qSpec) => {
      try {
        const items = await fetchPoshmarkSearch(qSpec.q, qSpec.sort);
        for (const it of items) {
          if (!byId.has(it.itemId)) byId.set(it.itemId, it);
        }
      } catch (err) {
        console.warn(`[POSHMARK] Query warning ("${qSpec.q}"):`, err.message);
      }
    }));
  }
  return Array.from(byId.values());
}

module.exports = { scanLivePoshmark };
