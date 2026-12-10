/**
 * Live Central Florida Public Data Connectors
 * - Florida Statewide Cadastral (DOR) ArcGIS REST API (Orange, Seminole, Lake Counties)
 * - Neighborhood Comparable Sales lookup (spatial radius + matching SqFt & DOR use code)
 */

const DOR_QUERY_URL = 'https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query';

const DOR_COUNTY_MAP = {
  58: 'Orange',
  69: 'Seminole',
  45: 'Lake'
};

function countyFromDorCode(coNo) {
  return DOR_COUNTY_MAP[Number(coNo)] || 'Orange';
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

  const r = await fetch(`${DOR_QUERY_URL}?${params}`);
  const j = await r.json();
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
}

module.exports = {
  countyFromDorCode,
  lookupFloridaParcel,
  fetchNeighborhoodComps
};
