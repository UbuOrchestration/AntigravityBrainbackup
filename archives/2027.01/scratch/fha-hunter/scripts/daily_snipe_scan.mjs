#!/usr/bin/env node
/**
 * Daily 9AM FHA Assumption Scanner — Dual Running Lists ("Snipe List" + "Broad Net")
 * Coverage: Core Orlando Metro (Orange, Seminole, Lake) + Winter Haven (Polk County).
 * - Snipe List: Strict single-income snipe criteria (2-3bd, 2-3ba, 1500-2100 SF, HOA <= $350,
 *   Principal <= $350k, Conservative FMV <= $355k, Gap @ Conservative FMV <= $40k).
 * - Broad Net: Broader net (2-4bd, 2-3.5ba, 1350-2350 SF, HOA <= $400, Principal <= $415k)
 *   for listings where Remaining Principal is close to Conservative FMV (Gap <= $45k, or <= $55k
 *   for low-rate <=4.5% uME/MLS assumables) OR any listing explicitly advertising "FHA Assumable" in MLS!
 * - uME Integration: Cross-references UMeProjects FL Assumable Index by both MLS ID and normalized
 *   city+street key, preserves umeUrl for one-click inspection, and prioritizes uME-indexed listings.
 */

import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ROOT = 'C:/Users/Ubu/.gemini/antigravity/scratch/fha-hunter';
const PROPS_PATH = path.join(ROOT, 'data', 'properties.json');
const DISMISSED_PATH = path.join(ROOT, 'data', 'dismissed.json');
const REPORTS_DIR = path.join(ROOT, 'reports');
const { computePropertyMetrics } = require(path.join(ROOT, 'scripts', 'finance.js'));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const TODAY = new Date().toISOString().slice(0, 10);

const TARGET_ZIPS = [
  ['Winter Park', '32789', 13782], ['Winter Park', '32792', 13785], ['Winter Park / Audubon', '32803', 13794],
  ['College Park', '32804', 13795], ['Baldwin Park', '32814', 13804], ['Maitland', '32751', 13754],
  ['Alafaya', '32828', 13817], ['Alafaya', '32826', 13815], ['Alafaya', '32825', 13814],
  ['East Orlando / UCF', '32817', 13807], ['NE Orlando / Azalea Park', '32807', 13798], ['Conway / Lee Vista', '32829', 13818],
  ['Conway', '32806', 13797], ['Belle Isle', '32812', 13803],
  ['Sanford', '32771', 13768], ['Sanford', '32773', 13770], ['DeBary', '32713', 13727],
  ['Winter Garden', '34787', 14744], ['Windermere', '34786', 14743], ['Oakland / Winter Garden', '34760', 14732],
  ['Ocoee', '34761', 14733], ['Dr. Phillips', '32819', 13809], ['Dr. Phillips / Windermere', '32836', 13825],
  ['Oviedo', '32765', 13764], ['Oviedo', '32766', 13765], ['Winter Springs', '32708', 13723],
  ['Clermont', '34711', 14706], ['Clermont', '34714', 14709], ['Minneola', '34715', 14710],
  ['Lake Mary', '32746', 13751], ['Longwood', '32750', 13753], ['Longwood', '32779', 13776],
  ['Casselberry', '32707', 13722], ['Altamonte Springs', '32714', 13728], ['Altamonte Springs', '32701', 13717],
  ['Lake Nona', '32832', 13821], ['Lake Nona', '32827', 13816], ['Lake Nona', '32824', 13813],
  ['Hunters Creek', '32837', 13826],
  ['Winter Haven', '33880', 14446], ['Winter Haven', '33881', 14447], ['Winter Haven', '33884', 14450]
];

const ALLOWED_ZIPS = new Set(TARGET_ZIPS.map(z => z[1]));
const SEMINOLE_ZIPS = new Set(['32701','32707','32708','32714','32746','32750','32765','32766','32771','32773','32779','32792']);
const VOLUSIA_ZIPS = new Set(['32713']);
const LAKE_ZIPS = new Set(['34711','34714','34715']);
const POLK_ZIPS = new Set(['33880','33881','33884']);

const CORP_RE = /\b(LLC|L\.L\.C|INC|CORP|TRUST|TR\b|LP\b|LLP|LTD|HOMES|BUILDER|PROPERTIES|INVESTMENT|CAPITAL|HOLDINGS|PARTNERS|REALTY|ENTERPRISE|ASSOCIATION|HOA|BANK|MORTGAGE|ESTATE\s+OF|OPENDOOR|OFFERPAD|INVITATION|PROGRESS|TRICON|AMH|LENNAR|DR\s+HORTON|PULTE|MERITAGE|KB\s+HOME|TAYLOR\s+MORRISON|TOLL\s+BROTHERS|MATTAMY|ASHTON|RYAN\s+HOMES|CENTEX|STARLIGHT|DREAM\s+FINDERS|LANDSEA|REVOCABLE|LIVING\s+TR|FAMILY\s+TR)\b/i;
const CONFIRMED_FHA_RE = /(?:fha[^.]{0,60}assum(?:e|ing|e?able|ption)|assum(?:e|ing|e?able|ption)[^.]{0,60}fha)/i;
const VA_ONLY_RE = /\b(?:VA\s*(?:only|loan|assum(?:e?able|ption)|mortgage)|assum(?:e?able|ption)\s+VA\b)/i;
const SOLAR_ASSUM_RE = /\bsolar[^.!?\n]{0,65}assum|\bassum[^.!?\n]{0,65}solar\b/i;

const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const hnum = s => (String(s || '').trim().match(/^(\d+)/) || ['', ''])[1];
const epochIso = ms => (ms && typeof ms === 'number' && !isNaN(new Date(ms))) ? new Date(ms).toISOString().slice(0, 10) : null;

