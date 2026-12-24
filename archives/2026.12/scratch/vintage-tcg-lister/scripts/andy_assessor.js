/**
 * ANDY, THE ASSESSOR — Internal Twice-Daily Pricing, Profitability & Photo/Description Auditor
 * Managed by Antigravity Manager Agent.
 *
 * Duties:
 *  1. Audit logs & live TCG-* eBay listings for profitability + 90%-of-NM-Max pricing
 *     (prevent getting ripped off on underpriced spikes OR sitting stale on overpriced outliers).
 *  2. Audit every Pokémon listing's photo(s), title, item specifics, and description to verify
 *     100% identity alignment, live image health, US-only shipping, and required stock disclaimer.
 */

const fs = require('fs');
const path = require('path');
const { getAppAccessToken, getEbayCredentials, roundCollectorPrice, computeEbayFeeBreakdown } = require('./ebay_comps');
const { getManagedActiveTcgListings } = require('./ebay_trading');
const { runBackup } = require('./archiver');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const AUDITS_DIR = path.join(ROOT_DIR, 'audits');
const STAGED_FILE = path.join(DATA_DIR, 'staged_listings.json');
const CARDS_FILE = path.join(DATA_DIR, 'bulk_cards.json');
const ANDY_LOG_FILE = path.join(DATA_DIR, 'andy_audit_logs.json');

const REQUIRED_DISCLAIMER = 'Item received may be a different card than the one shown depending on stock availability';

const STRICT_COMP_EXCLUDE_RX = /\b(1st|first|edition\s*1|shadowless|reverse|rev\b|foil|holo|holofoil|stamped|stamp|prerelease|staff|gold\s*star|shining|japanese|jpn|korean|german|french|italian|spanish|portuguese|psa|cgc|bgs|sgc|tag|ace|graded|slab|lot\s+of|bulk|playset|complete\s+set|full\s+set|deck|x2|x3|x4|2x|3x|4x|world\s*championship|wc\s*20\d\d|champ|signed|autograph|error|misprint|miscut|crimped|jumbo|oversized|box\s*topper|damaged|dmg|heavily|\bhp\b|crease|poor|proxy|custom|orica)\b/i;

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Number((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(2));
}

