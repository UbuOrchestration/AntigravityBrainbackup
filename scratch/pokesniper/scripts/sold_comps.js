/**
 * PokéSniper Completed-Sales & eBay Benchmark Engine
 *
 * Fetches daily completed-transaction clearing prices (`soldMarketPrice` & `lowPrice`) across all
 * 23 modern Pokémon TCG sets (Scarlet & Violet #SV01-#SV10.5 + 2026 Mega Evolution #ME01-#ME06 & #ME30),
 * pairs them with the live eBay US lowest delivered Buy-It-Now floor (`ebayLowestLanded`), and builds
 * direct 1-Click eBay `LH_Sold=1&LH_Complete=1` verification URLs for every set & format.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { MODERN_SETS, SEALED_FORMATS, getSetByCode, getFormatById } = require('./catalog');

const SOLD_CACHE_FILE = path.join(__dirname, '..', 'data', 'sold_comps_cache.json');
const RAW_TCG_DIR = path.join(__dirname, '..', 'data', 'tcgcsv_raw');

const SET_TCG_GROUPS = {
  'SV03.5': [23237],
  'SV08.5': [23821],
  'ME30': [24722],
  'ME02.5': [24541],
  'ME02': [24448],
  'ME06': [24831],
  'SV10': [24269],
  'SV08': [23651],
  'SV10.5': [24325, 24326], // Black Bolt + White Flare
  'SV04.5': [23353],
  'SV06': [23473],
  'ME01': [24380],
  'ME05': [24688],
  'ME04': [24655],
  'SV09': [24073],
  'SV02': [23120],
  'ME03': [24587],
  'SV05': [23381],
  'SV07': [23537],
  'SV04': [23286],
  'SV06.5': [23529],
  'SV03': [23228],
  'SV01': [22873]
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJsonTls12(url, retries = 5) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        };

        const req = https.get(url, {
          minVersion: 'TLSv1.2',
          maxVersion: 'TLSv1.2',
          agent: false,
          headers: {
            'User-Agent': 'PokeSniper-Local/1.0.0',
            'Accept': 'application/json',
            'Accept-Encoding': 'gzip, deflate',
            'Connection': 'close'
          }
        }, (res) => {
          res.on('error', fail);
          if (res.statusCode !== 200) {
            res.resume();
            return fail(new Error(`HTTP ${res.statusCode} for ${url}`));
          }
          const chunks = [];
          let stream = res;
          const enc = String(res.headers['content-encoding'] || '');
          if (enc.includes('gzip')) {
            const gunzip = zlib.createGunzip();
            gunzip.on('error', fail);
            stream = res.pipe(gunzip);
          } else if (enc.includes('deflate')) {
            const inflate = zlib.createInflate();
            inflate.on('error', fail);
            stream = res.pipe(inflate);
          }
          stream.on('data', (c) => chunks.push(c));
          stream.on('end', () => {
            if (settled) return;
            try {
              settled = true;
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch (e) {
              fail(e);
            }
          });
          stream.on('error', fail);
        });

        req.setTimeout(12000, () => {
          req.destroy(new Error('Timeout'));
        });
        req.on('error', fail);
      });
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(450 * attempt);
    }
  }
}

/**
 * Strictly maps a single-unit English sealed product name to one of our 6 SEALED_FORMATS,
 * rejecting multi-packs, Costco 2-packs, cases, displays (except 36pk Booster Box), code cards, tins, and blisters.
 */