const STREET_SUFFIX_RE = /\b(STREET|ST|DRIVE|DR|LANE|LN|COURT|CT|CIRCLE|CIR|BOULEVARD|BLVD|AVENUE|AVE|ROAD|RD|TERRACE|TER|PLACE|PL|TRAIL|TRL|PARKWAY|PKWY|WAY|LOOP|POINT|PT|RUN|COVE|CV|NORTH|SOUTH|EAST|WEST|NE|NW|SE|SW|N|S|E|W)\b/gi;
function normUmeAddrKey(cityRaw, streetRaw) {
  const cityKey = String(cityRaw || '').toLowerCase().replace(/-fl$/i, '').replace(/[^a-z0-9]/g, '');
  const s = String(streetRaw || '').toUpperCase().replace(/-/g, ' ');
  const num = (s.trim().match(/^(\d+)/) || ['', ''])[1];
  const rest = s.replace(/^\s*\d+\s*/, '').replace(STREET_SUFFIX_RE, ' ').replace(/[^A-Z0-9]/g, '').toLowerCase();
  if (!cityKey || !num || !rest) return '';
  return `${cityKey}:${num}:${rest}`;
}

function isMortgageAssumableRemarks(remarks) {
  if (!remarks) return false;
  if (CONFIRMED_FHA_RE.test(remarks)) return true;
  if (!/\bassum(?:e?able|ption|e\s+the\s+(?:current|existing)\s+(?:mortgage|loan))\b/i.test(remarks)) return false;
  // Ignore solar-panel-only lease/loan assumption remarks unless mortgage/FHA is also explicitly assumable
  const stripped = remarks.replace(/[^.!?\n]*\bsolar\b[^.!?\n]*/gi, ' ');
  return /\bassum(?:e?able|ption|e\s+the\s+(?:current|existing)\s+(?:mortgage|loan))\b/i.test(stripped);
}

function extractAssumableTerms(remarks, isAssumableContext) {
  if (!remarks) return { rate: undefined, balance: undefined };
  let rate;
  const m1 = remarks.match(/(?:fha|assum(?:e?able|ption)|current\s+mortgage|existing\s+(?:loan|mortgage))[^.!?\n]{0,75}?(?:@|at|of|with|around|about|~)\s*(?:about\s+|approx\.?\s*)?([2-6](?:\.\d{1,3})?)\s*(?:%|percent|\s+interest\s+rate\b)/i);
  const m2 = remarks.match(/([2-6]\.\d{1,3})\s*%\s*(?:fha|assum(?:e?able|ption)|interest\s+rate|fixed\s+rate|mortgage|loan)/i);
  const m3 = isAssumableContext ? remarks.match(/\b([2-6](?:\.\d{1,3})?)\s*(?:%\s*)?interest\s+rate\b/i) : null;
  const rRaw = m1?.[1] || m2?.[1] || m3?.[1];
  if (rRaw) {
    const parsed = parseFloat(rRaw);
    if (parsed >= 2.0 && parsed <= 7.0) rate = parsed;
  }

  let balance;
  const b1 = remarks.match(/(?:loan\s*balance|remaining\s*(?:loan\s*)?balance|assum(?:e?able)?\s*(?:loan\s*)?balance|mortgage\s*balance|current\s*balance|approx(?:imate)?\.?\s*(?:loan\s*)?balance)[^$\d.!?\n]{0,30}\$([1-4]\d{2},\d{3})/i);
  if (b1?.[1]) {
    const bVal = parseInt(b1[1].replace(/,/g, ''), 10);
    if (bVal >= 100000 && bVal <= 460000) balance = bVal;
  }
  return { rate, balance };
}

