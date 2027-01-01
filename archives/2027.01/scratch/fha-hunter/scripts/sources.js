/**
 * Live Central Florida Public Data Connectors
 * - Florida Statewide Cadastral (DOR) ArcGIS REST API (Orange, Seminole, Lake Counties)
 * - Neighborhood Comparable Sales lookup (spatial radius + matching SqFt & DOR use code)
 */

const DOR_QUERY_URL = 'https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query';

const DOR_COUNTY_MAP = {
  58: 'Orange',
  69: 'Seminole',
  45: 'Lake',
  63: 'Polk'
};

function countyFromDorCode(coNo) {
  return DOR_COUNTY_MAP[Number(coNo)] || 'Orange';
}

function dorToOcpaPid(apn) {
  const clean = String(apn || '').replace(/[^0-9]/g, '');
  if (clean.length !== 15) return clean;
  return clean.slice(4, 6) + clean.slice(2, 4) + clean.slice(0, 2) + clean.slice(6);
}

/**
 * Fetch exact official Sales History directly from Orange County Property Appraiser (OCPA)
 * Solves the Florida DOR limitation where SALE_YR1 is 0 for sales older than ~2 years.
 */
async function fetchOcpaSalesHistory(apn) {
  try {
    const pid = dorToOcpaPid(apn);
    const url = `https://ocpaservices.ocpafl.org/Searches/ParcelInfoPrinterFriendly.aspx/PFSettings/AA1AB1AD1AE1BA1BB1BC1BD0BE1CA1CD1CB1CC1CE1DA1DB1EA1EB1EC1ED1EE1EG1EH1EI1MA1ZA1/PDF/False/PID/${pid}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return null;
    const html = await r.text();
    const txt = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const sIdx = txt.indexOf('Sales History');
    if (sIdx === -1) return null;
    const chunk = txt.slice(sIdx, sIdx + 600);
    const hit = [...chunk.matchAll(/(\d{2})\/(\d{2})\/(\d{4})\s+\$([\d,]+)/g)]
      .map(m => ({ date: `${m[3]}-${m[1]}-${m[2]}`, price: parseInt(m[4].replace(/,/g, ''), 10) }))
      .find(x => x.price >= 50000);
    return hit || null;
  } catch {
    return null;
  }
}

async function geocodeAddress(address, zip) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(`${address}, FL ${zip}`)}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'KannemFHAHunter/1.0' } });
  const j = await r.json();
  if (j?.[0]) return { lat: parseFloat(j[0].lat), lng: parseFloat(j[0].lon) };
  return null;
}

async function lookupFloridaParcel({ address, zip, lat, lng }) {
  const outFields = [
    'PARCELNO', 'PARCEL_ID', 'ALT_KEY', 'CO_NO',
    'OWN_NAME', 'OWN_ADDR1', 'OWN_CITY', 'OWN_STATE', 'OWN_ZIPCD',
    'PHY_ADDR1', 'PHY_CITY', 'PHY_ZIPCD',
    'JV', 'AV_SD', 'TV_SD', 'JV_HMSTD', 'TOT_LVG_AR', 'ACT_YR_BLT',
    'SALE_PRC1', 'SALE_YR1', 'SALE_MO1', 'OR_BOOK1', 'OR_PAGE1', 'CLERK_NO1',
    'SALE_PRC2', 'SALE_YR2', 'SALE_MO2', 'OR_BOOK2', 'OR_PAGE2', 'CLERK_NO2',
    'NBRHD_CD', 'DOR_UC'
  ].join(',');

  if ((!lat || !lng) && address && zip) {
    const geo = await geocodeAddress(address, zip).catch(() => null);
    if (geo) { lat = geo.lat; lng = geo.lng; }
  }

  if (lat && lng) {
    const d = 0.00035;
    const params = new URLSearchParams({
      where: '1=1',
      geometry: `${lng - d},${lat - d},${lng + d},${lat + d}`,
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields,
      returnGeometry: 'false',
      f: 'json'
    });
    const r = await fetch(`${DOR_QUERY_URL}?${params}`);
    const j = await r.json();
    const feats = (j.features || []).map(f => f.attributes);
    if (feats.length) {
      const num = (String(address || '').match(/^\d+/) || [''])[0];
      const match = num ? feats.find(a => a.PHY_ADDR1 && a.PHY_ADDR1.trim().startsWith(num + ' ')) : null;
      return { ...(match || feats[0]), _lat: lat, _lng: lng };
    }
  }

  return null;
}

/**
 * Pull comparable neighborhood recent sales from Florida DOR Cadastral
 * Uses fast spatial envelope (~0.6 mi radius) + similar SqFt (+/- 18%)
 */
async function fetchNeighborhoodComps({ coNo, dorUc, sqft, excludeParcel, lat, lng }) {
  if (!lat || !lng) return [];
  const minSqft = Math.round((sqft || 1700) * 0.82);
  const maxSqft = Math.round((sqft || 1700) * 1.18);
  const d = 0.009; // ~0.6 miles
  const outFields = 'PARCELNO,PHY_ADDR1,PHY_CITY,PHY_ZIPCD,TOT_LVG_AR,ACT_YR_BLT,SALE_PRC1,SALE_YR1,SALE_MO1,DOR_UC';

  let where = `SALE_YR1 >= 2024 AND SALE_PRC1 >= 150000 AND TOT_LVG_AR >= ${minSqft} AND TOT_LVG_AR <= ${maxSqft}`;
  if (dorUc) where += ` AND DOR_UC='${String(dorUc).replace(/'/g, "''")}'`;

  const params = new URLSearchParams({
    where,
    geometry: `${lng - d},${lat - d},${lng + d},${lat + d}`,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields,
    orderByFields: 'SALE_YR1 DESC, SALE_MO1 DESC',
    resultRecordCount: '15',
    returnGeometry: 'false',
    f: 'json'
  });

  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), 6000);
  try {
    const r = await fetch(`${DOR_QUERY_URL}?${params}`, { signal: ac.signal });
    const j = await r.json();
    clearTimeout(tm);
    const feats = (j.features || []).map(f => f.attributes).filter(a => a.PARCELNO !== excludeParcel);
    return feats.slice(0, 5).map(a => ({
      address: a.PHY_ADDR1 || 'Adjacent Parcel',
      city: a.PHY_CITY || '',
      sqft: Number(a.TOT_LVG_AR) || 0,
      yearBuilt: Number(a.ACT_YR_BLT) || null,
      salePrice: Number(a.SALE_PRC1) || 0,
      saleDate: `${a.SALE_YR1}-${String(a.SALE_MO1 || 1).padStart(2, '0')}`,
      pricePerSqft: a.TOT_LVG_AR ? Math.round(Number(a.SALE_PRC1) / Number(a.TOT_LVG_AR)) : 0,
      apn: a.PARCELNO
    }));
  } catch {
    clearTimeout(tm);
    return [];
  }
}

module.exports = {
  countyFromDorCode,
  dorToOcpaPid,
  fetchOcpaSalesHistory,
  lookupFloridaParcel,
  fetchNeighborhoodComps
};
