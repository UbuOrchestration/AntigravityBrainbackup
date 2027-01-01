/**
 * PokéSniper — Hourly Orlando FL (32825) Facebook Marketplace Skim Processor
 *
 * Reads raw browser-skimmed Facebook Marketplace listings from `data/facebook_orlando_raw.json`,
 * applies:
 *  - Junk / Mystery-Repack / Toy / Empty-Box exclusion
 *  - CHILDHOOD, VINTAGE, BINDER, BULK, and SEALED flags
 *  - Completed-Sales (`sold_comps.js`) comparison when a modern sealed box is matched
 *  - REGULAR PERSON vs SHOP / SCALPER indicator (`seller_profiler.js`)
 *  - "NEW THIS HOUR" badge for listings first discovered during the latest hourly skim
 * Writes curated feed to `data/facebook_orlando_listings.json` (served live by http://localhost:8767/api/facebook-orlando).
 */

const fs = require('fs');
const path = require('path');
const { detectMatchingSet, detectSealedFormat } = require('./classifier');
const { getFormatById } = require('./catalog');
const { readCompletedSalesCache, buildEbaySoldUrl } = require('./sold_comps');
const { attachSellerProfiles } = require('./seller_profiler');
const { runBackup } = require('./archiver');

const DATA_DIR = path.join(__dirname, '..', 'data');
const RAW_FB_FILE = path.join(DATA_DIR, 'facebook_orlando_raw.json');
const OUT_FB_FILE = path.join(DATA_DIR, 'facebook_orlando_listings.json');

