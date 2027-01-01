import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const REPORTS_DIR = path.join(ROOT, 'reports');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(REPORTS_DIR, { recursive: true });

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');

const HOME = config.homeCoords; // { lat: 28.518082, lon: -81.238343 }

// Central Florida ZIP & City fallback centroids (covers 0-40 min radius around 32825)
const ZIP_CENTROIDS = {
  '32825': [28.5234, -81.2442], '32828': [28.5367, -81.1795], '32817': [28.5878, -81.2392],
  '32826': [28.5924, -81.1892], '32822': [28.5082, -81.2981], '32807': [28.5562, -81.3095],
  '32812': [28.4876, -81.3323], '32803': [28.5568, -81.3514], '32814': [28.5683, -81.3283],
  '32806': [28.5152, -81.3592], '32801': [28.5413, -81.3742], '32804': [28.5794, -81.3894],
  '32829': [28.4728, -81.2464], '32827': [28.4052, -81.2683], '32832': [28.4094, -81.1923],
  '32824': [28.4021, -81.3489], '32837': [28.3743, -81.4041], '32809': [28.4648, -81.3941],
  '32839': [28.4847, -81.4148], '32811': [28.5186, -81.4481], '32808': [28.5764, -81.4432],
  '32810': [28.6274, -81.4258], '32818': [28.5778, -81.4981], '32835': [28.5161, -81.4872],
  '32819': [28.4526, -81.4812], '32836': [28.4018, -81.5094], '32820': [28.5698, -81.1045],
  '32833': [28.5021, -81.0842], '32792': [28.6022, -81.3006], '32789': [28.5984, -81.3519],
  '32751': [28.6272, -81.3688], '32765': [28.6531, -81.2134], '32766': [28.6654, -81.1192],
  '32708': [28.6869, -81.2784], '32707': [28.6612, -81.3189], '32701': [28.6658, -81.3652],
  '32714': [28.6624, -81.4218], '32746': [28.7582, -81.3574], '32750': [28.7024, -81.3452],
  '32771': [28.7982, -81.2784], '32773': [28.7492, -81.2856], '32703': [28.6694, -81.4892],
  '32712': [28.7245, -81.5221], '34761': [28.5742, -81.5432], '34787': [28.5418, -81.6082],
  '34786': [28.4812, -81.5484], '34741': [28.3042, -81.4162], '34743': [28.3284, -81.3502],
  '34744': [28.3092, -81.3042], '34769': [28.2484, -81.2842], '34771': [28.2742, -81.1984],
  '34772': [28.2084, -81.2642]
};

const CITY_CENTROIDS = {
  'orlando': [28.5383, -81.3792],
  'union park': [28.5678, -81.2392],
  'waterford lakes': [28.5472, -81.2054],
  'avalon park': [28.5162, -81.1538],
  'azalea park': [28.5411, -81.3003],
  'conway': [28.4947, -81.3323],
  'belle isle': [28.4682, -81.3512],
  'winter park': [28.5999, -81.3392],
  'oviedo': [28.6700, -81.2081],
  'chuluota': [28.6419, -81.1245],
  'winter springs': [28.6989, -81.3081],
  'casselberry': [28.6778, -81.3278],
  'maitland': [28.6272, -81.3631],
  'altamonte springs': [28.6611, -81.3656],
  'longwood': [28.7031, -81.3384],
  'lake mary': [28.7589, -81.3178],
  'sanford': [28.8029, -81.2695],
  'lake nona': [28.3892, -81.2452],
  'kissimmee': [28.2920, -81.4076],
  'st cloud': [28.2489, -81.2812],
  'saint cloud': [28.2489, -81.2812],
  'ocoee': [28.5692, -81.5439],
  'winter garden': [28.5653, -81.5862],
  'windermere': [28.4958, -81.5348],
  'apopka': [28.6934, -81.5322],
  'bithlo': [28.5553, -81.1062],
  'wedgefield': [28.4902, -81.0825],
  'baldwin park': [28.5683, -81.3283]
};

// Geocoding cache
const cacheFile = path.join(DATA_DIR, 'geocode_cache.json');
let geocodeCache = {};
if (fs.existsSync(cacheFile)) {
  try { geocodeCache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { geocodeCache = {}; }
}

function saveGeocodeCache() {
  fs.writeFileSync(cacheFile, JSON.stringify(geocodeCache, null, 2));
}

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function fallbackDriveMinutes(lat1, lon1, lat2, lon2) {
  const miles = haversineMiles(lat1, lon1, lat2, lon2);
  // 1.32 road winding factor; ~32 mph average including SR-408/417 toll highway access
  return Math.round(((miles * 1.32) / 32) * 60 * 10) / 10;
}

async function geocodeStreetAddress(fullAddr) {
  const key = fullAddr.toLowerCase().replace(/\s+/g, ' ').trim();
  if (geocodeCache[key]) return geocodeCache[key];

  try {
    const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(fullAddr)}&benchmark=Public_AR_Current&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const json = await res.json();
      const match = json?.result?.addressMatches?.[0];
      if (match?.coordinates) {
        const coords = {
          lat: Number(match.coordinates.y),
          lon: Number(match.coordinates.x),
          precision: 'street'
        };
        geocodeCache[key] = coords;
        return coords;
      }
    }
  } catch {
    // fallback below
  }
  return null;
}