function classifyCatalogSealedProduct(name, isSpecialSet = false) {
  const n = String(name || '').trim();
  const low = n.toLowerCase();

  // Exclude code cards, cases, sets of multiple boxes, Costco/Sam's bundles, blisters, tins, decks, half boxes
  if (
    /\b(code\s*card|case|set\s+of\s+\d+|2[\s-]*pack|two[\s-]*pack|3[\s-]*pack|costco|sam'?s\s+club|pack\s+art|sleeved|blister|mini\s+tin|\btin\b|build\s*&\s*battle|half\s+booster|deck|album|portfolio|playmat\s+collection|jumbo|bundle\s+of)\b/i.test(low)
  ) {
    return null;
  }

  // Exclude "Booster Bundle Display" (10x bundles) or "Collection Display", while allowing "Booster Display Box" (36pk)
  if (/\bdisplay\b/i.test(low) && !/\bbooster\s+(display\s+)?box\b/i.test(low)) {
    return null;
  }
  if (/\bbooster\s+bundle\b/i.test(low) && /\b(display|box\s+of|10)\b/i.test(low)) {
    return null;
  }
  // Reject combo titles that include both ETB and Booster Bundle together
  if (/\belite\s+trainer\s+box\b/i.test(low) && /\bbooster\s+bundle\b/i.test(low)) {
    return null;
  }

  if (/\b(ultra[\s-]*premium\s+collection|super[\s-]*premium\s+collection)\b/i.test(low)) {
    return 'UPC_SPC';
  }
  if (/\bbooster\s+bundle\b/i.test(low)) {
    return 'BOOSTER_BUNDLE';
  }
  if (/\bpok[eé]mon\s+center\s+elite\s+trainer\s+box\b/i.test(low)) {
    return 'PC_ETB';
  }
  if (/\belite\s+trainer\s+box\b/i.test(low) && !/\bpok[eé]mon\s+center\b/i.test(low)) {
    return 'STANDARD_ETB';
  }
  if (!isSpecialSet && /\b(booster\s+box|booster\s+display\s+box)\b/i.test(low)) {
    return 'BOOSTER_BOX';
  }
  if (/\b(poster\s+collection|binder\s+collection|figure\s+collection|illustration\s+collection|special\s+collection|ex\s+box|blooming\s+waters)\b/i.test(low)) {
    return 'COLLECTION_BOX';
  }

  return null;
}

/**
 * Builds direct 1-Click eBay SOLD & Completed (`LH_Sold=1&LH_Complete=1&_sop=13`) search URL
 * for any (setObj, formatObj) pair so the user can inspect actual recent eBay SOLD listings immediately.
 */
function buildEbaySoldUrl(setObj, formatObj) {
  const setTerm = setObj ? setObj.searchAlias : 'Pokemon';
  let fmtTerm = 'Sealed';
  let extraExcludes = '-empty -"no packs" -opened -japanese -korean -case -lot';

  if (formatObj) {
    if (formatObj.id === 'PC_ETB') {
      fmtTerm = '"Pokemon Center" "Elite Trainer Box"';
    } else if (formatObj.id === 'STANDARD_ETB') {
      fmtTerm = '"Elite Trainer Box"';
      extraExcludes += ' -"Pokemon Center" -PC -PKC -2-pack -costco';
    } else if (formatObj.id === 'BOOSTER_BOX') {
      fmtTerm = '"Booster Box" 36';
      extraExcludes += ' -Bundle -18 -half';
    } else if (formatObj.id === 'BOOSTER_BUNDLE') {
      fmtTerm = '"Booster Bundle"';
      extraExcludes += ' -display -2-pack -costco';
    } else if (formatObj.id === 'UPC_SPC') {
      fmtTerm = '("Ultra Premium Collection", "Super Premium Collection")';
    } else if (formatObj.id === 'COLLECTION_BOX') {
      fmtTerm = '"Poster Collection"';
    }
  }

  const q = `Pokemon ${setTerm} ${fmtTerm} Sealed ${extraExcludes}`;
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&_sacat=2536&LH_Sold=1&LH_Complete=1&_sop=13&LH_PrefLoc=1`;
}

/**
 * Refreshes completed-sales market prices across all 23 modern sets (uses 6-hour disk cache unless force=true)
 */
async function refreshCompletedSalesCache({ force = false } = {}) {
  try {
    if (!force && fs.existsSync(SOLD_CACHE_FILE)) {
      const existing = JSON.parse(fs.readFileSync(SOLD_CACHE_FILE, 'utf8'));
      const ageMs = Date.now() - Date.parse(existing.updatedAt || 0);
      if (existing.bySetFormat && Object.keys(existing.bySetFormat).length >= 85 && ageMs < 6 * 3600 * 1000) {
        return existing;
      }
    }
  } catch {}

  // Download all 24 group feeds via Windows .NET WebClient (Schannel TLS 1.2 avoids OpenSSL socket resets)
  fs.mkdirSync(RAW_TCG_DIR, { recursive: true });
  try {
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'fetch_tcgcsv.ps1'),
      '-OutDir', RAW_TCG_DIR
    ], { stdio: 'pipe', timeout: 60000 });
  } catch (err) {
    console.warn('[SOLD-COMPS] PowerShell feed sync warning:', err.message);
  }

  const bySetFormat = {};
  const allProducts = [];

  for (const setObj of MODERN_SETS) {
    const gids = SET_TCG_GROUPS[setObj.code] || [];
    const fmtBuckets = {};

    for (const gid of gids) {
      try {
        const pFile = path.join(RAW_TCG_DIR, `prods_${gid}.json`);
        const prFile = path.join(RAW_TCG_DIR, `prices_${gid}.json`);
        if (!fs.existsSync(pFile) || !fs.existsSync(prFile)) continue;

        const prodData = JSON.parse(fs.readFileSync(pFile, 'utf8'));
        const priceData = JSON.parse(fs.readFileSync(prFile, 'utf8'));

        const prods = prodData.results || [];
        const priceMap = new Map((priceData.results || []).map((p) => [p.productId, p]));

        for (const p of prods) {
          if ((p.extendedData || []).some((e) => e.name === 'Number')) continue;
          const fmtId = classifyCatalogSealedProduct(p.name, setObj.isSpecialSet);
          if (!fmtId) continue;

          const pr = priceMap.get(p.productId);
          if (!pr || !pr.marketPrice || pr.marketPrice < 8) continue;

          const rec = {
            productId: p.productId,
            setCode: setObj.code,
            setName: setObj.name,
            setTier: setObj.tier,
            formatId: fmtId,
            productName: p.name,
            imageUrl: p.imageUrl || null,
            tcgUrl: p.url || null,
            soldMarketPrice: Math.round(pr.marketPrice * 100) / 100,
            lowSalePrice: pr.lowPrice ? Math.round(pr.lowPrice * 100) / 100 : null,
            midPrice: pr.midPrice ? Math.round(pr.midPrice * 100) / 100 : null
          };

          if (!fmtBuckets[fmtId]) fmtBuckets[fmtId] = [];
          fmtBuckets[fmtId].push(rec);
          allProducts.push(rec);
        }
      } catch (err) {
        console.warn(`[SOLD-COMPS] Group ${gid} (${setObj.code}) fetch warning:`, err.message);
      }
    }

    for (const [fmtId, arr] of Object.entries(fmtBuckets)) {
      const fmtObj = getFormatById(fmtId);
      arr.sort((a, b) => a.soldMarketPrice - b.soldMarketPrice);
      // Use the lowest standard single-box variant for Collection Boxes, or median for 2-art ETBs
      const refIdx = fmtId === 'COLLECTION_BOX' ? 0 : Math.floor((arr.length - 1) / 2);
      const ref = arr[refIdx];

      bySetFormat[`${setObj.code}::${fmtId}`] = {
        setCode: setObj.code,
        setName: setObj.name,
        setTier: setObj.tier,
        formatId: fmtId,
        formatShort: fmtObj ? fmtObj.shortName : fmtId,
        msrp: fmtObj ? fmtObj.msrp : 0,
        soldMarketPrice: ref.soldMarketPrice,
        lowSalePrice: ref.lowSalePrice,
        referenceProductName: ref.productName,
        imageUrl: ref.imageUrl,
        tcgUrl: ref.tcgUrl,
        ebaySoldUrl: buildEbaySoldUrl(setObj, fmtObj),
        variants: arr.map((v) => ({
          name: v.productName,
          soldMarketPrice: v.soldMarketPrice,
          lowSalePrice: v.lowSalePrice
        }))
      };
    }
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    totalBenchmarks: Object.keys(bySetFormat).length,
    bySetFormat,
    products: allProducts
  };

  fs.mkdirSync(path.dirname(SOLD_CACHE_FILE), { recursive: true });
  fs.writeFileSync(SOLD_CACHE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

function readCompletedSalesCache() {
  try {
    if (fs.existsSync(SOLD_CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(SOLD_CACHE_FILE, 'utf8'));
    }
  } catch {}
  return { updatedAt: null, totalBenchmarks: 0, bySetFormat: {}, products: [] };
}

module.exports = {
  buildEbaySoldUrl,
  refreshCompletedSalesCache,
  readCompletedSalesCache
};