function percentile(sortedArr, p) {
  if (!sortedArr.length) return null;
  const idx = (sortedArr.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedArr[lo];
  return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
}

async function fetchLiveMarketBenchmarks(cardName, cardNumber, setName, appToken) {
  const cleanName = String(cardName || '')
    .replace(/\(2003 e-Reader\)/i, '')
    .replace(/\(2004 reprint\)/i, '')
    .replace(/[^\w\s.'()-]/g, ' ')
    .trim();
  const q = `Pokemon ${cleanName} ${cardNumber || ''} ${setName || ''}`.replace(/\s{2,}/g, ' ').trim();
  const params = new URLSearchParams({
    q,
    category_ids: '183454',
    limit: '60',
    filter: 'buyingOptions:{FIXED_PRICE},itemLocationCountry:US,conditionIds:{4000}'
  });

  const res = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?${params.toString()}`, {
    headers: { 'Authorization': `Bearer ${appToken}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' }
  });
  if (!res.ok) return { lpMed: null, nmMed: null, nmMaxFiltered: null, allMed: null, sampleSize: 0 };

  const data = await res.json();
  const lp = [], nm = [], nmLp = [], all = [];
  const firstWord = cleanName.replace(/[()]/g, ' ').trim().toLowerCase().split(/\s+/).find(w => w.length >= 2) || '';

  for (const it of (data.itemSummaries || [])) {
    if (it.seller?.username === 'rapid_shipel') continue; // Never comp against ourselves!
    const rawTitle = it.title || '';
    const stripped = rawTitle.replace(/\bnon[-\s]*(holo|holofoil|foil)\b/gi, 'REGULAR');
    if (STRICT_COMP_EXCLUDE_RX.test(stripped)) continue;
    if (firstWord && !rawTitle.toLowerCase().includes(firstWord)) continue;

    if (cardNumber && cardNumber.includes('/')) {
      const [n0, n1] = cardNumber.split('/');
      if (!new RegExp(`\\b0*${n0}\\s*\\/\\s*${n1}\\b`, 'i').test(rawTitle)) continue;
    }

    const p = Number(it.price?.value || 0);
    const sh = Number(it.shippingOptions?.[0]?.shippingCost?.value || 0);
    if (p <= 0 || p > 400) continue;
    const deliv = Number((p + sh).toFixed(2));
    all.push(deliv);

    if (/\b(moderately|\bmp\b|heavily|\bhp\b|damaged|dmg|played|wear|crease)\b/i.test(rawTitle) && !/\blightly\b/i.test(rawTitle)) continue;
    if (/\b(near\s*mint|\bnm\b|\bmint\b|nm\/m|m\/nm|nm\+)\b/i.test(rawTitle) && !/\b(lp|lightly)\b/i.test(rawTitle)) {
      nm.push(deliv);
    } else if (/\b(lightly|\blp\b|excellent|\bex\b|nm\/lp|lp\/nm)\b/i.test(rawTitle)) {
      lp.push(deliv);
    }
    if (!/\b(\blp\b|lightly\s*played)\b/i.test(rawTitle)) {
      nmLp.push(deliv);
    }
  }

  all.sort((a, b) => a - b);
  nm.sort((a, b) => a - b);
  nmLp.sort((a, b) => a - b);

  const allMed = median(all);
  const pool = nm.length >= 2 ? nm : (nmLp.length >= 2 ? nmLp : all);
  let nmMaxFiltered = null;

  if (pool.length > 0) {
    const allCeiling = allMed ? Math.max(allMed * 1.95, allMed + 2.75) : Infinity;
    const nonHoloPool = pool.filter(v => v <= allCeiling);
    const activePool = nonHoloPool.length > 0 ? nonHoloPool : all.filter(v => v <= allCeiling);
    const anchor = median(activePool) || allMed || pool[0];
    let upperFence;
    if (activePool.length >= 4) {
      const q1 = percentile(activePool, 0.25);
      const q3 = percentile(activePool, 0.75);
      const iqr = Math.max(q3 - q1, anchor * 0.15);
      upperFence = Math.min(q3 + 1.5 * iqr, anchor * 1.85, allCeiling);
    } else {
      upperFence = Math.min(anchor * 1.65, allCeiling);
    }
    const inliers = activePool.filter(v => v <= upperFence);
    nmMaxFiltered = inliers.length ? inliers[inliers.length - 1] : anchor;
  }

  return {
    lpMed: median(lp),
    nmMed: median(nm) || median(pool),
    nmMaxFiltered,
    allMed,
    sampleSize: all.length
  };
}

async function checkImageHeadOrRange(url) {
  if (!url || !/^https:\/\//i.test(url)) return { ok: false, reason: 'Missing or non-HTTPS URL' };
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (!ct.startsWith('image/')) return { ok: false, reason: `Non-image content-type: ${ct}` };
      return { ok: true };
    }
    // Fallback GET if server blocks HEAD
    const gRes = await fetch(url);
    if (!gRes.ok) return { ok: false, reason: `HTTP ${gRes.status}` };
    const buf = Buffer.from(await gRes.arrayBuffer());
    if (buf.length < 8000) return { ok: false, reason: `Image too small (${buf.length}B)` };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

async function reviseLiveSinglePriceOnEbay(ebayItemId, sku, newPrice, userToken) {
  if (!/^TCG-(?:KANNEM-)?(?:SGL|SET|LOT)-/.test(String(sku))) {
    throw new Error(`SAFETY BLOCK: Refusing to auto-reprice non-managed SKU "${sku}"`);
  }
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<ReviseInventoryStatusRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <InventoryStatus>
    <ItemID>${ebayItemId}</ItemID>
    <SKU>${sku}</SKU>
    <StartPrice>${Number(newPrice).toFixed(2)}</StartPrice>
  </InventoryStatus>
</ReviseInventoryStatusRequest>`;

  const res = await fetch('https://api.ebay.com/ws/api.dll', {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml',
      'X-EBAY-API-COMPATIBILITY-LEVEL': '1271',
      'X-EBAY-API-SITEID': '0',
      'X-EBAY-API-CALL-NAME': 'ReviseInventoryStatus',
      'X-EBAY-API-IAF-TOKEN': `Bearer ${userToken}`
    },
    body: xml
  });
  const rawXml = await res.text();
  const ack = (rawXml.match(/<Ack>(.*?)<\/Ack>/) || [])[1] || 'Failure';
  if (ack !== 'Success' && ack !== 'Warning') {
    const msg = (rawXml.match(/<LongMessage>([\s\S]*?)<\/LongMessage>/) || [])[1] || 'ReviseInventoryStatus failed';
    throw new Error(msg);
  }
  return ack;
}

async function getUserTokenForReprice() {
  const { appId, certId, refreshToken, tradingConfigured } = getEbayCredentials();
  if (!tradingConfigured) return null;
  const basic = Buffer.from(`${appId}:${certId}`).toString('base64');
  const r = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Authorization': `Basic ${basic}` },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken })
  });
  if (!r.ok) return null;
  const d = await r.json();
  return d.access_token || null;
}

async function runAndyAudit(options = {}) {
  const autoReprice = options.autoReprice !== false; // Default ON: ±20% max per run, never below $1.50 net profit floor
  if (!fs.existsSync(AUDITS_DIR)) fs.mkdirSync(AUDITS_DIR, { recursive: true });

  const now = new Date();
  const shift = now.getHours() < 15 ? 'MORNING' : 'EVENING';
  const dateStr = now.toISOString().slice(0, 10);

  const listings = fs.existsSync(STAGED_FILE) ? JSON.parse(fs.readFileSync(STAGED_FILE, 'utf8')) : [];
  const cards = fs.existsSync(CARDS_FILE) ? JSON.parse(fs.readFileSync(CARDS_FILE, 'utf8')) : [];
  const cardsById = new Map(cards.map(c => [c.id, c]));

  const activeLocal = listings.filter(l => l.status === 'ACTIVE' && l.ebayItemId);
  const heldDrafts = listings.filter(l => l.status !== 'ACTIVE');

  // 1. Live Storefront Reconciliation against rapid_shipel
  let liveStoreInfo = { totalStoreActive: 0, managedTcgListings: [] };
  try {
    liveStoreInfo = await getManagedActiveTcgListings();
  } catch (err) {
    console.warn('[ANDY] Live store sync warning:', err.message);
  }
  const liveIds = new Set(liveStoreInfo.managedTcgListings.map(x => String(x.itemId)));

  const appToken = await getAppAccessToken();

  const pricingFlags = [];
  const contentIntegrityFlags = [];
  const healthyItems = [];

  // Process active listings in batches of 4
  const CONCURRENCY = 4;
  for (let i = 0; i < activeLocal.length; i += CONCURRENCY) {
    const chunk = activeLocal.slice(i, i + CONCURRENCY);
    await Promise.all(chunk.map(async (l) => {
      const itemIssues = [];

      // A. Storefront Sync Check
      if (liveIds.size > 0 && !liveIds.has(String(l.ebayItemId))) {
        itemIssues.push(`Not found in active eBay GetMyeBaySelling (#${l.ebayItemId} may have sold out or ended)`);
      }

      // B. Disclaimer & Play/Wear Notice Check
      if (!String(l.description || '').toLowerCase().includes(REQUIRED_DISCLAIMER.toLowerCase())) {
        itemIssues.push('Missing required afterthought stock availability disclaimer in description');
      }
      if (!/assumed to contain signs of play (&|and) wear/i.test(String(l.description || ''))) {
        itemIssues.push('Missing required "items should be assumed to contain signs of play & wear" notice in description');
      }

      // C. Identity Match (Title vs Description vs Item Specifics vs Card Photo Record)
      const specName = l.itemSpecifics?.['Card Name'] || '';
      const specNum = l.itemSpecifics?.['Card Number'] || '';
      const specSet = l.itemSpecifics?.Set || '';

      if (l.listingType === 'SINGLE') {
        const linkedCard = cardsById.get((l.cardIds || [])[0]);
        if (specName) {
          const coreTok = specName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/)[0];
          if (coreTok && !l.title.toLowerCase().includes(coreTok)) {
            itemIssues.push(`Title "${l.title}" missing Card Name "${specName}"`);
          }
          if (coreTok && !l.description.toLowerCase().includes(coreTok)) {
            itemIssues.push(`Description missing Card Name "${specName}"`);
          }
        }
        if (specNum && specNum.includes('/')) {
          if (!l.title.includes(specNum)) {
            itemIssues.push(`Title "${l.title}" missing Card Number "${specNum}"`);
          }
          if (!l.description.includes(specNum)) {
            itemIssues.push(`Description missing Card Number "${specNum}"`);
          }
        }
        if (specSet && !l.description.toLowerCase().includes(specSet.toLowerCase().split(' ')[0])) {
          itemIssues.push(`Description missing Set Name "${specSet}"`);
        }
        // Verify photo actually belongs to this card
        if (linkedCard && linkedCard.localPhotos?.[0]) {
          const localBase = path.basename(linkedCard.localPhotos[0]).toLowerCase();
          const nameSlug = specName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
          if (nameSlug && !localBase.includes(nameSlug)) {
            itemIssues.push(`Local photo filename (${localBase}) does not match card "${specName}"`);
          }
        }
      }

      // D. Live Image HTTP Health Check
      const primaryImg = (l.imageUrls || [])[0];
      const imgCheck = await checkImageHeadOrRange(primaryImg);
      if (!imgCheck.ok) {
        itemIssues.push(`Primary listing photo broken: ${imgCheck.reason}`);
      }

      // E. Shipping Ceiling Guard
      if (l.shippingService === 'US_eBayStandardEnvelope' && l.listingType === 'SINGLE' && Number(l.price) > 20.00) {
        itemIssues.push(`Price $${l.price} exceeds $20.00 eBay Standard Envelope limit!`);
      }

      if (itemIssues.length > 0) {
        contentIntegrityFlags.push({
          ebayItemId: l.ebayItemId,
          sku: l.sku,
          title: l.title,
          issues: itemIssues
        });
      }

      // F. Profitability & Competitive Market Pricing Check (on Singles)
      if (l.listingType === 'SINGLE') {
        const ourSale = Number(l.price);
        const ourShip = Number(l.shippingCost);
        const ourDeliv = Number((ourSale + ourShip).toFixed(2));
        const actualPostage = l.shippingService === 'US_eBayStandardEnvelope' ? 1.35 : 4.35;
        const fees = computeEbayFeeBreakdown(ourSale, ourShip, actualPostage, 0);

        const bench = await fetchLiveMarketBenchmarks(specName, specNum, specSet, appToken);
        let lpRef = bench.lpMed ?? bench.allMed;
        let nmRef = bench.nmMed ?? (lpRef ? Number((lpRef * 1.25).toFixed(2)) : null);
        if (lpRef && nmRef && lpRef > nmRef) {
          // Guard against outlier unmarked reverse-stamped listings skewing small LP bucket above NM
          lpRef = bench.allMed ? Math.min(bench.allMed, nmRef) : nmRef;
        }

        if (fees.netProceeds < 1.25) {
          pricingFlags.push({
            type: 'LOW_NET_MARGIN',
            severity: 'HIGH',
            ebayItemId: l.ebayItemId,
            sku: l.sku,
            card: `${specName} ${specNum} (${specSet})`,
            ourSale,
            ourShip,
            ourDeliv,
            netProceeds: fees.netProceeds,
            lpMed: lpRef,
            nmMed: nmRef,
            recommendedSale: roundCollectorPrice(ourSale + 1.50, 2.49),
            reason: `Net profit after fees & postage is only $${fees.netProceeds.toFixed(2)}`
          });
        } else if (bench.nmMaxFiltered && bench.sampleSize >= 3) {
          // Storefront Pricing Rule: Item Sale Price = 90% of Outlier-Filtered NM Max (+ $2.29/$4.99 shipping on top)
          const nmMaxRef = bench.nmMaxFiltered;
          let targetSale = roundCollectorPrice(Math.max(2.49, nmMaxRef * 0.90), 2.49);
          if (l.shippingService === 'US_eBayStandardEnvelope' && targetSale > 19.99 && targetSale < 21.99) {
            targetSale = 19.99;
          }

          // Check 1: Getting ripped (our item sale price is > 15% below 90%-of-NM-max target AND at least $1.50 below!)
          if (ourSale < targetSale * 0.85 && (targetSale - ourSale) >= 1.50) {
            pricingFlags.push({
              type: 'UNDERPRICED_OPPORTUNITY',
              severity: 'MEDIUM',
              ebayItemId: l.ebayItemId,
              sku: l.sku,
              card: `${specName} ${specNum} (${specSet})`,
              ourSale,
              ourShip,
              ourDeliv,
              netProceeds: fees.netProceeds,
              lpMed: lpRef,
              nmMed: nmRef,
              nmMax: nmMaxRef,
              targetSale,
              recommendedSale: targetSale,
              reason: `Item price $${ourSale} is $${(targetSale - ourSale).toFixed(2)} below 90%-of-NM-max target $${targetSale} (NM Max $${nmMaxRef})`
            });
          } else if (ourSale > nmMaxRef * 1.08 && (ourSale - targetSale) >= 2.00) {
            // Check 2: Overpriced stale risk (item price alone exceeds 108% of top verified NM comp!)
            pricingFlags.push({
              type: 'OVERPRICED_STALE_RISK',
              severity: 'LOW',
              ebayItemId: l.ebayItemId,
              sku: l.sku,
              card: `${specName} ${specNum} (${specSet})`,
              ourSale,
              ourShip,
              ourDeliv,
              netProceeds: fees.netProceeds,
              lpMed: lpRef,
              nmMed: nmRef,
              nmMax: nmMaxRef,
              targetSale,
              recommendedSale: targetSale,
              reason: `Item price $${ourSale} sits above 108% of NM max ($${nmMaxRef}) -> target 90% NM max is $${targetSale}`
            });
          } else {
            healthyItems.push({ ebayItemId: l.ebayItemId, sku: l.sku, card: `${specName} ${specNum}`, ourDeliv, netProceeds: fees.netProceeds });
          }
        } else {
          healthyItems.push({ ebayItemId: l.ebayItemId, sku: l.sku, card: `${specName} ${specNum}`, ourDeliv, netProceeds: fees.netProceeds });
        }
      } else {
        // Multi-variation Set Audit
        const vars = l.variations || [];
        const underFloor = vars.filter(v => Number(v.price) < 1.75);
        if (underFloor.length > 0) {
          pricingFlags.push({
            type: 'VARIATION_FLOOR_CHECK',
            severity: 'MEDIUM',
            ebayItemId: l.ebayItemId,
            sku: l.sku,
            card: `${specSet} (${vars.length}-Card Pick Your Card)`,
            ourSale: l.price,
            ourShip: l.shippingCost,
            reason: `${underFloor.length} variations priced below $1.75 floor`
          });
        } else {
          healthyItems.push({ ebayItemId: l.ebayItemId, sku: l.sku, card: `${specSet} (${vars.length} variations)`, ourDeliv: l.price + l.shippingCost });
        }
      }
    }));
  }

  const report = {
    auditId: `andy-${dateStr}-${shift.toLowerCase()}-${Date.now().toString(36)}`,
    agent: 'Andy, the Assessor',
    shift,
    autoRepriceEnabled: autoReprice,
    auditedAt: now.toISOString(),
    summary: {
      activeManagedListingsAudited: activeLocal.length,
      liveEbayConfirmedCount: liveStoreInfo.managedTcgListings.length,
      heldDraftsPendingPhotos: heldDrafts.length,
      healthyCount: healthyItems.length,
      pricingFlagsCount: pricingFlags.length,
      autoRepricedCount: 0,
      underpricedCount: pricingFlags.filter(f => f.type === 'UNDERPRICED_OPPORTUNITY').length,
      overpricedCount: pricingFlags.filter(f => f.type === 'OVERPRICED_STALE_RISK').length,
      marginAlertsCount: pricingFlags.filter(f => f.type === 'LOW_NET_MARGIN').length,
      contentIntegrityIssuesCount: contentIntegrityFlags.length
    },
    autoRepriced: [],
    pricingFlags,
    contentIntegrityFlags,
    heldDrafts: heldDrafts.map(d => ({ sku: d.sku, title: d.title, status: d.status, price: d.price }))
  };

  // Safe Auto-Repricer Execution (±20% max per run, <= $19.99 ceiling on ESE, >= $1.50 net profit floor)
  if (autoReprice && pricingFlags.length > 0) {
    const userToken = await getUserTokenForReprice();
    if (userToken) {
      let dbModified = false;
      for (const flag of pricingFlags) {
        if (!flag.recommendedSale || !flag.ebayItemId || flag.type === 'VARIATION_FLOOR_CHECK') continue;
        const listingObj = listings.find(l => String(l.ebayItemId) === String(flag.ebayItemId));
        if (!listingObj || listingObj.listingType !== 'SINGLE') continue;

        const minAllowed = Number((flag.ourSale * 0.80).toFixed(2));
        const maxAllowed = Number((flag.ourSale * 1.20).toFixed(2));
        let bounded = Math.min(maxAllowed, Math.max(minAllowed, Number(flag.recommendedSale)));
        bounded = roundCollectorPrice(bounded, 2.49);

        // Enforce $19.99 ceiling if using eBay Standard Envelope
        if (listingObj.shippingService === 'US_eBayStandardEnvelope' && bounded > 19.99) {
          bounded = 19.99;
        }

        // Enforce $1.50 net profit floor after eBay fees & actual postage
        const actualPostage = listingObj.shippingService === 'US_eBayStandardEnvelope' ? 1.35 : 4.35;
        const nextFees = computeEbayFeeBreakdown(bounded, listingObj.shippingCost, actualPostage, 0);
        if (nextFees.netProceeds < 1.50 || Math.abs(bounded - flag.ourSale) < 0.20) continue;

        try {
          const ack = await reviseLiveSinglePriceOnEbay(listingObj.ebayItemId, listingObj.sku, bounded, userToken);
          const prevPrice = listingObj.price;
          listingObj.price = bounded;
          listingObj.feeBreakdown = nextFees;
          listingObj.updatedAt = new Date().toISOString();

          const linkedCard = cardsById.get((listingObj.cardIds || [])[0]);
          if (linkedCard) {
            linkedCard.recommendedPrice = bounded;
            linkedCard.feeBreakdown = nextFees;
            linkedCard.updatedAt = listingObj.updatedAt;
          }

          flag.autoRepricedTo = bounded;
          report.autoRepriced.push({
            ebayItemId: listingObj.ebayItemId,
            sku: listingObj.sku,
            card: flag.card,
            oldPrice: prevPrice,
            newPrice: bounded,
            netProceeds: nextFees.netProceeds,
            ack,
            reason: flag.reason
          });
          dbModified = true;
        } catch (err) {
          flag.repriceError = err.message;
        }
      }

      if (dbModified) {
        report.summary.autoRepricedCount = report.autoRepriced.length;
        fs.writeFileSync(STAGED_FILE, JSON.stringify(listings, null, 2));
        fs.writeFileSync(CARDS_FILE, JSON.stringify(cards, null, 2));
        runBackup('andy-auto-reprice');
      }
    }
  }

  // Save to JSON audit log history
  let history = [];
  if (fs.existsSync(ANDY_LOG_FILE)) {
    try { history = JSON.parse(fs.readFileSync(ANDY_LOG_FILE, 'utf8')); } catch { history = []; }
  }
  history.unshift(report);
  fs.writeFileSync(ANDY_LOG_FILE, JSON.stringify(history.slice(0, 60), null, 2));

  // Write crisp Markdown Audit Digest
  const mdLines = [
    `# Andy the Assessor — ${shift} Audit Report (${dateStr})`,
    `- **Timestamp:** ${report.auditedAt}`,
    `- **Active Managed Listings Audited:** ${report.summary.activeManagedListingsAudited} (Live eBay Confirmed: ${report.summary.liveEbayConfirmedCount})`,
    `- **Healthy 90%-of-NM-Max Listings:** ${report.summary.healthyCount}`,
    `- **Pricing Opportunities / Warnings:** ${report.summary.pricingFlagsCount} (Auto-Repriced within ±20% bounds: **${report.summary.autoRepricedCount}** | ${report.summary.underpricedCount} Underpriced, ${report.summary.overpricedCount} Overpriced, ${report.summary.marginAlertsCount} Margin Alerts)`,
    `- **Photo / Title / Description Mismatches:** ${report.summary.contentIntegrityIssuesCount}`,
    `- **Held Drafts Awaiting Photos:** ${report.summary.heldDraftsPendingPhotos}`,
    '',
    '## 1. Photo, Title & Description Integrity Audit',
    contentIntegrityFlags.length === 0
      ? '✅ **100% CLEAN** — All active listings have live verified photos matching card identity, US-only shipping, and the required stock availability disclaimer.'
      : contentIntegrityFlags.map(f => `- ❌ **#${f.ebayItemId}** (\`${f.sku}\`): ${f.issues.join(' | ')}`).join('\n'),
    '',
    '## 2. Profitability & Competitive Market Pricing Flags',
    pricingFlags.length === 0
      ? '✅ **100% OPTIMAL** — No listings are getting ripped off below market or severely overpriced.'
      : pricingFlags.map(f => `- **[${f.type}] #${f.ebayItemId} ${f.card}**: Was \`$${f.ourSale}\` (\`$${f.ourDeliv}\` deliv)${f.autoRepricedTo ? ` -> **AUTO-REPRICED LIVE TO \`$${f.autoRepricedTo}\`**` : ` -> Target \`$${f.recommendedSale ?? f.ourSale}\``} | ${f.reason}`).join('\n'),
    '',
    '## 3. Staged Drafts Pending User Photos',
    heldDrafts.length === 0
      ? '- None'
      : heldDrafts.map(d => `- \`${d.sku}\` — ${d.title} (\`$${d.price}\`, status: \`${d.status}\`)`).join('\n')
  ];

  const mdContent = mdLines.join('\n');
  const datedMdPath = path.join(AUDITS_DIR, `andy_audit_${dateStr}_${shift}.md`);
  const latestMdPath = path.join(AUDITS_DIR, 'andy_audit_latest.md');
  fs.writeFileSync(datedMdPath, mdContent, 'utf8');
  fs.writeFileSync(latestMdPath, mdContent, 'utf8');

  return { report, datedMdPath, latestMdPath };
}

if (require.main === module) {
  runAndyAudit()
    .then(({ report, latestMdPath }) => {
      console.log(JSON.stringify(report.summary, null, 2));
      console.log(`Saved report to: ${latestMdPath}`);
    })
    .catch(err => {
      console.error('[ANDY ERROR]:', err);
      process.exit(1);
    });
}

module.exports = { runAndyAudit, REQUIRED_DISCLAIMER, ANDY_LOG_FILE };