async function resolveCoordinates(item) {
  if (Number.isFinite(item.lat) && Number.isFinite(item.lon)) {
    return { lat: item.lat, lon: item.lon, precision: 'exact' };
  }
  const hasStreetNumber = /^\d+\s+[A-Za-z0-9]/.test((item.street || '').trim());
  if (hasStreetNumber) {
    const full = [item.street, item.city || 'Orlando', item.state || 'FL', item.zip || ''].filter(Boolean).join(', ');
    const geo = await geocodeStreetAddress(full);
    if (geo) return geo;
  }
  const zip = (item.zip || '').match(/\b(3[234]\d{3})\b/)?.[1] ||
              `${item.street} ${item.title} ${item.description}`.match(/\b(32[78]\d{2}|347\d{2})\b/)?.[1];
  if (zip && ZIP_CENTROIDS[zip]) {
    return { lat: ZIP_CENTROIDS[zip][0], lon: ZIP_CENTROIDS[zip][1], precision: 'zip_approx', matchedZip: zip };
  }
  const cityClean = (item.city || '').toLowerCase().replace(/,\s*fl.*$/i, '').trim();
  if (cityClean && CITY_CENTROIDS[cityClean]) {
    return { lat: CITY_CENTROIDS[cityClean][0], lon: CITY_CENTROIDS[cityClean][1], precision: 'city_approx' };
  }
  // Scan title/description for known neighborhood/city name
  const hay = `${item.title} ${item.street} ${item.description}`.toLowerCase();
  for (const [cName, coords] of Object.entries(CITY_CENTROIDS)) {
    if (cName !== 'orlando' && hay.includes(cName)) {
      return { lat: coords[0], lon: coords[1], precision: 'area_approx' };
    }
  }
  if (cityClean.includes('orlando')) {
    return { lat: CITY_CENTROIDS.orlando[0], lon: CITY_CENTROIDS.orlando[1], precision: 'city_approx' };
  }
  return null;
}

