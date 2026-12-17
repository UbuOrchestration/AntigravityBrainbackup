#!/usr/bin/env node
/**
 * Daily 9AM FHA Assumption Scanner — Dual Running Lists ("Snipe List" + "Broad Net")
 * - Snipe List: Strict single-income snipe criteria (2-3bd, 2-3ba, 1500-2100 SF, HOA <= $350,
 *   Principal <= $350k, Conservative FMV <= $355k, Gap @ Conservative FMV <= $40k).
 * - Broad Net: Broader net (2-4bd, 2-3.5ba, 1400-2350 SF, HOA <= $400, Principal <= $415k)
 *   for listings where Remaining Principal is close to Conservative FMV (Gap <= $45k,
 *   any purchase date/rate) OR any listing explicitly advertising "FHA Assumable" in MLS!
 * - Tagging: Explicit MLS "FHA Assumable" -> "Confirmed FHA Assumable";
 *   UMeProjects FHA -> "Verified FHA (Loan Index)"; Deed match -> "FHA Likely (Verify Clerk)".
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
  ['East Orlando / UCF', '32817', 13807], ['Conway / Lee Vista', '32829', 13818],
  ['Conway', '32806', 13797], ['Belle Isle', '32812', 13803],
  ['Sanford', '32771', 13768], ['Sanford', '32773', 13770],
  ['Winter Garden', '34787', 14744], ['Windermere', '34786', 14743], ['Oakland / Winter Garden', '34760', 14732],
  ['Ocoee', '34761', 14733], ['Dr. Phillips', '32819', 13809], ['Dr. Phillips / Windermere', '32836', 13825],
  ['Oviedo', '32765', 13764], ['Oviedo', '32766', 13765], ['Winter Springs', '32708', 13723],
  ['Clermont', '34711', 14706], ['Clermont', '34714', 14709], ['Minneola', '34715', 14710],
  ['Lake Mary', '32746', 13751], ['Longwood', '32750', 13753], ['Longwood', '32779', 13776],
  ['Casselberry', '32707', 13722], ['Altamonte Springs', '32714', 13728], ['Altamonte Springs', '32701', 13717],
  ['Lake Nona', '32832', 13821], ['Lake Nona', '32827', 13816], ['Lake Nona', '32824', 13813],
  ['Hunters Creek', '32837', 13826]
];

const ALLOWED_ZIPS = new Set(TARGET_ZIPS.map(z => z[1]));
const SEMINOLE_ZIPS = new Set(['32701','32707','32708','32714','32746','32750','32765','32766','32771','32773','32779','32792']);
const LAKE_ZIPS = new Set(['34711','34714','34715']);
const CORP_RE = /\b(LLC|L\.L\.C|INC|CORP|TRUST|TR\b|LP\b|LLP|LTD|HOMES|BUILDER|PROPERTIES|INVESTMENT|CAPITAL|HOLDINGS|PARTNERS|REALTY|ENTERPRISE|ASSOCIATION|HOA|BANK|MORTGAGE|ESTATE\s+OF|OPENDOOR|OFFERPAD|INVITATION|PROGRESS|TRICON|AMH|LENNAR|DR\s+HORTON|PULTE|MERITAGE|KB\s+HOME|TAYLOR\s+MORRISON|TOLL\s+BROTHERS|MATTAMY|ASHTON|RYAN\s+HOMES|CENTEX|STARLIGHT|DREAM\s+FINDERS|LANDSEA|REVOCABLE|LIVING\s+TR|FAMILY\s+TR)\b/i;
const CONFIRMED_FHA_RE = /(?:fha[^.]{0,35}assum(?:e?able|ption)|assum(?:e?able|ption)[^.]{0,35}fha)/i;
const ANY_ASSUMABLE_RE = /\bassum(?:e?able|ption)\b/i;

const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const hnum = s => (String(s || '').trim().match(/^(\d+)/) || ['', ''])[1];
const epochIso = ms => (ms && typeof ms === 'number' && !isNaN(new Date(ms))) ? new Date(ms).toISOString().slice(0, 10) : null;

async function main() {
  const existing = JSON.parse(fs.readFileSync(PROPS_PATH, 'utf8'));
  const dismissed = fs.existsSync(DISMISSED_PATH) ? JSON.parse(fs.readFileSync(DISMISSED_PATH, 'utf8')) : [];
  const existingAddrs = new Set([
    ...existing.map(p => norm(p.address)),
    ...dismissed.map(norm),
    '10134 WILLOW GROVE CT'
  ]);

  console.log(`[${TODAY}] Starting Dual-List FHA Scan (Snipe List + Broad Net; tracking ${existing.length} homes)...`);

  // 1. Load UMeProjects FL verified assumable index
  const umeByMls = new Map(), umeBySlug = new Map();
  try {
    const smTxt = await (await fetch('https://www.umeprojects.com/sitemap/states/FL/listing.xml', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })).text();
    for (const m of smTxt.matchAll(/<loc>([^<]+)<\/loc>/gi)) {
      const u = m[1];
      const mm = u.match(/--([A-Z0-9]+)$/i);
      if (mm) umeByMls.set(mm[1].toUpperCase(), u);
      const slug = u.split('/').pop().split('--')[0].toLowerCase();
      if (slug) umeBySlug.set(slug, u);
    }
    console.log(`Loaded ${umeByMls.size} UMeProjects FL verified assumable listings.`);
  } catch (e) {
    console.log('Warning: UMeProjects sitemap unavailable:', e.message);
  }

  // 2. Sweep Redfin GIS across 37 clean Core Orlando ZIP entries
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
          if (/short\s*sale|auction|foreclosure|bank\s*owned|55\+|senior\s*living|age\s*restricted|mobile\s*home|manufactured|cash\s*only|investor\s*only|opendoor/i.test(remarks)) continue;

          const isConfirmedFhaMls = CONFIRMED_FHA_RE.test(remarks);
          const mentionsAssumable = ANY_ASSUMABLE_RE.test(remarks);
          if (/\bVA\s*(?:only|loan|assumable|assumption)\b/i.test(remarks) && !isConfirmedFhaMls) continue;

          // Broad Net outer bounds (explicit Confirmed FHA Assumable MLS gets slightly wider ceiling up to $465k)
          const maxP = isConfirmedFhaMls ? 465000 : 425000;
          if (beds < 2 || beds > 4 || baths < 2 || baths > 3.5 || sqft < 1350 || sqft > 2350 || hoa > 400) continue;
          if (price > maxP || price < 195000) continue;

          const key = norm(street);
          if (!seen.has(key)) {
            const slug = `${street}-${city}-fl-${hZip}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            const umeUrl = (mlsId && umeByMls.get(mlsId.toUpperCase())) || umeBySlug.get(slug) || null;
            seen.set(key, {
              area, address: street, city, zip: hZip, askingPrice: price, beds, baths, sqft,
              yearBuilt: h.yearBuilt?.value || null, hoaMonthly: hoa, dom, mlsId,
              propertyType: h.propertyType === 13 ? 'Townhome' : (h.propertyType === 3 ? 'Condo' : 'Single Family'),
              listingUrl: 'https://www.redfin.com' + h.url,
              photoUrl: mlsId ? `https://ssl.cdn-redfin.com/photo/118/mbphoto/${mlsId.slice(-3)}/genMid.${mlsId}_0.jpg` : null,
              lat: h.latLong?.value?.latitude, lng: h.latLong?.value?.longitude, remarks, umeUrl,
              isConfirmedFhaMls, mentionsAssumable,
              waterfront: /\b(waterfront|lakefront|pond\s*view|water\s*view)\b/i.test(remarks),
              garageSpaces: /\b2[\s-]?car\s*garage|two[\s-]?car\s*garage/i.test(remarks) ? 2 : (/\b1[\s-]?car\s*garage|one[\s-]?car\s*garage/i.test(remarks) ? 1 : null)
            });
          }
        }
      } catch {}
    }));
  }

  const fresh = [...seen.values()];
  console.log(`Found ${fresh.length} untracked active listings in Broad Net bounds.`);

  // 3. Audit UMeProjects hits for FHA vs VA
  const umeHits = fresh.filter(c => c.umeUrl);
  for (let i = 0; i < umeHits.length; i += 10) {
    await Promise.all(umeHits.slice(i, i + 10).map(async c => {
      try {
        const html = await (await fetch(c.umeUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) })).text();
        const txt = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        const loanTypeM = html.match(/"loan_?type"\s*:\s*"([^"]+)"/i);
        const isVA = /\bVA\s*(?:loan|assumable|mortgage|rate)\b/i.test(txt) || html.includes('"loanType":"VA"');
        const isFHA = /\bFHA\s*(?:loan|assumable|mortgage|rate)\b/i.test(txt) || html.includes('"loanType":"FHA"');
        const rateM = html.match(/"interest_?rate"\s*:\s*([0-9.]+)/i) || txt.match(/([1-7]\.\d{1,3})\s*%\s*(?:FHA|VA|assumable|fixed)/i);
        const balM = html.match(/"(?:loan_?balance|remaining_?balance|current_?balance|balance)"\s*:\s*([0-9.]+)/i) || txt.match(/(?:balance|remaining\s*principal)[^$]{0,30}\$([0-9,]{5,9})/i);
        c.ume = {
          loanType: loanTypeM ? loanTypeM[1].toUpperCase() : (isVA && !isFHA ? 'VA' : (isFHA ? 'FHA' : 'UNKNOWN')),
          rate: rateM ? parseFloat(rateM[1]) : null,
          balance: balM ? Math.round(parseFloat(String(balM[1]).replace(/,/g, ''))) : null
        };
      } catch {}
    }));
  }

  const nonVa = fresh.filter(c => c.ume?.loanType !== 'VA');

  // 4. Audit deeds cleanly by county
  const preShortlist = [];
  const auditOne = async (c) => {
    let deed = null;
    const num = hnum(c.address), word = norm(c.address).split(' ')[1] || '';
    if (LAKE_ZIPS.has(c.zip)) {
      try {
        const d = 0.0012;
        const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'AltKey,PhysicalStreetAddress,SalePrice,SaleDate,QualificationStatus,ParcelNumber', returnGeometry: 'false', f: 'json' });
        const j = await (await fetch(`https://gis.lakecountyfl.gov/lakegis/rest/services/SalesHistory/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(6000) })).json();
        const matches = (j.features || []).map(f => f.attributes).filter(a => norm(a.PhysicalStreetAddress).startsWith(num + ' ') && (!word || norm(a.PhysicalStreetAddress).includes(word))).sort((a,b)=>(b.SaleDate||0)-(a.SaleDate||0));
        const best = matches.find(s => Number(s.SalePrice) >= 140000 && !/Unqualified/i.test(s.QualificationStatus || '')) || matches.find(s => Number(s.SalePrice) >= 140000);
        if (best) deed = { county: 'Lake', apn: String(best.ParcelNumber||'').trim(), altKey: String(best.AltKey||'').trim(), ownerName: 'VERIFY_LAKE', purchaseDate: epochIso(best.SaleDate), purchasePrice: Math.round(Number(best.SalePrice)) };
      } catch {}
    } else if (SEMINOLE_ZIPS.has(c.zip)) {
      if (!c.isConfirmedFhaMls && !c.umeUrl && c.askingPrice > 375000) return;
      try {
        const d = 0.0005;
        const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PARCELNO,PHY_ADDR1,OWN_NAME,OWN_ADDR1,OWN_CITY,OWN_STATE,OWN_ZIPCD,SALE_PRC1,SALE_YR1,SALE_MO1,AV_HMSTD', returnGeometry: 'false', f: 'json' });
        const j = await (await fetch(`https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(6000) })).json();
        const m = (j.features || []).map(f => f.attributes).find(a => norm(a.PHY_ADDR1).startsWith(num + ' ') && (!word || norm(a.PHY_ADDR1).includes(word)));
        if (m && m.OWN_NAME && !CORP_RE.test(m.OWN_NAME)) {
          const yr = Number(m.SALE_YR1) || 0, prc = Math.round(Number(m.SALE_PRC1) || 0);
          if ((yr >= 2022 && prc >= 180000) || c.ume?.loanType === 'FHA' || c.isConfirmedFhaMls) {
            deed = { county: 'Seminole', apn: String(m.PARCELNO||'').trim(), altKey: null, ownerName: String(m.OWN_NAME).trim(), ownerMailingAddress: [m.OWN_ADDR1, m.OWN_CITY, m.OWN_STATE, m.OWN_ZIPCD].filter(Boolean).join(', '), homesteaded: Number(m.AV_HMSTD) > 0, purchaseDate: yr >= 2015 ? `${yr}-${String(m.SALE_MO1||6).padStart(2,'0')}-15` : '2023-06-15', purchasePrice: prc };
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
    const isUmeFha = c.ume?.loanType === 'FHA';
    const rateInRemarks = c.remarks.match(/([2-7]\.\d{1,3})\s*%/)?.[1];
    const yr = deed.purchaseDate ? parseInt(deed.purchaseDate.slice(0, 4), 10) : 0;
    if (!c.isConfirmedFhaMls && !isUmeFha && (yr < 2021 || deed.purchasePrice < 180000)) return;

    const draft = {
      ...c, ...deed, isUmeFha,
      verifiedInterestRate: c.ume?.rate || (rateInRemarks ? parseFloat(rateInRemarks) : undefined),
      verifiedRemainingBalance: c.ume?.balance || undefined
    };
    const m = computePropertyMetrics(draft, { asOfDate: new Date() });
    if (c.isConfirmedFhaMls || (m.computed.remainingBalance <= 415000 && m.computed.remainingBalance >= 150000 && (c.askingPrice - m.computed.remainingBalance) <= 65000)) {
      preShortlist.push(draft);
    }
  };

  const olBatch = nonVa.filter(c => !SEMINOLE_ZIPS.has(c.zip));
  const semBatch = nonVa.filter(c => SEMINOLE_ZIPS.has(c.zip));
  for (let i = 0; i < olBatch.length; i += 14) await Promise.all(olBatch.slice(i, i + 14).map(auditOne));
  for (let i = 0; i < semBatch.length; i += 10) await Promise.all(semBatch.slice(i, i + 10).map(auditOne));

  // 5. Verify Lake owners, pull 2025-2026 confirmed comps, and classify into "Snipe List" vs "Broad Net"!
  const newSnipes = [];
  const newBroad = [];

  for (const c of preShortlist) {
    if (c.ownerName === 'VERIFY_LAKE') {
      try {
        const d = 0.0006;
        const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PHY_ADDR1,OWN_NAME,OWN_ADDR1,OWN_CITY,OWN_STATE,OWN_ZIPCD,AV_HMSTD', returnGeometry: 'false', f: 'json' });
        const j = await (await fetch(`https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(9000) })).json();
        const m = (j.features || []).map(f => f.attributes).find(a => norm(a.PHY_ADDR1).startsWith(hnum(c.address) + ' '));
        if (!m || !m.OWN_NAME || CORP_RE.test(m.OWN_NAME)) continue;
        c.ownerName = String(m.OWN_NAME).trim();
        c.ownerMailingAddress = [m.OWN_ADDR1, m.OWN_CITY, m.OWN_STATE, m.OWN_ZIPCD].filter(Boolean).join(', ');
        c.homesteaded = Number(m.AV_HMSTD) > 0;
      } catch { continue; }
    }

    const comps = await fetchComps2025(c);
    if (comps.length < 3) continue;

    if (c.photoUrl) {
      try {
        const pr = await fetch(c.photoUrl, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
        if (pr.status !== 200) c.photoUrl = 'https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80';
      } catch {}
    }

    const fhaStatus = c.isConfirmedFhaMls
      ? 'Confirmed FHA Assumable'
      : (c.isUmeFha ? 'Verified FHA (Loan Index)' : 'FHA Likely (Verify Clerk)');

    const slug = c.address.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const record = {
      id: `prop-${slug}`,
      batch: 'Broad Net',
      address: c.address, city: c.city, area: c.area, state: 'FL', zip: c.zip, county: c.county,
      propertyType: c.propertyType, isShortSale: false, interested: false,
      askingPrice: c.askingPrice, beds: c.beds, baths: c.baths, sqft: c.sqft, yearBuilt: c.yearBuilt,
      garageSpaces: c.garageSpaces ?? undefined, waterfront: Boolean(c.waterfront),
      dom: c.dom, hoaMonthly: c.hoaMonthly, mlsId: c.mlsId, listingUrl: c.listingUrl, photoUrl: c.photoUrl,
      apn: c.apn, altKey: c.altKey || null, ownerName: c.ownerName,
      ownerMailingAddress: c.ownerMailingAddress || `${c.address}, ${c.city}, FL ${c.zip}`,
      homesteaded: Boolean(c.homesteaded),
      realtorName: 'Verify on Listing Page', realtorBrokerage: '', realtorPhone: '',
      purchaseDate: c.purchaseDate, purchasePrice: c.purchasePrice || 0,
      ...(c.annualTax ? { annualTax: c.annualTax } : {}),
      loanType: 'FHA',
      fhaStatus,
      ...(c.verifiedInterestRate ? { verifiedInterestRate: c.verifiedInterestRate } : {}),
      ...(c.verifiedRemainingBalance ? { verifiedRemainingBalance: c.verifiedRemainingBalance } : {}),
      comps,
      status: 'New Lead',
      lastChecked: TODAY,
      notes: ''
    };

    const cm = computePropertyMetrics(record, { asOfDate: new Date() }).computed;

    // Route 1: Strict Snipe List
    const fitsSnipe = c.beds >= 2 && c.beds <= 3 && c.baths >= 2 && c.baths <= 3
      && c.sqft >= 1500 && c.sqft <= 2100 && c.hoaMonthly <= 350
      && cm.equityGapAtFMV <= 40000 && cm.remainingBalance <= 350000 && cm.fairMarketValue <= 355000;

    // Route 2: Broad Net (Confirmed FHA Assumable MLS OR Principal close to Conservative FMV <= $45k gap)
    const fitsBroad = !fitsSnipe && (c.isConfirmedFhaMls || (cm.equityGapAtFMV <= 45000 && cm.remainingBalance <= 415000));

    if (fitsSnipe) {
      record.batch = 'Snipe List';
      record.notes = `AUTO-DISCOVERED SNIPE (${TODAY})! Fits strict <=$40k gap & <=$350k single-income criteria (${fhaStatus}). Verify exact FHA terms & listing agent contact.`;
      newSnipes.push({ record, computed: cm });
    } else if (fitsBroad) {
      record.batch = 'Broad Net';
      record.notes = c.isConfirmedFhaMls
        ? `CONFIRMED FHA ASSUMABLE IN MLS REMARKS (${TODAY})! Added to Broad Net running list — contact listing agent to confirm exact balance & transfer terms.`
        : `BROAD NET OPPORTUNITY (${TODAY})! Remaining principal (~$${cm.remainingBalance.toLocaleString()}) is close to Conservative FMV ($${cm.fairMarketValue.toLocaleString()}) with $${cm.equityGapAtFMV.toLocaleString()} gap (${fhaStatus}).`;
      newBroad.push({ record, computed: cm });
    }
  }

  const allNew = [...newSnipes, ...newBroad];
  if (allNew.length > 0) {
    const updated = [...allNew.map(s => s.record), ...existing];
    fs.writeFileSync(PROPS_PATH, JSON.stringify(updated, null, 2));
    console.log(`APPENDED ${newSnipes.length} Snipe(s) + ${newBroad.length} Broad Net(s) to data/properties.json (new total: ${updated.length})!`);
  } else {
    console.log(`No brand-new Snipe or Broad Net listings matched today.`);
  }

  // Write dated morning report covering BOTH running lists
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const reportPath = path.join(REPORTS_DIR, `daily-snipe-${TODAY}.md`);
  const lines = [
    `# Daily 9AM FHA Assumption Radar Report — ${TODAY}`,
    ``,
    `- **Untracked Core Orlando Listings Scanned:** ${fresh.length}`,
    `- **New Snipe List Entries:** **${newSnipes.length}** (Strict ≤ $40k gap, ≤ $350k principal)`,
    `- **New Broad Net Entries:** **${newBroad.length}** (Principal ≈ FMV ≤ $45k gap or **Confirmed FHA Assumable** MLS)`,
    `- **Dashboard:** http://localhost:3006`,
    ``
  ];
  const addTable = (title, items) => {
    lines.push(`## ${title}`, ``);
    if (!items.length) { lines.push(`No new entries today.`, ``); return; }
    lines.push(`| Address | Area | Specs | Ask | Cons. FMV | Est. Bal | Rate | Gap @ FMV | Est. Mo | HOA | DOM | FHA Status |`, `| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |`);
    for (const { record: r, computed: c } of items) {
      lines.push(`| ${r.address} | ${r.area} (${r.zip}) | ${r.beds}/${r.baths} · ${r.sqft} SF | $${r.askingPrice.toLocaleString()} | $${c.fairMarketValue.toLocaleString()} | $${c.remainingBalance.toLocaleString()} | ${c.interestRate}% | $${c.equityGapAtFMV.toLocaleString()} | $${c.estimatedMonthlyCost.toLocaleString()} | $${r.hoaMonthly} | ${r.dom} | ${r.fhaStatus} |`);
    }
    lines.push(``);
  };
  addTable('New Snipe List Entries', newSnipes);
  addTable('New Broad Net Entries', newBroad);

  fs.writeFileSync(reportPath, lines.join('\n'));
  console.log(`Wrote dual-list morning report: ${reportPath}`);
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
  for (const d of [0.005, 0.012]) {
    try {
      const p = new URLSearchParams({ where: '1=1', geometry: `${c.lng-d},${c.lat-d},${c.lng+d},${c.lat+d}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'PHY_ADDR1,PHY_CITY,TOT_LVG_AR,ACT_YR_BLT,SALE_PRC1,SALE_YR1,SALE_MO1', resultRecordCount: '500', returnGeometry: 'false', f: 'json' });
      const j = await (await fetch(`https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query?${p}`, { signal: AbortSignal.timeout(10000) })).json();
      for (const a of (j.features || []).map(f => f.attributes).filter(a => a.PHY_ADDR1 && norm(a.PHY_ADDR1) !== norm(c.address) && Number(a.SALE_YR1) >= 2025 && Number(a.SALE_PRC1) >= 160000 && Number(a.SALE_PRC1) <= 500000 && Number(a.TOT_LVG_AR) >= minSf && Number(a.TOT_LVG_AR) <= maxSf).sort((a,b)=>(b.SALE_YR1*100+(b.SALE_MO1||0))-(a.SALE_YR1*100+(a.SALE_MO1||0)))) {
        if (seen.has(norm(a.PHY_ADDR1))) continue;
        const psf = a.SALE_PRC1 / a.TOT_LVG_AR;
        if (psf < 115 || psf > 320) continue;
        seen.add(norm(a.PHY_ADDR1));
        out.push({ address: a.PHY_ADDR1.trim(), city: a.PHY_CITY || c.city, sqft: Math.round(Number(a.TOT_LVG_AR)), yearBuilt: Number(a.ACT_YR_BLT)||undefined, salePrice: Math.round(Number(a.SALE_PRC1)), saleDate: `${a.SALE_YR1}-${String(a.SALE_MO1||1).padStart(2,'0')}`, pricePerSqft: Math.round(psf) });
        if (out.length >= 4) return out;
      }
    } catch {}
  }
  return out;
}

main().catch(e => { console.error(e); process.exit(1); });
