import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeHtml(str = '') {
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&#39;|&apos;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&ndash;|&#8211;/gi, '-')
    .replace(/&mdash;|&#8212;/gi, '--')
    .replace(/&hellip;|&#8230;/gi, '...')
    .replace(/&rarr;|&#8594;/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 32 && cp < 127 ? String.fromCodePoint(cp) : ' ';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return cp >= 32 && cp < 127 ? String.fromCodePoint(cp) : ' ';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\bRead\s+More\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// Determine current weekend window in America/New_York (YYYY-MM-DD)
function getTargetDateWindow() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const todayStr = fmt.format(now); // YYYY-MM-DD
  const [y, m, d] = todayStr.split('-').map(Number);
  const baseUtc = new Date(Date.UTC(y, m - 1, d));
  const dow = baseUtc.getUTCDay(); // 0=Sun..6=Sat
  // Look ahead through upcoming Sunday (up to +4 days if Thursday)
  const daysToSun = dow === 0 ? 0 : 7 - dow;
  const endUtc = new Date(baseUtc.getTime() + Math.max(daysToSun, 3) * 86400000);
  const endStr = endUtc.toISOString().slice(0, 10);
  return { todayStr, endStr };
}

function isSaleActiveInWindow(startDate, endDate, todayStr, endStr) {
  if (!startDate && !endDate) return true; // Keep undated weekend listings for inspection
  const s = (startDate || endDate).slice(0, 10);
  const e = (endDate || startDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) return true;
  return e >= todayStr && s <= endStr;
}

// 1. EstateSales.NET parser + detail enrichment
async function fetchEstateSalesNet(todayStr, endStr) {
  const listings = [];
  try {
    const html = await fetchText(config.sources.estatesalesNet);
    const matches = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    const candidates = [];
    for (const m of matches) {
      try {
        const obj = JSON.parse(m[1]);
        if (obj['@type'] !== 'SaleEvent') continue;
        const startDate = obj.startDate ? obj.startDate.slice(0, 10) : '';
        const endDate = obj.endDate ? obj.endDate.slice(0, 10) : startDate;
        if (!isSaleActiveInWindow(startDate, endDate, todayStr, endStr)) continue;
        const addr = obj.location?.address || {};
        const rawImgs = Array.isArray(obj.image) ? obj.image : (obj.image ? [obj.image] : []);
        const photos = rawImgs
          .map((img) => (typeof img === 'string' ? img : img?.url || ''))
          .filter((u) => /^https?:\/\//i.test(u));
        candidates.push({
          source: 'EstateSales.NET',
          saleType: 'Estate Sale',
          title: decodeHtml(obj.name || 'Estate Sale'),
          url: (obj.url || '').replace(/ /g, '-'),
          street: decodeHtml(addr.streetAddress || ''),
          city: decodeHtml(addr.addressLocality || ''),
          state: decodeHtml(addr.addressRegion || 'FL'),
          zip: decodeHtml(addr.postalCode || ''),
          startDate,
          endDate,
          dateLabel: startDate === endDate ? startDate : `${startDate} to ${endDate}`,
          description: decodeHtml(obj.description || ''),
          organizer: decodeHtml(obj.organizer?.name || ''),
          photos
        });
      } catch {
        // ignore malformed block
      }
    }

    // Enrich top 20 candidates with full detail description (concurrency 5)
    const batchSize = 5;
    for (let i = 0; i < Math.min(candidates.length, 25); i += batchSize) {
      const slice = candidates.slice(i, i + batchSize);
      await Promise.all(slice.map(async (item) => {
        if (!item.url) return;
        try {
          const detailHtml = await fetchText(item.url.replace(/ /g, '-'), 10000);
          const ldMatch = detailHtml.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
          if (ldMatch) {
            const detailObj = JSON.parse(ldMatch[1]);
            if (detailObj.description) {
              item.description = decodeHtml(detailObj.description);
            }
            const dAddr = detailObj.location?.address;
            if (dAddr?.streetAddress && !item.street) {
              item.street = decodeHtml(dAddr.streetAddress);
            }
            const dImgs = Array.isArray(detailObj.image) ? detailObj.image : (detailObj.image ? [detailObj.image] : []);
            for (const img of dImgs) {
              const u = typeof img === 'string' ? img : img?.url || '';
              if (/^https?:\/\//i.test(u) && !item.photos.includes(u)) item.photos.push(u);
            }
          }
          // Also scrape up to 8 gallery photo URLs from EstateSales.NET detail HTML
          const galleryMatches = [...detailHtml.matchAll(/https:\/\/picturescdn\.estatesales\.net\/[^\s"'<>]+\.(?:jpg|jpeg|png|webp)/gi)];
          for (const gm of galleryMatches) {
            const u = gm[0];
            if (!item.photos.includes(u) && item.photos.length < 8) item.photos.push(u);
          }
        } catch {
          // keep summary description
        }
      }));
    }
    listings.push(...candidates);
  } catch (err) {
    console.error(`[EstateSales.NET] Error: ${err.message}`);
  }
  return listings;
}

// Helper to extract schema.org Event microdata blocks (YardSaleSearch, GSALR, GarageSaleFinder)
function parseSchemaEventBlocks(html, sourceName, defaultBaseUrl) {
  const results = [];
  const parts = html.split(/itemscope\s+itemtype=["']https?:\/\/schema\.org\/Event["']/i);
  for (let i = 1; i < parts.length; i++) {
    // Strip icon spans first so itemprop="streetAddress" isn't truncated by nested <span class="ss-icon">
    const chunk = parts[i].slice(0, 6000).replace(/<span[^>]*class=["'][^"']*ss-icon[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ');
    // Also inspect preceding 350 chars for data-lat / data-lon attributes (GSALR)
    const prev = parts[i - 1].slice(-350);

    const nameMatch = chunk.match(/itemprop=["']name["'][^>]*>([\s\S]*?)<\/(?:h\d|span|a|div)>/i) ||
                      chunk.match(/itemprop=["']name["'][^>]*content=["']([^"']+)["']/i);
    const urlMatch = chunk.match(/itemprop=["']url["'][^>]*href=["']([^"']+)["']/i) ||
                     chunk.match(/href=["']([^"']+)["'][^>]*itemprop=["']url["']/i);
    const streetMatch = chunk.match(/itemprop=["']streetAddress["'][^>]*>([\s\S]*?)<\/span>/i) ||
                        chunk.match(/itemprop=["']streetAddress["'][^>]*content=["']([^"']+)["']/i);
    const cityMatch = chunk.match(/itemprop=["']addressLocality["'][^>]*>([\s\S]*?)<\/span>/i) ||
                      chunk.match(/itemprop=["']addressLocality["'][^>]*content=["']([^"']+)["']/i);
    const stateMatch = chunk.match(/itemprop=["']addressRegion["'][^>]*>([\s\S]*?)<\/span>/i) ||
                       chunk.match(/itemprop=["']addressRegion["'][^>]*content=["']([^"']+)["']/i);
    const zipMatch = chunk.match(/itemprop=["']postalCode["'][^>]*>([\s\S]*?)<\/span>/i) ||
                     chunk.match(/itemprop=["']postalCode["'][^>]*content=["']([^"']+)["']/i);
    const descMatch = chunk.match(/itemprop=["']description["'][^>]*>([\s\S]*?)<\/(?:p|div|span)>/i) ||
                      chunk.match(/itemprop=["']description["'][^>]*content=["']([^"']+)["']/i);
    const startMatch = chunk.match(/itemprop=["']startDate["'][^>]*content=["']([^"']+)["']/i);
    const endMatch = chunk.match(/itemprop=["']endDate["'][^>]*content=["']([^"']+)["']/i);
    const latMatch = chunk.match(/itemprop=["']latitude["'][^>]*content=["']([^"']+)["']/i) ||
                     prev.match(/data-lat=["']([^"']+)["']/i);
    const lonMatch = chunk.match(/itemprop=["']longitude["'][^>]*content=["']([^"']+)["']/i) ||
                     prev.match(/data-lon=["']([^"']+)["']/i);
    const typeMatch = chunk.match(/class=["'](?:sale-type[^"']*|(?:card__)?sale-type[^"']*|sale-header)["'][^>]*>([\s\S]*?)<\/div>/i);

    let title = decodeHtml(nameMatch ? nameMatch[1] : '');
    title = title.replace(/\(\s*\d+\s*photos?\s*\)$/i, '').trim();
    if (!title) continue;

    let rawUrl = urlMatch ? urlMatch[1].trim() : '';
    if (rawUrl && rawUrl.startsWith('/')) rawUrl = defaultBaseUrl.replace(/\/$/, '') + rawUrl;

    const lat = latMatch ? parseFloat(latMatch[1]) : null;
    const lon = lonMatch ? parseFloat(lonMatch[1]) : null;

    const photos = [];
    const imgMatches = [...chunk.matchAll(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/gi)];
    for (const im of imgMatches) {
      let src = im[1].trim();
      if (!src || /placeholder|spacer|icon|ico_|logo|avatar|pixel|blank/i.test(src)) continue;
      if (src.startsWith('//')) src = 'https:' + src;
      else if (src.startsWith('/')) src = defaultBaseUrl.replace(/\/$/, '') + src;
      if (/^https?:\/\//i.test(src) && !photos.includes(src) && photos.length < 6) {
        photos.push(src);
      }
    }

    results.push({
      source: sourceName,
      saleType: decodeHtml(typeMatch ? typeMatch[1] : 'Garage/Yard Sale') || 'Garage/Yard Sale',
      title,
      url: rawUrl,
      street: decodeHtml(streetMatch ? streetMatch[1] : ''),
      city: decodeHtml(cityMatch ? cityMatch[1] : ''),
      state: decodeHtml(stateMatch ? stateMatch[1] : 'FL') || 'FL',
      zip: decodeHtml(zipMatch ? zipMatch[1] : ''),
      lat: Number.isFinite(lat) ? lat : null,
      lon: Number.isFinite(lon) ? lon : null,
      startDate: startMatch ? startMatch[1].slice(0, 10) : '',
      endDate: endMatch ? endMatch[1].slice(0, 10) : (startMatch ? startMatch[1].slice(0, 10) : ''),
      dateLabel: startMatch ? (endMatch && endMatch[1].slice(0, 10) !== startMatch[1].slice(0, 10)
        ? `${startMatch[1].slice(0, 10)} to ${endMatch[1].slice(0, 10)}`
        : startMatch[1].slice(0, 10)) : '',
      description: decodeHtml(descMatch ? descMatch[1] : ''),
      photos
    });
  }
  return results;
}

// 2. YardSales.net parser (combines pageData.sales JSON with DOM descriptions/dates)
async function fetchYardSalesNet(todayStr, endStr) {
  const results = [];
  try {
    const html = await fetchText(config.sources.yardSalesNet);
    const m = html.match(/var\s+pageData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/i) ||
              html.match(/var\s+pageData\s*=\s*(\{[^\n]*\});/i);
    const domEvents = parseSchemaEventBlocks(html, 'YardSales.net', 'https://www.yardsales.net');
    const domByUrl = new Map(domEvents.map((e) => [e.url, e]));

    if (m) {
      const pageData = JSON.parse(m[1]);
      for (const s of pageData.sales || []) {
        const fullUrl = s.url?.startsWith('http') ? s.url : `https://www.yardsales.net${s.url || ''}`;
        const dom = domByUrl.get(fullUrl);
        const startDate = dom?.startDate || '';
        const endDate = dom?.endDate || startDate;
        if (!isSaleActiveInWindow(startDate, endDate, todayStr, endStr)) continue;
        results.push({
          source: 'YardSales.net',
          saleType: dom?.saleType || 'Garage/Yard Sale',
          title: decodeHtml(s.title || dom?.title || 'Yard Sale'),
          url: fullUrl,
          street: s.isHidden ? '' : decodeHtml(s.address || dom?.street || ''),
          city: decodeHtml(s.city || dom?.city || 'Orlando'),
          state: decodeHtml(s.state_code || 'FL'),
          zip: dom?.zip || '',
          lat: Number.isFinite(Number(s.lat)) ? Number(s.lat) : (dom?.lat ?? null),
          lon: Number.isFinite(Number(s.lon)) ? Number(s.lon) : (dom?.lon ?? null),
          startDate,
          endDate,
          dateLabel: dom?.dateLabel || 'This Weekend',
          description: dom?.description || '',
          photos: dom?.photos || (s.image ? [s.image] : [])
        });
      }
    } else {
      results.push(...domEvents.filter((e) => isSaleActiveInWindow(e.startDate, e.endDate, todayStr, endStr)));
    }
  } catch (err) {
    console.error(`[YardSales.net] Error: ${err.message}`);
  }
  return results;
}

async function fetchGenericSchemaFeed(url, sourceName, baseUrl, todayStr, endStr) {
  try {
    const html = await fetchText(url);
    const items = parseSchemaEventBlocks(html, sourceName, baseUrl);
    return items.filter((e) => isSaleActiveInWindow(e.startDate, e.endDate, todayStr, endStr));
  } catch (err) {
    console.error(`[${sourceName}] Error: ${err.message}`);
    return [];
  }
}

async function main() {
  const { todayStr, endStr } = getTargetDateWindow();
  console.log(`[Garage Sale Sleuth] Fetching public feeds for window ${todayStr} -> ${endStr}...`);

  const [esNet, yss, gsalrOrl, gsalrOvi, gsalrWp, gsf, ysNet] = await Promise.all([
    fetchEstateSalesNet(todayStr, endStr),
    fetchGenericSchemaFeed(config.sources.yardSaleSearch, 'YardSaleSearch', 'https://www.yardsalesearch.com', todayStr, endStr),
    fetchGenericSchemaFeed(config.sources.gsalrOrlando, 'GSALR', 'https://gsalr.com', todayStr, endStr),
    fetchGenericSchemaFeed(config.sources.gsalrOviedo, 'GSALR', 'https://gsalr.com', todayStr, endStr),
    fetchGenericSchemaFeed(config.sources.gsalrWinterPark, 'GSALR', 'https://gsalr.com', todayStr, endStr),
    fetchGenericSchemaFeed(config.sources.garageSaleFinder, 'GarageSaleFinder', 'https://garagesalefinder.com', todayStr, endStr),
    fetchYardSalesNet(todayStr, endStr)
  ]);

  const counts = {
    'EstateSales.NET': esNet.length,
    'YardSaleSearch': yss.length,
    'GSALR (Orlando/Oviedo/WP)': gsalrOrl.length + gsalrOvi.length + gsalrWp.length,
    'GarageSaleFinder': gsf.length,
    'YardSales.net': ysNet.length
  };
  console.log('[Garage Sale Sleuth] Raw public counts:', counts);

  const all = [...esNet, ...yss, ...gsalrOrl, ...gsalrOvi, ...gsalrWp, ...gsf, ...ysNet];
  const outPath = path.join(DATA_DIR, 'public_listings.json');
  fs.writeFileSync(outPath, JSON.stringify({
    fetchedAt: new Date().toISOString(),
    window: { todayStr, endStr },
    counts,
    listings: all
  }, null, 2));

  console.log(`[Garage Sale Sleuth] Saved ${all.length} raw public listings to ${outPath}`);
}

main().catch((err) => {
  console.error('Fatal error in fetch_public_sources:', err);
  process.exit(1);
});