const CHILDHOOD_RE = /\b(childhood|my\s+old|old\s+collection|son'?s?\s+old|daughter'?s?\s+old|found\s+in\s+(closet|attic|garage|basement)|attic|closet\s+cleanout|garage\s+cleanout|parents'?s?\s+house|estate|storage\s+unit|old\s+school)\b/i;
const VINTAGE_RE = /\b(vintage|199[5-9]|200[0-7]|\b90'?s\b|wotc|wizards|base\s+set|jungle|fossil|team\s+rocket|gym\s+heroes|gym\s+challenge|neo\s+|e[\s-]*reader|ex\s+era|1st\s+edition|first\s+edition|shadowless|yellow\s+border)\b/i;
const BINDER_RE = /\b(binder|portfolio|album|folder)\b/i;
const BULK_RE = /\b(bulk|lot|collection|binder|shoebox|tin\s+full|box\s+full|\d{2,5}\+?\s*cards?)\b/i;
const JUNK_FB_RE = /\b(empty\s+box|no\s+packs|without\s+packs|accessories\s+only|code\s+cards?|mystery\s+(box|pack|bag)|repack|looking\s+for|buying\s+pokemon|will\s+pay\s+cash|cash\s+today|wanted|iso\b|t[\s-]*shirt|hoodie|plush|funko|nintendo\s+switch|game\s*boy|\blego\b)\b/i;

function parseCardCount(title) {
  const clean = String(title || '').replace(/\b(199\d|20[0-2]\d)\s*[-–to]+\s*(199\d|20[0-2]\d)\b/gi, ' ');
  const m = clean.match(/\b(\d{2,5})\s*\+?\s*(?:pokemon\s+|tcg\s+|vintage\s+|bulk\s+){0,2}cards?\b/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 5 && (n < 1995 || n > 2028)) return n;
  }
  return null;
}

function processOrlandoFacebookSkim() {
  if (!fs.existsSync(RAW_FB_FILE)) {
    console.error('[FB-SKIM] Missing input file:', RAW_FB_FILE);
    process.exit(1);
  }

  const rawPayload = JSON.parse(fs.readFileSync(RAW_FB_FILE, 'utf8'));
  const rawList = Array.isArray(rawPayload) ? rawPayload : (rawPayload.listings || []);
  const soldCache = readCompletedSalesCache();
  const soldByKey = soldCache.bySetFormat || {};

  // Read previous curated listings to track firstSeenAt & "NEW THIS HOUR"
  let prevMap = new Map();
  if (fs.existsSync(OUT_FB_FILE)) {
    try {
      const prev = JSON.parse(fs.readFileSync(OUT_FB_FILE, 'utf8'));
      for (const p of (prev.listings || [])) {
        prevMap.set(String(p.id), p);
      }
    } catch {}
  }

  const nowIso = new Date().toISOString();
  const curated = [];
  const seenUrls = new Set();

  for (const raw of rawList) {
    const title = String(raw.title || '').trim();
    const url = String(raw.itemWebUrl || raw.url || '').split('?')[0];
    const price = Number(raw.price || 0);

    if (!title || !url || seenUrls.has(url)) continue;
    // Skip $0, $1, $123, $1234, $99999 fake Facebook placeholder prices unless explicitly bulk $1+ noted cleanly
    if (price <= 1 || price === 123 || price === 1234 || price >= 15000) continue;
    if (JUNK_FB_RE.test(title)) continue;

    seenUrls.add(url);
    const fbItemId = (url.match(/\/item\/(\d+)/)?.[1]) || raw.itemId || Buffer.from(url).toString('base64').slice(0, 16);
    const id = `fb-orl-${fbItemId}`;
    const prevEntry = prevMap.get(id);
    const firstSeenAt = prevEntry?.firstSeenAt || nowIso;
    const isNewThisHour = (Date.now() - Date.parse(firstSeenAt)) < 65 * 60 * 1000;

    const isChildhood = CHILDHOOD_RE.test(title) || CHILDHOOD_RE.test(raw.description || '');
    const isVintage = VINTAGE_RE.test(title) || VINTAGE_RE.test(raw.description || '');
    const isBinder = BINDER_RE.test(title);
    const isBulk = BULK_RE.test(title) || isChildhood || isVintage;

    // Check if it matches one of the 23 modern sealed sets + 6 formats for eBay SOLD comparison!
    const matchedSet = detectMatchingSet(title, null);
    const formatId = detectSealedFormat(title);
    const formatObj = formatId ? getFormatById(formatId) : null;
    const isSealed = Boolean((matchedSet && formatObj) || /\b(sealed|elite\s+trainer\s+box|\betb\b|booster\s+box|booster\s+bundle)\b/i.test(title));

    let soldPrice = null;
    let vsSoldPct = null;
    let msrp = formatObj ? formatObj.msrp : null;
    let vsMsrpPct = msrp ? Math.round(((price - msrp) / msrp) * 1000) / 10 : null;
    let ebaySoldUrl = null;

    if (matchedSet && formatObj) {
      const bKey = `${matchedSet.code}::${formatObj.id}`;
      soldPrice = soldByKey[bKey]?.soldMarketPrice || matchedSet.marketEst?.[formatObj.id] || msrp;
      if (soldPrice) {
        vsSoldPct = Math.round(((price - soldPrice) / soldPrice) * 1000) / 10;
      }
      ebaySoldUrl = buildEbaySoldUrl(matchedSet, formatObj);
    }

    const flags = [];
    if (isNewThisHour) flags.push('NEW THIS HOUR');
    if (isChildhood) flags.push('CHILDHOOD');
    if (isVintage) flags.push('VINTAGE');
    if (isBinder) flags.push('BINDER');
    if (isSealed) flags.push('SEALED');
    if (isBulk && !flags.includes('BULK')) flags.push('BULK');

    const estCards = parseCardCount(title);
    const pricePerCard = estCards ? Math.round((price / estCards) * 1000) / 1000 : null;

    let priorityScore = 50;
    if (isNewThisHour) priorityScore += 10;
    if (isChildhood) priorityScore += 30;
    if (isVintage) priorityScore += 20;
    if (isBinder) priorityScore += 10;
    if (vsSoldPct !== null && vsSoldPct <= -10) priorityScore += 22;
    else if (vsSoldPct !== null && vsSoldPct > 10) priorityScore -= 20;

    curated.push({
      id,
      marketplace: 'Facebook Orlando',
      title,
      productUrl: url,
      imageUrl: raw.imageUrl || null,
      price,
      shipping: 0,
      landedPrice: price,
      location: raw.location || 'Orlando, FL (32825 Area)',
      sellerUsername: raw.sellerUsername || 'Orlando FB Seller',
      setCode: matchedSet ? matchedSet.code : null,
      setName: matchedSet ? matchedSet.name : null,
      formatId: formatObj ? formatObj.id : null,
      formatShort: formatObj ? formatObj.shortName : null,
      msrp,
      vsMsrpPct,
      soldPrice,
      vsSoldPct,
      ebaySoldUrl,
      estCards,
      pricePerCard,
      isNewThisHour,
      isChildhood,
      isVintage,
      isBinder,
      isBulk,
      isSealedBox: isSealed,
      isOrlandoLocal: true,
      acceptsBestOffer: true,
      recommendedOffer: Math.round(price * 0.85),
      flags,
      priorityScore: Math.max(1, Math.min(99, priorityScore)),
      firstSeenAt,
      skimmedAt: nowIso
    });
  }

  const profiled = attachSellerProfiles(curated, curated);
  profiled.sort((a, b) => {
    if (a.isNewThisHour !== b.isNewThisHour) return a.isNewThisHour ? -1 : 1;
    if (a.isRegularPerson !== b.isRegularPerson) return a.isRegularPerson ? -1 : 1;
    return b.priorityScore - a.priorityScore || a.landedPrice - b.landedPrice;
  });

  const output = {
    lastSkimmedAt: nowIso,
    scheduleLabel: 'Hourly Skim · 6:00 AM – 2:00 AM ET (Orlando, FL 32825 · ~25 mi)',
    statusMessage: rawPayload.statusMessage || (profiled.length > 0
      ? `Live Orlando FL Facebook Marketplace skim (${profiled.length} active Pokémon listings).`
      : 'No clean Orlando FL Facebook Marketplace listings returned in latest skim.'),
    counts: {
      total: profiled.length,
      newThisHour: profiled.filter(x => x.isNewThisHour).length,
      regularPerson: profiled.filter(x => x.isRegularPerson).length,
      childhood: profiled.filter(x => x.isChildhood).length,
      vintage: profiled.filter(x => x.isVintage).length,
      sealedBelowSold: profiled.filter(x => x.vsSoldPct !== null && x.vsSoldPct <= 0).length
    },
    listings: profiled
  };

  fs.writeFileSync(OUT_FB_FILE, JSON.stringify(output, null, 2), 'utf8');
  runBackup('fb-orlando-hourly-skim');
  console.log(`[FB-SKIM] Saved ${profiled.length} Orlando FL Facebook listings (${output.counts.newThisHour} new this hour).`);
  return output;
}

if (require.main === module) {
  processOrlandoFacebookSkim();
}

module.exports = { processOrlandoFacebookSkim };