// Item Priority Scoring
const PATTERNS = {
  tcg: [
    [/\bpok[eé]mon\b/i, 'Pokemon'],
    [/\byu-?gi-?oh\b/i, 'Yu-Gi-Oh!'],
    [/\b(?:magic\s+the\s+gathering|mtg\s+cards?)\b/i, 'MTG'],
    [/\btrading\s+cards?\b/i, 'Trading Cards'],
    [/\btcg\b/i, 'TCG'],
    [/\b(?:lorcana|one\s+piece\s+cards?)\b/i, 'TCG'],
    [/\b(?:sports|baseball|basketball|football|hockey)\s+cards?\b/i, 'Sports Cards'],
    [/\b(?:card\s+binders?|graded\s+cards?|psa\s+slabs?|topps|panini)\b/i, 'Card Collection']
  ],
  hobbyHint: [
    [/\b(?:comic\s*books?|comics)\b/i, 'Comics'],
    [/\b(?:nintendo|game\s*boy|gamecube|retro\s+games?|video\s+games?|ps[12345]|xbox)\b/i, 'Video Games'],
    [/\b(?:funko|action\s+figures?|star\s+wars|lego|vintage\s+toys?|collectibles)\b/i, 'Collectibles/Toys']
  ],
  tools: [
    [/\b(?:dewalt|milwaukee|makita|snap-?on|craftsman|ryobi|bosch|ridgid|kobalt|husky)\b/i, 'Brand Tools'],
    [/\bpower\s+tools?\b/i, 'Power Tools'],
    [/\bhand\s+tools?\b/i, 'Hand Tools'],
    [/\b(?:table\s+saw|miter\s+saw|circular\s+saw|band\s+saw|chainsaw)\b/i, 'Saws'],
    [/\b(?:air\s+compressor|generator|welder|pressure\s+washer|drill\s+press)\b/i, 'Shop/Power Equip'],
    [/\b(?:woodworking|mechanic'?s?\s+tools?|tool\s*box|workbench|socket\s+set|wrenches)\b/i, 'Workshop/Tools'],
    [/\btools?\b/i, 'Tools']
  ],
  furniture: [
    [/\b(?:mid-?century|mcm)\b/i, 'Mid-Century Furniture'],
    [/\b(?:couch|sofa|sectional|loveseat|recliner)\b/i, 'Seating/Sofa'],
    [/\b(?:dresser|nightstand|chest\s+of\s+drawers|armoire|bedroom\s+set)\b/i, 'Bedroom Furniture'],
    [/\b(?:dining\s+table|coffee\s+table|desk|bookshelf|bookcase|cabinet|credenza|patio\s+furniture)\b/i, 'Tables/Storage'],
    [/\bfurniture\b/i, 'Furniture']
  ],
  baby: [
    [/\b(?:baby\s+clothes|infant\s+clothes|onesies|newborn\s+clothes)\b/i, 'Baby Clothes'],
    [/\b(?:toddler\s+clothes|kids'?\s+clothes|children'?\s*s?\s+clothes|carter'?\s*s)\b/i, 'Kids/Toddler Clothes'],
    [/\b(?:baby\s+gear|nursery|stroller|crib|bassinet|pack\s*(?:and|&|n)\s*play|high\s+chair)\b/i, 'Baby Gear']
  ]
};

function scoreItem(item) {
  const text = `${item.title || ''} ${item.description || ''} ${item.saleType || ''}`;
  const findTags = (list) => {
    const tags = new Set();
    for (const [rx, label] of list) {
      if (rx.test(text)) tags.add(label);
    }
    return [...tags];
  };

  const tcgTags = findTags(PATTERNS.tcg);
  const hobbyTags = findTags(PATTERNS.hobbyHint);
  const toolTags = findTags(PATTERNS.tools);
  const furnitureTags = findTags(PATTERNS.furniture);
  const babyTags = findTags(PATTERNS.baby);

  const isCommunity = /\b(community|neighborhood|subdivision|hoa\s+(?:yard|garage)|multi-?family|street-?wide|\d+\+\s*(?:homes|families|houses))\b/i.test(
    `${item.saleType || ''} ${item.title || ''} ${item.description || ''}`
  );

  let priorityScore = 0;
  if (tcgTags.length > 0) priorityScore += 1000;
  if (toolTags.length > 0) priorityScore += 200;
  if (babyTags.length > 0) priorityScore += 95;
  if (furnitureTags.length > 0) priorityScore += 85;
  if (hobbyTags.length > 0) priorityScore += 60;
  if (isCommunity) priorityScore += 75;

  return {
    isTcgHit: tcgTags.length > 0,
    tcgTags,
    hobbyTags,
    toolTags,
    furnitureTags,
    babyTags,
    isCommunity,
    priorityScore
  };
}

function normalizeStreetCore(street = '') {
  return street
    .toLowerCase()
    .replace(/\b(unit|apt|apartment|suite|ste|lot|#)\s*[a-z0-9-]+/g, '')
    .replace(/\bdrive\b/g, 'dr')
    .replace(/\bavenue\b/g, 'ave')
    .replace(/\bstreet\b/g, 'st')
    .replace(/\bcourt\b/g, 'ct')
    .replace(/\broad\b/g, 'rd')
    .replace(/\blane\b/g, 'ln')
    .replace(/\bboulevard\b/g, 'blvd')
    .replace(/\bcircle\b/g, 'cir')
    .replace(/\bplace\b/g, 'pl')
    .replace(/\btrail\b/g, 'trl')
    .replace(/\bparkway\b/g, 'pkwy')
    .replace(/\bterrace\b/g, 'ter')
    .replace(/\bhighway\b/g, 'hwy')
    .replace(/\bnorth\b/g, 'n')
    .replace(/\bsouth\b/g, 's')
    .replace(/\beast\b/g, 'e')
    .replace(/\bwest\b/g, 'w')
    .replace(/[^a-z0-9]/g, '');
}

function normalizeTitleCore(title = '') {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 32);
}

function mergeIntoExisting(existing, raw) {
  for (const src of raw.sources || [raw.source]) {
    if (src && !existing.sources.includes(src)) existing.sources.push(src);
  }
  const incomingUrls = raw.urls || (raw.url ? [{ source: raw.source, url: raw.url }] : []);
  for (const u of incomingUrls) {
    if (u.url && !existing.urls.some((eu) => eu.source === u.source)) {
      existing.urls.push(u);
    }
  }
  if ((raw.description || '').length > (existing.description || '').length) {
    existing.description = raw.description;
  } else if (raw.description && !existing.description.includes(raw.description.slice(0, 35))) {
    existing.description = `${existing.description} ${raw.description}`.trim();
  }
  if (!existing.lat && raw.lat) {
    existing.lat = raw.lat;
    existing.lon = raw.lon;
  }
  if ((!existing.street || existing.street.length < (raw.street || '').length) && raw.street) {
    existing.street = raw.street;
  }
  if (!existing.zip && raw.zip) existing.zip = raw.zip;
  if ((!existing.dateLabel || existing.dateLabel === 'This Weekend') && raw.dateLabel) {
    existing.dateLabel = raw.dateLabel;
  }
  existing.photos = existing.photos || [];
  for (const p of raw.photos || []) {
    if (p && !existing.photos.includes(p) && existing.photos.length < 10) {
      existing.photos.push(p);
    }
  }
}

function deduplicateListings(rawList) {
  const byAddr = new Map();
  const byTitleCity = new Map();
  const unique = [];

  for (const raw of rawList) {
    if (!raw.title && !raw.street) continue;
    if (/\b(?:online\s+only\s+auction|online\s*(?:&|and)\s*absentee\s+bidding\s+only)\b/i.test(`${raw.saleType} ${raw.title} ${raw.description || ''}`)) continue;

    const streetKey = normalizeStreetCore(raw.street || '');
    const hasHouseNum = /^\d{2,}/.test(streetKey) && streetKey.length >= 6;
    const cityNorm = (raw.city || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const titleCore = normalizeTitleCore(raw.title || '');
    const titleKey = titleCore.length >= 8 ? `${titleCore}:${cityNorm}` : '';

    let match = null;
    if (hasHouseNum && byAddr.has(streetKey)) {
      match = byAddr.get(streetKey);
    } else if (titleKey && byTitleCity.has(titleKey)) {
      match = byTitleCity.get(titleKey);
    }

    if (!match) {
      const entry = {
        ...raw,
        sources: [raw.source],
        urls: raw.url ? [{ source: raw.source, url: raw.url }] : []
      };
      unique.push(entry);
      if (hasHouseNum) byAddr.set(streetKey, entry);
      if (titleKey) byTitleCity.set(titleKey, entry);
    } else {
      mergeIntoExisting(match, raw);
      const updatedStreet = normalizeStreetCore(match.street || '');
      if (/^\d{2,}/.test(updatedStreet) && updatedStreet.length >= 6) {
        byAddr.set(updatedStreet, match);
      }
    }
  }
  return unique;
}

// Second-pass GPS proximity dedupe (merges cross-posted sales at identical GPS coordinates < 0.05 mi apart)
function deduplicateByGps(candidates) {
  const kept = [];
  for (const item of candidates) {
    const tCore = normalizeTitleCore(item.title || '');
    const sCore = normalizeStreetCore(item.street || '');
    const houseNum = (item.street || '').trim().match(/^(\d+)/)?.[1] || '';

    const dup = kept.find((k) => {
      if (item.coordPrecision?.includes('approx') || k.coordPrecision?.includes('approx')) return false;
      const dist = haversineMiles(k.lat, k.lon, item.lat, item.lon);
      if (dist > 0.045) return false; // ~240 ft
      const kHouse = (k.street || '').trim().match(/^(\d+)/)?.[1] || '';
      if (houseNum && kHouse) return houseNum === kHouse && sCore.slice(0, 8) === normalizeStreetCore(k.street).slice(0, 8);
      const ktCore = normalizeTitleCore(k.title || '');
      return tCore && ktCore && (tCore.includes(ktCore.slice(0, 12)) || ktCore.includes(tCore.slice(0, 12)));
    });

    if (dup) {
      mergeIntoExisting(dup, item);
      dup.score = scoreItem(dup);
    } else {
      kept.push(item);
    }
  }
  return kept;
}

// Query OSRM full driving duration matrix (index 0 = Home, 1..N = items)
async function computeOsrmMatrix(items) {
  const n = items.length;
  const homeMinutes = new Array(n).fill(null);
  const legMatrix = Array.from({ length: n }, () => new Array(n).fill(null));

  // Pre-fill fallback estimates first
  for (let i = 0; i < n; i++) {
    homeMinutes[i] = fallbackDriveMinutes(HOME.lat, HOME.lon, items[i].lat, items[i].lon);
    for (let j = 0; j < n; j++) {
      legMatrix[i][j] = i === j ? 0 : fallbackDriveMinutes(items[i].lat, items[i].lon, items[j].lat, items[j].lon);
    }
  }

  if (n === 0) return { homeMinutes, legMatrix };

  // OSRM public table endpoint supports up to 100 coordinates per request.
  // If n <= 85, do 1 full NxN matrix call! If larger, batch home->dest first, then pairwise on <=36m candidates.
  try {
    if (n <= 85) {
      const coords = [
        `${HOME.lon.toFixed(6)},${HOME.lat.toFixed(6)}`,
        ...items.map((it) => `${it.lon.toFixed(6)},${it.lat.toFixed(6)}`)
      ].join(';');
      const url = `https://router.project-osrm.org/table/v1/driving/${coords}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const data = await res.json();
        if (data.code === 'Ok' && Array.isArray(data.durations)) {
          for (let i = 0; i < n; i++) {
            const dHome = data.durations[0]?.[i + 1];
            if (Number.isFinite(dHome)) homeMinutes[i] = Math.round((dHome / 60) * 10) / 10;
            for (let j = 0; j < n; j++) {
              const dLeg = data.durations[i + 1]?.[j + 1];
              if (Number.isFinite(dLeg)) legMatrix[i][j] = Math.round((dLeg / 60) * 10) / 10;
            }
          }
        }
      }
    } else {
      const chunkSize = 80;
      for (let start = 0; start < n; start += chunkSize) {
        const slice = items.slice(start, start + chunkSize);
        const coords = [
          `${HOME.lon.toFixed(6)},${HOME.lat.toFixed(6)}`,
          ...slice.map((it) => `${it.lon.toFixed(6)},${it.lat.toFixed(6)}`)
        ].join(';');
        const url = `https://router.project-osrm.org/table/v1/driving/${coords}?sources=0`;
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (res.ok) {
          const data = await res.json();
          if (data.code === 'Ok' && data.durations?.[0]) {
            for (let k = 0; k < slice.length; k++) {
              const sec = data.durations[0][k + 1];
              if (Number.isFinite(sec)) homeMinutes[start + k] = Math.round((sec / 60) * 10) / 10;
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn(`[OSRM] Falling back to distance-calibrated drive time: ${err.message}`);
  }

  return { homeMinutes, legMatrix };
}

function buildMapsStopLink(item) {
  const dest = item.street
    ? [item.street, item.city || 'Orlando', item.state || 'FL', item.zip || ''].filter(Boolean).join(', ')
    : `${item.lat},${item.lon}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(config.homeAddress)}&destination=${encodeURIComponent(dest)}`;
}

function buildMapsClusterLink(stops) {
  const points = [
    config.homeAddress,
    ...stops.slice(0, 9).map((s) =>
      s.street
        ? [s.street, s.city || 'Orlando', s.state || 'FL', s.zip || ''].filter(Boolean).join(', ')
        : `${s.lat},${s.lon}`
    )
  ];
  return `https://www.google.com/maps/dir/${points.map((p) => encodeURIComponent(p)).join('/')}`;
}

function formatAddressDisplay(item) {
  const parts = [item.street, item.city, item.state, item.zip].filter(Boolean);
  const base = parts.join(', ').replace(/,\s*FL,\s*/, ', FL ');
  if (item.coordPrecision && item.coordPrecision !== 'exact' && item.coordPrecision !== 'street') {
    return `${base || item.city || 'Orlando Area'} (approx area — check post for exact street drop)`;
  }
  return base || 'Address drops morning of sale (check listing link)';
}

function buildTagPillsHtml(item) {
  const pills = [];
  if (item.score.isTcgHit) {
    pills.push(`<span style="background:#ef4444;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">🔥 #1 TCG: ${item.score.tcgTags.join(', ')}</span>`);
  }
  if (item.score.isCommunity) {
    pills.push(`<span style="background:#8b5cf6;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">🏘️ COMMUNITY / MULTI-STOP</span>`);
  }
  if (item.score.toolTags.length > 0) {
    pills.push(`<span style="background:#f59e0b;color:#111827;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">🔧 ${item.score.toolTags.join(', ')}</span>`);
  }
  if (item.score.babyTags.length > 0) {
    pills.push(`<span style="background:#10b981;color:#064e3b;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">👶 ${item.score.babyTags.join(', ')}</span>`);
  }
  if (item.score.furnitureTags.length > 0) {
    pills.push(`<span style="background:#3b82f6;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">🪑 ${item.score.furnitureTags.join(', ')}</span>`);
  }
  if (!item.score.isTcgHit && item.score.hobbyTags.length > 0) {
    pills.push(`<span style="background:#374151;color:#fcd34d;border:1px solid #f59e0b;padding:2px 8px;border-radius:4px;font-size:11px;">🎯 ${item.score.hobbyTags.join(', ')} (Ask about cards!)</span>`);
  }
  return pills.join(' ');
}

function buildTagText(item) {
  const tags = [];
  if (item.score.isTcgHit) tags.push(`[#1 PRIORITY TCG: ${item.score.tcgTags.join(', ')}]`);
  if (item.score.isCommunity) tags.push(`[COMMUNITY/MULTI-FAMILY]`);
  if (item.score.toolTags.length) tags.push(`[TOOLS: ${item.score.toolTags.join(', ')}]`);
  if (item.score.babyTags.length) tags.push(`[BABY: ${item.score.babyTags.join(', ')}]`);
  if (item.score.furnitureTags.length) tags.push(`[FURNITURE: ${item.score.furnitureTags.join(', ')}]`);
  if (!item.score.isTcgHit && item.score.hobbyTags.length) tags.push(`[HOBBY HINT - ASK FOR CARDS: ${item.score.hobbyTags.join(', ')}]`);
  return tags.join(' ') || '[General Sale — Ask about cards/tools]';
}

function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderStopHtml(item) {
  const pills = buildTagPillsHtml(item);
  const snippet = (item.description || '').slice(0, 220) + ((item.description || '').length > 220 ? '…' : '');
  const sourceLinks = item.urls.length > 0
    ? item.urls.map((u) => `<a href="${escapeHtml(u.url)}" style="color:#60a5fa;text-decoration:none;">${escapeHtml(u.source)} ↗</a>`).join(' &middot; ')
    : escapeHtml(item.sources.join(', '));

  return `
    <div style="background:#1e293b;border:1px solid ${item.score.isTcgHit ? '#ef4444' : '#334155'};border-left:4px solid ${item.score.isTcgHit ? '#ef4444' : item.score.toolTags.length ? '#f59e0b' : '#38bdf8'};border-radius:8px;padding:14px;margin-bottom:12px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
        <div style="font-size:15px;font-weight:700;color:#f8fafc;">${escapeHtml(item.title)}</div>
        <div style="background:#0f172a;color:#38bdf8;padding:3px 9px;border-radius:99px;font-size:12px;font-weight:700;white-space:nowrap;">
          🚗 ${item.driveMinutes} min
        </div>
      </div>
      ${pills ? `<div style="margin-top:7px;line-height:1.8;">${pills}</div>` : ''}
      <div style="margin-top:8px;font-size:13px;color:#cbd5e1;">
        <strong>📍 Address:</strong> ${escapeHtml(formatAddressDisplay(item))}<br/>
        <strong>🗓️ Dates / Type:</strong> ${escapeHtml(item.dateLabel || 'This Weekend')} &middot; ${escapeHtml(item.saleType || 'Yard/Garage Sale')}
      </div>
      ${snippet ? `<div style="margin-top:7px;font-size:12.5px;color:#94a3b8;line-height:1.45;">${escapeHtml(snippet)}</div>` : ''}
      <div style="margin-top:10px;font-size:12.5px;">
        <a href="${escapeHtml(item.mapsUrl)}" style="background:#2563eb;color:#ffffff;padding:5px 10px;border-radius:5px;text-decoration:none;font-weight:600;margin-right:10px;display:inline-block;">🗺️ Navigate (Tolls OK)</a>
        ${sourceLinks}
      </div>
    </div>`;
}

function sendViaAgentMail({ apiKey, inboxId, to, subject, html, text }) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      to: [to],
      subject,
      html,
      text
    });
    const req = https.request({
      hostname: 'api.agentmail.to',
      port: 443,
      path: `/v0/inboxes/${encodeURIComponent(inboxId)}/messages/send`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(JSON.parse(body)); } catch { resolve({ raw: body }); }
        } else {
          reject(new Error(`AgentMail HTTP ${res.statusCode}: ${body}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function loadAgentMailCreds() {
  const envFile = config.agentmailEnvPath;
  if (!fs.existsSync(envFile)) {
    throw new Error(`AgentMail .env not found at ${envFile}`);
  }
  let apiKey = '';
  let inboxId = config.agentmailPreferredInbox || '';
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const mKey = line.match(/^AGENTMAIL_API_KEY=(.*)/);
    const mInb = line.match(/^AGENTMAIL_INBOX_ID=(.*)/);
    if (mKey) apiKey = mKey[1].trim();
    if (mInb && !inboxId) inboxId = mInb[1].trim();
  }
  if (!apiKey || !inboxId) throw new Error('Missing AGENTMAIL_API_KEY or AGENTMAIL_INBOX_ID');
  return { apiKey, inboxId };
}

async function main() {
  const nowEtDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

  const prettyDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(new Date());

  const publicFile = path.join(DATA_DIR, 'public_listings.json');
  const browserFile = path.join(DATA_DIR, 'browser_listings.json');

  const publicData = fs.existsSync(publicFile)
    ? JSON.parse(fs.readFileSync(publicFile, 'utf8'))
    : { listings: [] };

  let browserListings = [];
  let browserSourcesChecked = [];
  if (fs.existsSync(browserFile)) {
    try {
      const bData = JSON.parse(fs.readFileSync(browserFile, 'utf8'));
      const bDate = (bData.fetchedDateEt || bData.fetchedAt || '').slice(0, 10);
      if (bDate === nowEtDate || args.includes('--include-cached-browser')) {
        browserListings = bData.listings || [];
        browserSourcesChecked = bData.sourcesChecked || ['Facebook Marketplace', 'Orlando Craigslist'];
      }
    } catch (e) {
      console.warn(`Warning reading browser_listings.json: ${e.message}`);
    }
  }

  const combinedRaw = [...(publicData.listings || []), ...browserListings];
  const deduped = deduplicateListings(combinedRaw);
  console.log(`[Sleuth] Combined ${combinedRaw.length} raw -> ${deduped.length} unique listings.`);

  // Resolve coordinates & pre-filter to <= 42 miles straight-line
  const rawCandidates = [];
  for (const item of deduped) {
    const geo = await resolveCoordinates(item);
    if (!geo) continue;
    const straightMiles = haversineMiles(HOME.lat, HOME.lon, geo.lat, geo.lon);
    if (straightMiles > 42) continue;
    rawCandidates.push({
      ...item,
      lat: geo.lat,
      lon: geo.lon,
      coordPrecision: geo.precision,
      straightMiles: Math.round(straightMiles * 10) / 10,
      score: scoreItem(item)
    });
  }
  saveGeocodeCache();
  const candidates = deduplicateByGps(rawCandidates);
  console.log(`[Sleuth] ${candidates.length} true unique metro candidates within 42 miles.`);

  // Compute OSRM drive times (toll roads enabled)
  const { homeMinutes, legMatrix } = await computeOsrmMatrix(candidates);
  candidates.forEach((c, idx) => {
    c.driveMinutes = homeMinutes[idx];
    c.matrixIdx = idx;
    c.mapsUrl = buildMapsStopLink(c);
  });

  const maxClose = config.driveRules.singleStopMaxMinutes + 0.5; // 20.5m
  const maxFar = config.driveRules.multiStopMaxMinutes + 0.5;    // 35.5m
  const maxLeg = config.driveRules.clusterMaxLegMinutes;         // 10m between stops

  const within35 = candidates.filter((c) => c.driveMinutes <= maxFar);
  const tcgAlerts = within35
    .filter((c) => c.score.isTcgHit)
    .sort((a, b) => a.driveMinutes - b.driveMinutes);

  const zone1 = within35
    .filter((c) => c.driveMinutes <= maxClose)
    .sort((a, b) => (b.score.priorityScore - a.score.priorityScore) || (a.driveMinutes - b.driveMinutes));

  const zone2Raw = within35.filter((c) => c.driveMinutes > maxClose);

  // Connected-components clustering for Zone 2 stops (edge if pairwise leg <= 10 min OR close to a Zone 1 border stop)
  const visited = new Set();
  const qualifyingClusters = [];
  let droppedSoloFarCount = 0;

  for (let i = 0; i < zone2Raw.length; i++) {
    if (visited.has(i)) continue;
    const comp = [];
    const queue = [i];
    visited.add(i);
    while (queue.length > 0) {
      const currIdx = queue.shift();
      const curr = zone2Raw[currIdx];
      comp.push(curr);
      for (let j = 0; j < zone2Raw.length; j++) {
        if (visited.has(j)) continue;
        const other = zone2Raw[j];
        const leg = legMatrix[curr.matrixIdx][other.matrixIdx];
        if (leg <= maxLeg) {
          visited.add(j);
          queue.push(j);
        }
      }
    }

    // Order stops within cluster starting nearest to home, then nearest neighbor
    comp.sort((a, b) => a.driveMinutes - b.driveMinutes);
    const hasCommunity = comp.some((s) => s.score.isCommunity);
    const hasTcg = comp.some((s) => s.score.isTcgHit);

    if (comp.length >= config.driveRules.minStopsForFarZone || hasCommunity || hasTcg) {
      // Name cluster by dominant city/ZIP
      const cities = [...new Set(comp.map((s) => s.city || s.zip || 'Orlando Metro').filter(Boolean))];
      const avgDrive = Math.round(comp.reduce((acc, s) => acc + s.driveMinutes, 0) / comp.length);
      const clusterScore = comp.reduce((acc, s) => acc + s.score.priorityScore, 0) + comp.length * 40;
      qualifyingClusters.push({
        areaLabel: cities.slice(0, 2).join(' / '),
        stopCount: comp.length,
        hasCommunity,
        hasTcg,
        minDrive: Math.min(...comp.map((s) => s.driveMinutes)),
        maxDrive: Math.max(...comp.map((s) => s.driveMinutes)),
        avgDrive,
        clusterScore,
        routeUrl: buildMapsClusterLink(comp),
        stops: comp
      });
    } else {
      droppedSoloFarCount += comp.length;
    }
  }

  qualifyingClusters.sort((a, b) => (b.clusterScore - a.clusterScore) || (a.minDrive - b.minDrive));

  // Build Zone 1 top multi-stop route (top 6 close stops)
  const zone1TopRoute = zone1.length >= 2 ? buildMapsClusterLink(zone1.slice(0, 6)) : null;

  const subject = tcgAlerts.length > 0
    ? `🔥 [TCG ALERT] Garage Sale Sleuth (${prettyDay}): ${tcgAlerts.length} Card Hit${tcgAlerts.length > 1 ? 's' : ''} + ${zone1.length} Close Stops & ${qualifyingClusters.length} Clusters`
    : `🗺️ Garage Sale Sleuth (${prettyDay}): ${zone1.length} Close Stops (≤20m) + ${qualifyingClusters.length} Multi-Stop Clusters`;

  // Build Markdown / Plain-Text Report
  const mdLines = [
    `# Garage Sale Sleuth — ${prettyDay}`,
    `**Home Base:** ${config.homeAddress} (SR-408 & SR-417 Toll Routes Enabled)`,
    `**Targets:** #1 Trading Cards (Pokemon/Yu-Gi-Oh!/TCG) | #2 Tools | #3 Furniture & Baby Clothes`,
    `**Summary:** ${tcgAlerts.length} TCG Hits | ${zone1.length} Close Sales (≤20 min) | ${qualifyingClusters.length} Multi-Stop/Community Clusters (21–35 min) | (${droppedSoloFarCount} isolated 21–35m single stops skipped)`,
    ''
  ];

  if (tcgAlerts.length > 0) {
    mdLines.push(`## 🔥 #1 PRIORITY: TRADING CARD HITS (${tcgAlerts.length})`);
    for (const s of tcgAlerts) {
      mdLines.push(`- **${s.title}** (${s.driveMinutes} min) — ${buildTagText(s)}`);
      mdLines.push(`  - Address: ${formatAddressDisplay(s)} | Dates: ${s.dateLabel || 'This Weekend'}`);
      if (s.description) mdLines.push(`  - Info: ${s.description.slice(0, 240)}`);
      mdLines.push(`  - Maps: ${s.mapsUrl}`);
      if (s.urls[0]) mdLines.push(`  - Listing (${s.urls[0].source}): ${s.urls[0].url}`);
    }
    mdLines.push('');
  } else {
    mdLines.push(`## 🃏 Trading Card Scan`);
    mdLines.push(`No listings explicitly typed "Pokemon / Yu-Gi-Oh / Trading Cards" today — check the 🎯 Hobby/Collectibles/Family stops below and ask at the driveway!`);
    mdLines.push('');
  }

  mdLines.push(`## 📍 ZONE 1: Within 20 Mins (${zone1.length} Stops)`);
  if (zone1TopRoute) mdLines.push(`**Top Close Stops Multi-Route:** ${zone1TopRoute}\n`);
  if (zone1.length === 0) {
    mdLines.push(`- No verified sales within 20 mins right now.`);
  } else {
    for (const s of zone1) {
      mdLines.push(`- **[${s.driveMinutes} min] ${s.title}** ${buildTagText(s)}`);
      mdLines.push(`  - Address: ${formatAddressDisplay(s)} | ${s.dateLabel || 'This Weekend'} (${s.saleType})`);
      if (s.description) mdLines.push(`  - Notes: ${s.description.slice(0, 200)}`);
      mdLines.push(`  - Maps: ${s.mapsUrl}${s.urls[0] ? ` | Source (${s.urls[0].source}): ${s.urls[0].url}` : ''}`);
    }
  }
  mdLines.push('');

  mdLines.push(`## 🚗 ZONE 2: 21–35 Min Multi-Stop Clusters & Community Sales (${qualifyingClusters.length})`);
  if (qualifyingClusters.length === 0) {
    mdLines.push(`- No 2+ stop clusters or community sales in the 21–35 min ring today.`);
  } else {
    for (const cl of qualifyingClusters) {
      const reason = cl.stopCount >= 2 ? `${cl.stopCount} clustered stops` : cl.hasCommunity ? 'Community/Multi-Family Sale' : '#1 Priority TCG Hit';
      mdLines.push(`### Cluster: ${cl.areaLabel} (${reason} | ${cl.minDrive}–${cl.maxDrive} min from home)`);
      mdLines.push(`- **Full Cluster Route Link:** ${cl.routeUrl}`);
      for (const s of cl.stops) {
        mdLines.push(`  - **[${s.driveMinutes} min] ${s.title}** ${buildTagText(s)} — ${formatAddressDisplay(s)} (${s.dateLabel || 'Weekend'})`);
        if (s.description) mdLines.push(`    - ${s.description.slice(0, 180)}`);
        mdLines.push(`    - Maps: ${s.mapsUrl}${s.urls[0] ? ` | ${s.urls[0].source}: ${s.urls[0].url}` : ''}`);
      }
      mdLines.push('');
    }
  }

  const allSourcesChecked = [
    'EstateSales.NET (32825)',
    'YardSaleSearch / EstateSales.org',
    'GSALR (Orlando/Oviedo/Winter Park)',
    'GarageSaleFinder',
    'YardSales.net',
    ...browserSourcesChecked
  ];
  mdLines.push(`---`);
  mdLines.push(`Sources scanned: ${allSourcesChecked.join(', ')}`);

  const markdownReport = mdLines.join('\n');
  const reportPath = path.join(REPORTS_DIR, `garage-sales-${nowEtDate}.md`);
  fs.writeFileSync(reportPath, markdownReport, 'utf8');

  // Build Mobile-Ready HTML Email
  const tcgSectionHtml = tcgAlerts.length > 0
    ? `<div style="background:#450a0a;border:2px solid #ef4444;border-radius:10px;padding:16px;margin-bottom:24px;">
         <h3 style="margin:0 0 12px 0;color:#fca5a5;font-size:17px;">🔥 #1 PRIORITY: TRADING CARD HITS (${tcgAlerts.length})</h3>
         ${tcgAlerts.map(renderStopHtml).join('')}
       </div>`
    : `<div style="background:#1e293b;border:1px dashed #475569;border-radius:8px;padding:12px 15px;margin-bottom:22px;font-size:13px;color:#cbd5e1;">
         🃏 <strong>Trading Card Scan:</strong> No listings explicitly typed Pokémon / Yu-Gi-Oh! / Trading Cards today — look for the <strong style="color:#fcd34d;">🎯 Hobby/Collectibles</strong> badges below to ask at the driveway!
       </div>`;

  const zone1Html = zone1.length > 0
    ? `${zone1TopRoute ? `<div style="margin-bottom:12px;"><a href="${escapeHtml(zone1TopRoute)}" style="background:#0ea5e9;color:#0f172a;padding:7px 14px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;display:inline-block;">🗺️ Open Top Close-Stops Loop in Google Maps</a></div>` : ''}
       ${zone1.map(renderStopHtml).join('')}`
    : `<p style="color:#94a3b8;font-size:13.5px;">No verified sales within 20 minutes right now.</p>`;

  const zone2Html = qualifyingClusters.length > 0
    ? qualifyingClusters.map((cl) => {
        const badge = cl.stopCount >= 2 ? `${cl.stopCount} Stops Clustered ≤10m Apart` : cl.hasCommunity ? 'Community / Multi-Family Sale' : '#1 TCG Exception';
        return `
          <div style="background:#0f172a;border:1px solid #334155;border-radius:10px;padding:15px;margin-bottom:18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
              <div>
                <div style="font-size:16px;font-weight:700;color:#38bdf8;">🚗 ${escapeHtml(cl.areaLabel)} Corridor</div>
                <div style="font-size:12px;color:#94a3b8;">${escapeHtml(badge)} &middot; ${cl.minDrive}–${cl.maxDrive} min via Tolls</div>
              </div>
              <a href="${escapeHtml(cl.routeUrl)}" style="background:#10b981;color:#052e16;padding:6px 12px;border-radius:6px;text-decoration:none;font-weight:700;font-size:12.5px;">🗺️ Drive Whole Cluster</a>
            </div>
            ${cl.stops.map(renderStopHtml).join('')}
          </div>`;
      }).join('')
    : `<p style="color:#94a3b8;font-size:13.5px;">No 2+ stop clusters or community sales in the 21–35 minute zone today.</p>`;

  const htmlEmail = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:16px;background-color:#0b0f19;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <div style="max-width:660px;margin:0 auto;background-color:#111827;border:1px solid #1f2937;border-radius:12px;padding:22px;">
    <div style="border-bottom:2px solid #38bdf8;padding-bottom:12px;margin-bottom:18px;">
      <div style="font-size:11px;font-weight:700;color:#38bdf8;text-transform:uppercase;letter-spacing:0.8px;">Thu / Fri / Sat 7:30 AM Drop &middot; 32825 East Orlando</div>
      <h2 style="margin:6px 0 4px 0;color:#f8fafc;font-size:21px;">🕵️‍♂️ Garage Sale Sleuth — ${escapeHtml(prettyDay)}</h2>
      <div style="font-size:12.5px;color:#94a3b8;">
        From <strong>10134 Willow Grove Ct</strong> (SR-408 / SR-417 Tolls ON) &middot;
        <strong>${zone1.length}</strong> stops ≤20m &middot;
        <strong>${qualifyingClusters.length}</strong> multi-stop clusters (21–35m)
      </div>
    </div>

    ${tcgSectionHtml}

    <h3 style="color:#38bdf8;font-size:17px;border-bottom:1px solid #1f2937;padding-bottom:6px;margin-top:24px;">📍 Zone 1: Quick Hits (≤ 20 Mins — ${zone1.length} Stops)</h3>
    ${zone1Html}

    <h3 style="color:#a78bfa;font-size:17px;border-bottom:1px solid #1f2937;padding-bottom:6px;margin-top:28px;">🚗 Zone 2: Worth-the-Drive Clusters & Community Sales (21–35 Mins — ${qualifyingClusters.length})</h3>
    ${zone2Html}

    <div style="margin-top:24px;padding-top:14px;border-top:1px solid #1f2937;font-size:11.5px;color:#64748b;line-height:1.5;">
      <strong>Filtered out:</strong> ${droppedSoloFarCount} isolated single-stop sales in the 21–35 min zone (requires 2+ stops within 10 mins, a community sale, or a #1 TCG hit).<br/>
      <strong>Sources scanned:</strong> ${escapeHtml(allSourcesChecked.join(', '))}.
    </div>
  </div>
</body>
</html>`;

  const summaryJson = {
    generatedAt: new Date().toISOString(),
    dateEt: nowEtDate,
    subject,
    reportPath,
    counts: {
      rawCombined: combinedRaw.length,
      uniqueDeduped: deduped.length,
      within35Min: within35.length,
      tcgAlerts: tcgAlerts.length,
      zone1Close: zone1.length,
      zone2Clusters: qualifyingClusters.length,
      zone2StopsTotal: qualifyingClusters.reduce((a, c) => a + c.stopCount, 0),
      droppedSoloFarCount
    },
    sourcesChecked: allSourcesChecked
  };
  fs.writeFileSync(path.join(DATA_DIR, 'latest_report.json'), JSON.stringify(summaryJson, null, 2));

  // Export structured dashboard dataset for the interactive map UI
  const dashboardListings = candidates
    .slice()
    .sort((a, b) => a.driveMinutes - b.driveMinutes)
    .map((c, idx) => {
      const idSource = `${c.street || ''}|${c.city || ''}|${c.title || ''}|${c.lat?.toFixed(4)}|${c.lon?.toFixed(4)}`;
      let hash = 0;
      for (let i = 0; i < idSource.length; i++) {
        hash = ((hash << 5) - hash + idSource.charCodeAt(i)) | 0;
      }
      const id = `sale_${Math.abs(hash).toString(36)}_${idx}`;
      // Extract time hints from description/dateLabel if present
      const timeMatch = `${c.dateLabel || ''} ${c.description || ''}`.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:-|–|to)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
      return {
        id,
        title: c.title || 'Garage Sale',
        saleType: c.saleType || 'Garage/Yard Sale',
        street: c.street || '',
        city: c.city || 'Orlando',
        state: c.state || 'FL',
        zip: c.zip || '',
        addressDisplay: formatAddressDisplay(c),
        lat: c.lat,
        lon: c.lon,
        coordPrecision: c.coordPrecision,
        driveMinutes: c.driveMinutes,
        straightMiles: c.straightMiles,
        startDate: c.startDate || '',
        endDate: c.endDate || '',
        dateLabel: c.dateLabel || 'This Weekend',
        times: timeMatch ? timeMatch[1] : '',
        description: c.description || '',
        photos: c.photos || [],
        sources: c.sources || [],
        urls: c.urls || [],
        mapsUrl: c.mapsUrl,
        score: c.score
      };
    });

  fs.writeFileSync(
    path.join(DATA_DIR, 'dashboard_data.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      dateEt: nowEtDate,
      prettyDay,
      home: {
        address: config.homeAddress,
        lat: HOME.lat,
        lon: HOME.lon
      },
      counts: summaryJson.counts,
      sourcesChecked: allSourcesChecked,
      listings: dashboardListings
    }, null, 2)
  );

  console.log(`[Sleuth] Report written to ${reportPath}`);
  console.log(`[Sleuth] Counts:`, summaryJson.counts);

  if (DRY_RUN) {
    console.log(`[Sleuth] --dry-run set; skipping AgentMail send to ${config.recipientEmail}.`);
    console.log(`[Sleuth] Subject preview: ${subject}`);
    return;
  }

  const { apiKey, inboxId } = loadAgentMailCreds();
  console.log(`[Sleuth] Sending email via AgentMail (${inboxId}) -> ${config.recipientEmail}...`);
  const resp = await sendViaAgentMail({
    apiKey,
    inboxId,
    to: config.recipientEmail,
    subject,
    html: htmlEmail,
    text: markdownReport
  });
  console.log(`[Sleuth] Email sent! Message ID: ${resp.message_id || JSON.stringify(resp)}`);
}

main().catch((err) => {
  console.error('Fatal error in curate_and_email:', err);
  process.exit(1);
});