async function main() {
  const existing = JSON.parse(fs.readFileSync(PROPS_PATH, 'utf8'));
  const dismissed = fs.existsSync(DISMISSED_PATH) ? JSON.parse(fs.readFileSync(DISMISSED_PATH, 'utf8')) : [];
  const existingAddrs = new Set([
    ...existing.map(p => norm(p.address)),
    ...dismissed.map(norm),
    '10134 WILLOW GROVE CT'
  ]);

  console.log(`[${TODAY}] Starting Dual-List FHA Scan (Core Orlando + Winter Haven; tracking ${existing.length} homes)...`);

  // 1. Load uME (UMeProjects) FL verified assumable index (by MLS ID + normalized City/Address)
  const umeByMls = new Map(), umeByAddr = new Map();
  try {
    const smTxt = await (await fetch('https://www.umeprojects.com/sitemap/states/FL/listing.xml', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })).text();
    for (const m of smTxt.matchAll(/<loc>([^<]+)<\/loc>/gi)) {
      const u = m[1];
      const mm = u.match(/--([A-Z0-9]+)$/i);
      if (mm) umeByMls.set(mm[1].toUpperCase(), u);
      const parts = u.split('/homes/')[1]?.split('/');
      if (parts && parts.length >= 2) {
        const cityFolder = parts[0];
        const streetSlug = parts[1].split('--')[0];
        const aKey = normUmeAddrKey(cityFolder, streetSlug);
        if (aKey) umeByAddr.set(aKey, u);
      }
    }
    console.log(`Loaded ${umeByMls.size} uME (UMeProjects) FL verified assumable listings.`);
  } catch (e) {
    console.log('Warning: uME sitemap unavailable:', e.message);
  }

  // Backfill umeUrl onto existing tracked properties if matched by MLS ID (purely additive, alters no existing fields)
  let backfilledUme = 0;
  for (const p of existing) {
    if (!p.umeUrl && p.mlsId && umeByMls.has(String(p.mlsId).toUpperCase())) {
      p.umeUrl = umeByMls.get(String(p.mlsId).toUpperCase());
      backfilledUme++;
    }
  }

  // 2. Sweep Redfin GIS across 40 clean Core Orlando + Winter Haven ZIP entries
  const seen = new Map();
  for (let i = 0; i < TARGET_ZIPS.length; i += 8) {
    await Promise.all(TARGET_ZIPS.slice(i, i + 8).map(async ([area, zip, rid]) => {
      const url = `https://www.redfin.com/stingray/api/gis?al=1&region_id=${rid}&region_type=2&num_homes=350&status=9&uipt=1,2,3&v=8`;
      try {
        const txt = await (await fetch(url, { headers: { 'User-Agent': UA, 'Referer': 'https://www.redfin.com/' }, signal: AbortSignal.timeout(10000) })).text();
        if (!txt.startsWith('{}&&')) return;
        for (const h of (JSON.parse(txt.slice(4))?.payload?.homes || [])) {
          const street = h.streetLine?.value?.trim();
          const city = h.city?.trim() || area;
          const hZip = String(h.zip || zip).trim();
          const price = h.price?.value, beds = h.beds, baths = h.baths, sqft = h.sqFt?.value;
          const hoa = h.hoa?.value ?? 0, dom = h.dom?.value ?? 0, mlsId = h.mlsId?.value?.trim() || '';
          const remarks = h.listingRemarks || '';
          if (!street || !price || !sqft || !ALLOWED_ZIPS.has(hZip)) continue;
          if (existingAddrs.has(norm(street))) continue;
          const subdiv = h.location?.value || '';
          if (/short\s*sale|auction|foreclosure|bank\s*owned|55\+|senior\s*living|age\s*restricted|active\s*adult|mobile\s*home|manufactured|cash\s*only|investor\s*only|opendoor/i.test(remarks)) continue;
          if (/vienna\s*square|lake\s*ashton|traditions\s*at\s*lake\s*ruby|four\s*seasons|sweetwater\s*golf|swiss\s*golf|polo\s*park|parkland\s*village/i.test(`${remarks} ${subdiv}`)) continue;

          const isConfirmedFhaMls = CONFIRMED_FHA_RE.test(remarks);
          const isMlsMortgageAssumable = isMortgageAssumableRemarks(remarks);
          if (VA_ONLY_RE.test(remarks) && !isConfirmedFhaMls) continue;

          const umeUrl = (mlsId && umeByMls.get(mlsId.toUpperCase()))
            || umeByAddr.get(normUmeAddrKey(city, street))
            || umeByAddr.get(normUmeAddrKey(area, street))
            || null;

          // Broad Net outer bounds (explicit Confirmed FHA Assumable MLS gets slightly wider ceiling up to $465k)
          const maxP = isConfirmedFhaMls ? 465000 : 425000;
          if (beds < 2 || beds > 4 || baths < 2 || baths > 3.5 || sqft < 1350 || sqft > 2350 || hoa > 400) continue;
          if (price > maxP || price < 195000) continue;

          const key = norm(street);
          if (!seen.has(key)) {
            seen.set(key, {
              area, address: street, city, zip: hZip, askingPrice: price, beds, baths, sqft,
              yearBuilt: h.yearBuilt?.value || null, hoaMonthly: hoa, dom, mlsId,
              propertyType: h.propertyType === 13 ? 'Townhome' : (h.propertyType === 3 ? 'Condo' : 'Single Family'),
              listingUrl: 'https://www.redfin.com' + h.url,
              photoUrl: mlsId ? `https://ssl.cdn-redfin.com/photo/118/mbphoto/${mlsId.slice(-3)}/genMid.${mlsId}_0.jpg` : null,
              lat: h.latLong?.value?.latitude, lng: h.latLong?.value?.longitude, remarks, umeUrl,
              isConfirmedFhaMls, isMlsMortgageAssumable,
              rfSoldDate: epochIso(h.soldDate),
              rfAgentName: h.listingAgent?.name?.trim() || '',
              waterfront: /\b(waterfront|lakefront|pond\s*view|water\s*view)\b/i.test(remarks),
              garageSpaces: (typeof h.skGarageSpaces === 'number' && h.skGarageSpaces >= 0)
                ? h.skGarageSpaces
                : (/\b2[\s-]?car\s*garage|two[\s-]?car\s*garage/i.test(remarks) ? 2 : (/\b1[\s-]?car\s*garage|one[\s-]?car\s*garage/i.test(remarks) ? 1 : null))
            });
          }
        }
      } catch {}
    }));
  }

  const fresh = [...seen.values()];
  const umeHits = fresh.filter(c => c.umeUrl);
  console.log(`Found ${fresh.length} untracked active listings in Broad Net bounds (${umeHits.length} matched in uME Assumable Index).`);

  // 3. Probe uME HTML gently if publicly readable; immediately stop if Vercel Security Checkpoint is active
  if (umeHits.length > 0) {
    let checkpointActive = false;
    try {
      const probeRes = await fetch(umeHits[0].umeUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) });
      const probeHtml = await probeRes.text();
      if (probeRes.status !== 200 || /Vercel Security Checkpoint/i.test(probeHtml)) {
        checkpointActive = true;
        console.log('uME individual HTML pages behind Vercel Security Checkpoint — relying on uME sitemap index + MLS + County GIS.');
      }
    } catch {
      checkpointActive = true;
    }

    if (!checkpointActive) {
      for (let i = 0; i < umeHits.length; i += 8) {
        await Promise.all(umeHits.slice(i, i + 8).map(async c => {
          try {
            const res = await fetch(c.umeUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
            if (res.status !== 200) return;
            const html = await res.text();
            if (/Vercel Security Checkpoint/i.test(html)) return;
            const txt = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
            const loanTypeM = html.match(/"loan_?type"\s*:\s*"([^"]+)"/i);
            const isVA = /\bVA\s*(?:loan|assumable|mortgage|rate)\b/i.test(txt) || html.includes('"loanType":"VA"');
            const isFHA = /\bFHA\s*(?:loan|assumable|mortgage|rate)\b/i.test(txt) || html.includes('"loanType":"FHA"');
            const rateM = html.match(/"interest_?rate"\s*:\s*([0-9.]+)/i) || txt.match(/([1-7]\.\d{1,3})\s*%\s*(?:FHA|VA|assumable|fixed)/i);
            const balM = html.match(/"(?:loan_?balance|remaining_?balance|current_?balance|balance)"\s*:\s*([0-9.]+)/i) || txt.match(/(?:balance|remaining\s*principal)[^$]{0,30}\$([0-9,]{5,9})/i);
            c.ume = {
              loanType: loanTypeM ? loanTypeM[1].toUpperCase() : (isVA && !isFHA ? 'VA' : (isFHA ? 'FHA' : 'INDEXED')),
              rate: rateM ? parseFloat(rateM[1]) : null,
              balance: balM ? Math.round(parseFloat(String(balM[1]).replace(/,/g, ''))) : null
            };
          } catch {}
        }));
      }
    } else {
      for (const c of umeHits) c.ume = { loanType: 'INDEXED', rate: null, balance: null };
    }
  }

  const nonVa = fresh.filter(c => c.ume?.loanType !== 'VA');

  // 4. Audit deeds cleanly by county (Orange, Lake, Seminole, Polk/Winter Haven)
  const preShortlist = [];
  const auditOne = async (c) => {
    let deed = null;
    const num = hnum(c.address), word = norm(c.address).split(' ')[1] || '';
    const hasAssumableSignal = Boolean(c.isConfirmedFhaMls || c.isMlsMortgageAssumable || c.umeUrl);

    if (POLK_ZIPS.has(c.zip)) {
      try {
        const d = 0.00055;
        const p = new URLSearchParams({
          where: '1=1',
          geometry: `${c.lng - d},${c.lat - d},${c.lng + d},${c.lat + d}`,
          geometryType: 'esriGeometryEnvelope',
          inSR: '4326',
          spatialRel: 'esriSpatialRelIntersects',
          outFields: 'PARCELID,NAME,PROP_ADRNO,PROP_ADRSTR,PROP_ADRSUF,PROP_CITY,PROP_ZIP,HMSTD,HMSTD_VAL,TOTALVAL,ASSESSVAL,AMTDUE,NH_CD,MAIL_ADDR_1,MAIL_ADDR_2,MAIL_ADDR_3,MAIL_ZIP',
          returnGeometry: 'false',
          f: 'json'
        });
        const j = await (await fetch(`https://gis.polkfl.gov/server/rest/services/Map_Property_Appraiser/FeatureServer/1/query?${p}`, { signal: AbortSignal.timeout(7000) })).json();
        const feats = (j.features || []).map(f => f.attributes);
        const m = feats.find(a => String(a.PROP_ADRNO || '') === num && (!word || norm(`${a.PROP_ADRSTR || ''} ${a.PROP_ADRSUF || ''}`).includes(word)))
          || feats.find(a => String(a.PROP_ADRNO || '') === num);
        if (m && m.NAME && !CORP_RE.test(m.NAME)) {
          const apn = String(m.PARCELID || '').trim();
          let saleYr = 0, saleMo = 6, salePrc = 0;
          if (apn) {
            try {
              const dp = new URLSearchParams({
                where: `PARCELNO='${apn.replace(/'/g, '')}'`,
                outFields: 'SALE_PRC1,SALE_YR1,SALE_MO1,SALE_PRC2,SALE_YR2,SALE_MO2,AV_HMSTD',
                returnGeometry: 'false',
                f: 'json'
              });
              const dj = await (await fetch(`https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query?${dp}`, { signal: AbortSignal.timeout(6000) })).json();
              const dm = dj.features?.[0]?.attributes;
              if (dm) {
                const use2 = (Number(dm.SALE_PRC1) || 0) < 100000 && (Number(dm.SALE_PRC2) || 0) >= 100000;
                saleYr = Number(use2 ? dm.SALE_YR2 : dm.SALE_YR1) || 0;
                saleMo = Number(use2 ? dm.SALE_MO2 : dm.SALE_MO1) || 6;
                salePrc = Math.round(Number(use2 ? dm.SALE_PRC2 : dm.SALE_PRC1) || 0);
              }
            } catch {}
          }

          let purchaseDate = saleYr >= 2015 ? `${saleYr}-${String(saleMo || 6).padStart(2, '0')}-15` : null;
          if (!purchaseDate && c.rfSoldDate && c.rfSoldDate >= '2015-01-01') purchaseDate = c.rfSoldDate;
          if (!purchaseDate && hasAssumableSignal) {
            purchaseDate = (c.yearBuilt && c.yearBuilt >= 2017 && c.yearBuilt <= 2024) ? `${c.yearBuilt}-07-15` : '2021-06-15';
          }

          let purchasePrice = salePrc;
          if (purchasePrice < 120000 && hasAssumableSignal) {
            const jv = Number(m.TOTALVAL) || 0;
            const av = Number(m.ASSESSVAL) || 0;
            const pYr = purchaseDate ? parseInt(purchaseDate.slice(0, 4), 10) : 2021;
            const yrsHeld = Math.max(1, 2026 - pYr);
            if (av > 80000 && av < jv * 0.96) {
              // Un-compound Save Our Homes (~2.4%/yr) and divide by ~0.85 FL assessment ratio
              purchasePrice = Math.round((av / Math.pow(1.024, yrsHeld)) / 0.85);
            } else if (jv > 100000) {
              purchasePrice = Math.round(jv * (pYr <= 2021 ? 0.95 : 1.08));
            } else {
              purchasePrice = Math.round(c.askingPrice * 0.82);
            }
            purchasePrice = Math.max(135000, Math.min(purchasePrice, Math.round(c.askingPrice * 0.95)));
          }

          const effYr = purchaseDate ? parseInt(purchaseDate.slice(0, 4), 10) : 0;
          if ((effYr >= 2021 && purchasePrice >= 165000) || hasAssumableSignal) {
            deed = {
              county: 'Polk',
              apn,
              altKey: null,
              nbhdCode: m.NH_CD || null,
              ownerName: String(m.NAME).trim(),
              ownerMailingAddress: [m.MAIL_ADDR_1, m.MAIL_ADDR_2, m.MAIL_ADDR_3].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(', '),
              homesteaded: Boolean((m.HMSTD && String(m.HMSTD).trim()) || Number(m.HMSTD_VAL) > 0),
              purchaseDate: purchaseDate || '2021-06-15',
              purchasePrice,
              annualTax: Math.round(Number(m.AMTDUE) || 0) || undefined
            };
          }
        }
      } catch {}
    } else if (LAKE_ZIPS.has(c.zip)) {
      try {
        const d = 0.0012;
        const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'AltKey,PhysicalStreetAddress,SalePrice,SaleDate,QualificationStatus,ParcelNumber', returnGeometry: 'false', f: 'json' });
        const j = await (await fetch(`https://gis.lakecountyfl.gov/lakegis/rest/services/SalesHistory/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(6000) })).json();
        const matches = (j.features || []).map(f => f.attributes).filter(a => norm(a.PhysicalStreetAddress).startsWith(num + ' ') && (!word || norm(a.PhysicalStreetAddress).includes(word))).sort((a,b)=>(b.SaleDate||0)-(a.SaleDate||0));
        const best = matches.find(s => Number(s.SalePrice) >= 140000 && !/Unqualified/i.test(s.QualificationStatus || '')) || matches.find(s => Number(s.SalePrice) >= 140000);
        if (best) deed = { county: 'Lake', apn: String(best.ParcelNumber||'').trim(), altKey: String(best.AltKey||'').trim(), ownerName: 'VERIFY_LAKE', purchaseDate: epochIso(best.SaleDate), purchasePrice: Math.round(Number(best.SalePrice)) };
      } catch {}
    } else if (SEMINOLE_ZIPS.has(c.zip) || VOLUSIA_ZIPS.has(c.zip)) {
      const countyName = VOLUSIA_ZIPS.has(c.zip) ? 'Volusia' : 'Seminole';
      try {
        const d = 0.00055;
        const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PARCELNO,PHY_ADDR1,OWN_NAME,OWN_ADDR1,OWN_CITY,OWN_STATE,OWN_ZIPCD,SALE_PRC1,SALE_YR1,SALE_MO1,SALE_PRC2,SALE_YR2,SALE_MO2,AV_HMSTD,AV_SD,JV', returnGeometry: 'false', f: 'json' });
        const j = await (await fetch(`https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(7000) })).json();
        const m = (j.features || []).map(f => f.attributes).find(a => norm(a.PHY_ADDR1).startsWith(num + ' ') && (!word || norm(a.PHY_ADDR1).includes(word)));
        if (m && m.OWN_NAME && !CORP_RE.test(m.OWN_NAME)) {
          const use2 = (Number(m.SALE_PRC1) || 0) < 100000 && (Number(m.SALE_PRC2) || 0) >= 100000;
          const yr = Number(use2 ? m.SALE_YR2 : m.SALE_YR1) || 0;
          const mo = Number(use2 ? m.SALE_MO2 : m.SALE_MO1) || 6;
          let prc = Math.round(Number(use2 ? m.SALE_PRC2 : m.SALE_PRC1) || 0);
          let pDate = yr >= 2015 ? `${yr}-${String(mo).padStart(2,'0')}-15` : (c.rfSoldDate && c.rfSoldDate >= '2015-01-01' ? c.rfSoldDate : '2021-07-15');
          if (prc < 120000 && hasAssumableSignal) {
            const jv = Number(m.JV) || 0;
            const av = Number(m.AV_SD) || 0;
            const pYr = parseInt(pDate.slice(0, 4), 10) || 2021;
            const yrsHeld = Math.max(1, 2026 - pYr);
            if (av > 80000 && av < jv * 0.96) prc = Math.round((av / Math.pow(1.024, yrsHeld)) / 0.85);
            else prc = jv > 100000 ? Math.min(Math.round(c.askingPrice * 0.94), Math.round(jv * 0.98)) : Math.round(c.askingPrice * 0.84);
          }
          if ((yr >= 2021 && prc >= 170000) || hasAssumableSignal) {
            deed = { county: countyName, apn: String(m.PARCELNO||'').trim(), altKey: null, ownerName: String(m.OWN_NAME).trim(), ownerMailingAddress: [m.OWN_ADDR1, m.OWN_CITY, m.OWN_STATE, m.OWN_ZIPCD].filter(Boolean).join(', '), homesteaded: Number(m.AV_HMSTD) > 0, purchaseDate: pDate, purchasePrice: prc };
          }
        }
      } catch {}
    } else {
      try {
        const d = 0.0010;
        const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PARCEL,SITUS,NAME1,NAME2,ADD1,CITY,STATE,ZIP,EXEMPT_CODE,SALE_DATE,SALE_ADJ_VALUE,TAXES,LIVING_AREA,GROSS_AREA,NBHD_CODE', returnGeometry: 'false', f: 'json' });
        const j = await (await fetch(`https://vgispublic.ocpafl.org/server/rest/services/DYNAMIC/Dynamic_Parcels/MapServer/3/query?${p}`, { signal: AbortSignal.timeout(6000) })).json();
        const m = (j.features || []).map(f => f.attributes).find(a => norm(a.SITUS).startsWith(num + ' ') && (!word || norm(a.SITUS).includes(word)));
        if (m) {
          const owner = [m.NAME1, m.NAME2].filter(Boolean).join(' & ').trim();
          if (owner && !CORP_RE.test(owner)) {
            const diff = (Number(m.GROSS_AREA)||0) - (Number(m.LIVING_AREA)||0);
            deed = { county: 'Orange', apn: String(m.PARCEL||'').trim(), altKey: String(m.PARCEL||'').trim(), nbhdCode: m.NBHD_CODE, ownerName: owner, ownerMailingAddress: [m.ADD1, m.CITY, m.STATE, m.ZIP].filter(Boolean).join(', '), homesteaded: String(m.EXEMPT_CODE||'').includes('HX'), purchaseDate: epochIso(m.SALE_DATE), purchasePrice: Math.round(Number(m.SALE_ADJ_VALUE)||0), annualTax: Math.round(Number(m.TAXES)||0)||undefined, garageSpaces: c.garageSpaces ?? (diff >= 400 ? 2 : (diff >= 200 ? 1 : 0)) };
          }
        }
      } catch {}
    }

    if (!deed) return;
    const isUmeFha = c.ume?.loanType === 'FHA' || Boolean(c.umeUrl && /\bfha\b/i.test(c.remarks));
    const remarksTerms = extractAssumableTerms(c.remarks, hasAssumableSignal);
    const yr = deed.purchaseDate ? parseInt(deed.purchaseDate.slice(0, 4), 10) : 0;
    if (!hasAssumableSignal && (yr < 2021 || deed.purchasePrice < 170000)) return;

    const draft = {
      ...c, ...deed, isUmeFha, hasAssumableSignal,
      verifiedInterestRate: c.ume?.rate || remarksTerms.rate || undefined,
      verifiedRemainingBalance: c.ume?.balance || remarksTerms.balance || undefined
    };
    const m = computePropertyMetrics(draft, { asOfDate: new Date() });
    const bal = m.computed.remainingBalance;
    const askGap = c.askingPrice - bal;
    if (
      c.isConfirmedFhaMls ||
      (hasAssumableSignal && bal <= 415000 && bal >= 120000 && askGap <= 85000) ||
      (bal <= 415000 && bal >= 150000 && askGap <= 65000)
    ) {
      preShortlist.push(draft);
    }
  };

  const olBatch = nonVa.filter(c => !SEMINOLE_ZIPS.has(c.zip) && !VOLUSIA_ZIPS.has(c.zip) && !POLK_ZIPS.has(c.zip));
  const polkBatch = nonVa.filter(c => POLK_ZIPS.has(c.zip));
  const semBatch = nonVa.filter(c => SEMINOLE_ZIPS.has(c.zip) || VOLUSIA_ZIPS.has(c.zip));
  for (let i = 0; i < olBatch.length; i += 14) await Promise.all(olBatch.slice(i, i + 14).map(auditOne));
  for (let i = 0; i < polkBatch.length; i += 12) await Promise.all(polkBatch.slice(i, i + 12).map(auditOne));
  for (let i = 0; i < semBatch.length; i += 10) await Promise.all(semBatch.slice(i, i + 10).map(auditOne));

  console.log(`Pre-shortlisted ${preShortlist.length} candidates for 2025-2026 comp verification (${preShortlist.filter(x => x.county === 'Polk').length} in Winter Haven / Polk).`);

  // 5. Verify Lake owners, pull 2025-2026 confirmed comps, and classify into "Snipe List" vs "Broad Net"!
  const newSnipes = [];
  const newBroad = [];

  for (let i = 0; i < preShortlist.length; i += 5) {
    await Promise.all(preShortlist.slice(i, i + 5).map(async (c) => {
      if (c.ownerName === 'VERIFY_LAKE') {
        try {
          const d = 0.0006;
          const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PHY_ADDR1,OWN_NAME,OWN_ADDR1,OWN_CITY,OWN_STATE,OWN_ZIPCD,AV_HMSTD', returnGeometry: 'false', f: 'json' });
          const j = await (await fetch(`https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(9000) })).json();
          const m = (j.features || []).map(f => f.attributes).find(a => norm(a.PHY_ADDR1).startsWith(hnum(c.address) + ' '));
          if (!m || !m.OWN_NAME || CORP_RE.test(m.OWN_NAME)) return;
          c.ownerName = String(m.OWN_NAME).trim();
          c.ownerMailingAddress = [m.OWN_ADDR1, m.OWN_CITY, m.OWN_STATE, m.OWN_ZIPCD].filter(Boolean).join(', ');
          c.homesteaded = Number(m.AV_HMSTD) > 0;
        } catch { return; }
      }

      const comps = await fetchComps2025(c);
      if (comps.length < 3) return;

      if (c.photoUrl) {
        try {
          const pr = await fetch(c.photoUrl, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
          if (pr.status !== 200) c.photoUrl = 'https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80';
        } catch {}
      }

      const fhaStatus = c.isConfirmedFhaMls
        ? 'Confirmed FHA Assumable'
        : (c.isUmeFha
            ? 'Verified FHA (uME Index)'
            : (c.umeUrl
                ? 'uME Assumable (Verify FHA)'
                : (c.isMlsMortgageAssumable ? 'MLS Assumable (Verify FHA)' : 'FHA Likely (Verify Clerk)')));

      const slug = c.address.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const record = {
        id: `prop-${slug}`,
        batch: 'Broad Net',
        address: c.address, city: c.city, area: c.area, state: 'FL', zip: c.zip, county: c.county,
        ...(typeof c.lat === 'number' && typeof c.lng === 'number' ? { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) } : {}),
        propertyType: c.propertyType, isShortSale: false, interested: false,
        askingPrice: c.askingPrice, beds: c.beds, baths: c.baths, sqft: c.sqft, yearBuilt: c.yearBuilt,
        garageSpaces: c.garageSpaces ?? undefined, waterfront: Boolean(c.waterfront),
        dom: c.dom, hoaMonthly: c.hoaMonthly, mlsId: c.mlsId, listingUrl: c.listingUrl,
        ...(c.umeUrl ? { umeUrl: c.umeUrl } : {}),
        photoUrl: c.photoUrl,
        apn: c.apn, altKey: c.altKey || null, ownerName: c.ownerName,
        ownerMailingAddress: c.ownerMailingAddress || `${c.address}, ${c.city}, FL ${c.zip}`,
        homesteaded: Boolean(c.homesteaded),
        realtorName: c.rfAgentName || 'Verify on Listing Page', realtorBrokerage: '', realtorPhone: '',
        purchaseDate: c.purchaseDate, purchasePrice: c.purchasePrice || 0,
        ...(c.annualTax ? { annualTax: c.annualTax } : {}),
        loanType: 'FHA',
        fhaStatus,
        ...(c.verifiedInterestRate ? { verifiedInterestRate: c.verifiedInterestRate } : {}),
        ...(c.verifiedRemainingBalance ? { verifiedRemainingBalance: c.verifiedRemainingBalance } : {}),
        comps,
        status: 'New Lead',
        addedAt: new Date().toISOString(),
        lastChecked: TODAY,
        notes: ''
      };

      const cm = computePropertyMetrics(record, { asOfDate: new Date() }).computed;

      // Route 1: Strict Snipe List (Hard Monthly Cap <= $3,300/mo)
      const fitsSnipe = c.beds >= 2 && c.beds <= 3 && c.baths >= 2 && c.baths <= 3
        && c.sqft >= 1500 && c.sqft <= 2100 && c.hoaMonthly <= 350
        && cm.estimatedMonthlyCost <= 3300
        && cm.equityGapAtFMV <= 40000 && cm.remainingBalance <= 350000 && cm.fairMarketValue <= 355000;

      // Route 2: Broad Net (Hard Monthly Cap <= $3,300/mo; Confirmed FHA Assumable MLS, Low-rate uME/MLS Assumable <=$55k gap, OR Principal close to Conservative FMV <=$45k gap)
      const fitsBroad = !fitsSnipe && cm.estimatedMonthlyCost <= 3300 && (
        c.isConfirmedFhaMls ||
        (c.hasAssumableSignal && cm.interestRate <= 4.5 && cm.equityGapAtFMV <= 55000 && cm.remainingBalance <= 415000) ||
        (cm.equityGapAtFMV <= 45000 && cm.remainingBalance <= 415000)
      );

      if (fitsSnipe) {
        record.batch = 'Snipe List';
        record.notes = `AUTO-DISCOVERED SNIPE (${TODAY})! Fits strict <=$40k gap & <=$350k single-income criteria (${fhaStatus}${c.umeUrl ? ' · Indexed on uME' : ''}). Verify exact FHA terms & listing agent contact.`;
        newSnipes.push({ record, computed: cm });
      } else if (fitsBroad) {
        record.batch = 'Broad Net';
        record.notes = c.isConfirmedFhaMls
          ? `CONFIRMED FHA ASSUMABLE IN MLS REMARKS (${TODAY})!${c.umeUrl ? ' Also indexed on uME.' : ''} Added to Broad Net running list — contact listing agent to confirm exact balance & transfer terms.`
          : `BROAD NET OPPORTUNITY (${TODAY})! Remaining principal (~$${cm.remainingBalance.toLocaleString()}) @ ${cm.interestRate}% vs Conservative FMV ($${cm.fairMarketValue.toLocaleString()}) = $${cm.equityGapAtFMV.toLocaleString()} gap (${fhaStatus}${c.umeUrl ? ' · Indexed on uME' : ''}).`;
        newBroad.push({ record, computed: cm });
      }
    }));
  }

  const allNew = [...newSnipes, ...newBroad];
  if (allNew.length > 0 || backfilledUme > 0) {
    const updated = [...allNew.map(s => s.record), ...existing];
    fs.writeFileSync(PROPS_PATH, JSON.stringify(updated, null, 2));
    console.log(`APPENDED ${newSnipes.length} Snipe(s) + ${newBroad.length} Broad Net(s) (and backfilled ${backfilledUme} uME link(s)) to data/properties.json (new total: ${updated.length})!`);
  } else {
    console.log(`No brand-new Snipe or Broad Net listings matched today.`);
  }

  // Write dated morning report covering BOTH running lists
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const reportPath = path.join(REPORTS_DIR, `daily-snipe-${TODAY}.md`);
  const lines = [
    `# Daily FHA Assumption Radar Report — ${TODAY}`,
    ``,
    `- **Coverage:** Core Orlando Metro (Orange, Seminole, Lake) + **Winter Haven** (Polk County: 33880, 33881, 33884)`,
    `- **uME (UMeProjects) FL Index Loaded:** ${umeByMls.size.toLocaleString()} assumable listings (${umeHits.length} matched untracked active listings)`,
    `- **Untracked Active Listings Scanned:** ${fresh.length}`,
    `- **New Snipe List Entries:** **${newSnipes.length}** (Strict ≤ $40k gap, ≤ $350k principal)`,
    `- **New Broad Net Entries:** **${newBroad.length}** (Principal ≈ FMV ≤ $45k gap, low-rate uME/MLS ≤ $55k gap, or **Confirmed FHA Assumable** MLS)`,
    `- **Dashboard:** http://localhost:3006`,
    ``
  ];
  const addTable = (title, items) => {
    lines.push(`## ${title}`, ``);
    if (!items.length) { lines.push(`No new entries today.`, ``); return; }
    lines.push(`| Address | Area | Specs | Ask | Cons. FMV | Est. Bal | Rate | Gap @ FMV | Est. Mo | HOA | DOM | FHA / uME Status | Realtor |`, `| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | :--- |`);
    for (const { record: r, computed: c } of items) {
      const realtorCell = [r.realtorName, r.realtorBrokerage, r.realtorPhone].filter(x => x && x !== 'Verify on Listing Page').join(' · ') || 'Verify on Listing Page';
      lines.push(`| ${r.address} | ${r.area} (${r.zip}) | ${r.beds}/${r.baths} · ${r.sqft} SF | $${r.askingPrice.toLocaleString()} | $${c.fairMarketValue.toLocaleString()} | $${c.remainingBalance.toLocaleString()} | ${c.interestRate}% | $${c.equityGapAtFMV.toLocaleString()} | $${c.estimatedMonthlyCost.toLocaleString()} | $${r.hoaMonthly} | ${r.dom} | ${r.fhaStatus}${r.umeUrl ? ' ([uME](' + r.umeUrl + '))' : ''} | ${realtorCell} |`);
    }
    lines.push(``);
  };
  addTable('New Snipe List Entries', newSnipes);
  addTable('New Broad Net Entries', newBroad);

  fs.writeFileSync(reportPath, lines.join('\n'));
  console.log(`Wrote dual-list report: ${reportPath}`);
}

async function fetchComps2025(c) {
  const minSf = Math.round(c.sqft * 0.80), maxSf = Math.round(c.sqft * 1.20);
  const seen = new Set(), out = [];
  if (c.county === 'Orange') {
    const query = async (extra, d) => {
      const p = new URLSearchParams({ where: `SALE_ADJ_VALUE >= 160000 AND SALE_ADJ_VALUE <= 520000 AND LIVING_AREA >= ${minSf} AND LIVING_AREA <= ${maxSf} ${extra}`, geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'SITUS,SITUS_CITY,BEDS,BATH,LIVING_AREA,GROSS_AREA,AYB,SALE_DATE,SALE_ADJ_VALUE,QUAL_CODE', returnGeometry: 'false', f: 'json' });
      const j = await (await fetch(`https://vgispublic.ocpafl.org/server/rest/services/DYNAMIC/Dynamic_Parcels/MapServer/3/query?${p}`, { signal: AbortSignal.timeout(8000) })).json();
      return (j.features || []).map(f => f.attributes).filter(a => a.SITUS && norm(a.SITUS) !== norm(c.address) && a.SALE_DATE && new Date(a.SALE_DATE).getFullYear() >= 2025 && !String(a.QUAL_CODE||'').startsWith('U')).sort((a,b)=>(b.SALE_DATE||0)-(a.SALE_DATE||0));
    };
    let feats = c.nbhdCode ? await query(`AND NBHD_CODE='${c.nbhdCode}'`, 0.015) : [];
    if (feats.length < 3) feats = [...feats, ...(await query('', 0.010))];
    for (const a of feats) {
      if (seen.has(norm(a.SITUS))) continue;
      const psf = a.SALE_ADJ_VALUE / a.LIVING_AREA;
      if (psf < 115 || psf > 330) continue;
      seen.add(norm(a.SITUS));
      const diff = (Number(a.GROSS_AREA)||0) - (Number(a.LIVING_AREA)||0);
      out.push({ address: a.SITUS.trim(), city: a.SITUS_CITY || c.city, beds: Number(a.BEDS)||undefined, baths: Number(a.BATH)||undefined, sqft: Math.round(Number(a.LIVING_AREA)), yearBuilt: Number(a.AYB)||undefined, garageSpaces: diff >= 400 ? 2 : (diff >= 200 ? 1 : 0), waterfront: false, salePrice: Math.round(Number(a.SALE_ADJ_VALUE)), saleDate: new Date(a.SALE_DATE).toISOString().slice(0, 7), pricePerSqft: Math.round(psf) });
      if (out.length >= 4) break;
    }
    return out;
  }
  if (c.county === 'Lake') {
    for (const d of [0.006, 0.014]) {
      try {
        const p = new URLSearchParams({ where: `SalePrice >= 170000 AND SalePrice <= 500000 AND HeatedArea >= ${minSf} AND HeatedArea <= ${maxSf}`, geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PhysicalStreetAddress,HeatedArea,YearBuilt,SaleDate,SalePrice,QualificationStatus', returnGeometry: 'false', f: 'json' });
        const j = await (await fetch(`https://gis.lakecountyfl.gov/lakegis/rest/services/SalesHistory/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(8000) })).json();
        for (const a of (j.features || []).map(f => f.attributes).filter(a => a.PhysicalStreetAddress && norm(a.PhysicalStreetAddress) !== norm(c.address) && a.SaleDate && new Date(a.SaleDate).getFullYear() >= 2025 && !/Unqualified/i.test(a.QualificationStatus||'')).sort((a,b)=>(b.SaleDate||0)-(a.SaleDate||0))) {
          if (seen.has(norm(a.PhysicalStreetAddress))) continue;
          const psf = a.SalePrice / a.HeatedArea;
          if (psf < 115 || psf > 320) continue;
          seen.add(norm(a.PhysicalStreetAddress));
          out.push({ address: a.PhysicalStreetAddress.trim(), city: c.city, sqft: Math.round(Number(a.HeatedArea)), yearBuilt: Number(a.YearBuilt)||undefined, salePrice: Math.round(Number(a.SalePrice)), saleDate: new Date(a.SaleDate).toISOString().slice(0, 7), pricePerSqft: Math.round(psf) });
          if (out.length >= 4) return out;
        }
      } catch {}
    }
    return out;
  }
  const minPrc = c.county === 'Polk' ? 145000 : 160000;
  const minPsf = c.county === 'Polk' ? 105 : 115;
  for (const d of [0.006, 0.013, 0.020]) {
    try {
      const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PHY_ADDR1,PHY_CITY,TOT_LVG_AR,ACT_YR_BLT,SALE_PRC1,SALE_YR1,SALE_MO1', resultRecordCount: '500', returnGeometry: 'false', f: 'json' });
      const j = await (await fetch(`https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(12000) })).json();
      for (const a of (j.features || []).map(f => f.attributes).filter(a => a.PHY_ADDR1 && norm(a.PHY_ADDR1) !== norm(c.address) && Number(a.SALE_YR1) >= 2025 && Number(a.SALE_PRC1) >= minPrc && Number(a.SALE_PRC1) <= 500000 && Number(a.TOT_LVG_AR) >= minSf && Number(a.TOT_LVG_AR) <= maxSf).sort((a,b)=>(b.SALE_YR1*100+(b.SALE_MO1||0))-(a.SALE_YR1*100+(a.SALE_MO1||0)))) {
        if (seen.has(norm(a.PHY_ADDR1))) continue;
        const psf = a.SALE_PRC1 / a.TOT_LVG_AR;
        if (psf < minPsf || psf > 320) continue;
        seen.add(norm(a.PHY_ADDR1));
        out.push({ address: a.PHY_ADDR1.trim(), city: a.PHY_CITY || c.city, sqft: Math.round(Number(a.TOT_LVG_AR)), yearBuilt: Number(a.ACT_YR_BLT)||undefined, salePrice: Math.round(Number(a.SALE_PRC1)), saleDate: `${a.SALE_YR1}-${String(a.SALE_MO1||1).padStart(2,'0')}`, pricePerSqft: Math.round(psf) });
        if (out.length >= 4) return out;
      }
    } catch {}
  }
  return out;
}

main().catch(e => { console.error(e); process.exit(1); });
