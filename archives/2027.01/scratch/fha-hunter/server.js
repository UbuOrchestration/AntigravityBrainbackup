const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const { runBackup, logFile } = require('./scripts/archiver');
const { computePropertyMetrics } = require('./scripts/finance');
const { lookupFloridaParcel, fetchNeighborhoodComps, fetchOcpaSalesHistory, countyFromDorCode } = require('./scripts/sources');

const app = express();
const PORT = process.env.PORT || 3006;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const dataDir = path.join(__dirname, 'data');
const archivesDir = path.join(__dirname, 'archives');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
if (!fs.existsSync(archivesDir)) fs.mkdirSync(archivesDir, { recursive: true });

const PROPS_FILE = path.join(dataDir, 'properties.json');
const CRITERIA_FILE = path.join(dataDir, 'criteria.json');
const DISMISSED_FILE = path.join(dataDir, 'dismissed.json');

function syncDismissedAddress(address, shouldDismiss) {
  if (!address) return;
  const key = String(address).toUpperCase().trim();
  if (!key) return;
  const dismissed = readJson(DISMISSED_FILE, []);
  const exists = dismissed.some(a => String(a).toUpperCase().trim() === key);
  if (shouldDismiss && !exists) {
    dismissed.push(key);
    writeJson(DISMISSED_FILE, dismissed);
  } else if (!shouldDismiss && exists) {
    writeJson(DISMISSED_FILE, dismissed.filter(a => String(a).toUpperCase().trim() !== key));
  }
}

const DEFAULT_CRITERIA = {
  cities: ['Winter Park', 'Alafaya', 'Sanford', 'Winter Garden', 'Oviedo', 'Clermont', 'Lake Mary', 'Winter Haven'],
  propertyTypes: ['Single Family', 'Townhome', 'Condo'],
  minBeds: 2,
  maxBeds: 3,
  minBaths: 2,
  maxBaths: 3,
  minSqft: 1500,
  maxSqft: 2100,
  maxHoa: 350,
  maxMonthlyCost: 3300,
  targetMonthlyLow: 2500,
  targetMonthlyHigh: 2800,
  maxEquityGap: 40000,
  equityGapBasis: 'fmv', // 'fmv' (negotiate to Fair Market Value) or 'ask'
  minDom: 30,
  fhaOnly: true,
  currentMarketRate: 6.65
};

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw || JSON.stringify(fallback));
  } catch (err) {
    console.error(`Error reading ${filePath}:`, err.message);
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

// Ensure default criteria file exists
if (!fs.existsSync(CRITERIA_FILE)) {
  writeJson(CRITERIA_FILE, DEFAULT_CRITERIA);
}

// Initial backup + 12-hour background snapshot
try { runBackup(); } catch (e) { console.error('Initial backup error:', e.message); }
setInterval(() => {
  try { runBackup(); } catch (e) { console.error('Scheduled backup error:', e.message); }
}, 12 * 60 * 60 * 1000);

// ================= API ENDPOINTS ================= //

app.get('/api/criteria', (req, res) => {
  res.json({ ...DEFAULT_CRITERIA, ...readJson(CRITERIA_FILE, DEFAULT_CRITERIA) });
});

app.put('/api/criteria', (req, res) => {
  const merged = { ...DEFAULT_CRITERIA, ...readJson(CRITERIA_FILE, DEFAULT_CRITERIA), ...req.body };
  writeJson(CRITERIA_FILE, merged);
  res.json(merged);
});

app.get('/api/properties', (req, res) => {
  const criteria = { ...DEFAULT_CRITERIA, ...readJson(CRITERIA_FILE, DEFAULT_CRITERIA) };
  const rawProps = readJson(PROPS_FILE, []);
  const enriched = rawProps.map(p => computePropertyMetrics(p, { currentMarketRate: criteria.currentMarketRate }));
  res.json({ properties: enriched, criteria });
});

app.post('/api/properties', (req, res) => {
  const props = readJson(PROPS_FILE, []);
  const criteria = { ...DEFAULT_CRITERIA, ...readJson(CRITERIA_FILE, DEFAULT_CRITERIA) };
  const item = {
    id: 'prop-' + Date.now(),
    status: 'New Lead',
    fhaStatus: 'Pending Clerk Verification',
    addedAt: new Date().toISOString().split('T')[0],
    lastChecked: new Date().toISOString().split('T')[0],
    ...req.body
  };
  props.unshift(item);
  writeJson(PROPS_FILE, props);
  res.status(201).json(computePropertyMetrics(item, { currentMarketRate: criteria.currentMarketRate }));
});

app.put('/api/properties/:id', (req, res) => {
  const props = readJson(PROPS_FILE, []);
  const criteria = { ...DEFAULT_CRITERIA, ...readJson(CRITERIA_FILE, DEFAULT_CRITERIA) };
  const idx = props.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Property not found' });
  const prevStatus = String(props[idx].status || '').toLowerCase();
  props[idx] = { ...props[idx], ...req.body, id: props[idx].id, lastChecked: new Date().toISOString().split('T')[0] };
  const nextStatus = String(props[idx].status || '').toLowerCase();
  if (nextStatus === 'passed') {
    syncDismissedAddress(props[idx].address, true);
  } else if (prevStatus === 'passed' && nextStatus !== 'passed') {
    syncDismissedAddress(props[idx].address, false);
  }
  writeJson(PROPS_FILE, props);
  res.json(computePropertyMetrics(props[idx], { currentMarketRate: criteria.currentMarketRate }));
});

app.delete('/api/properties/:id', (req, res) => {
  const props = readJson(PROPS_FILE, []);
  const removed = props.find(p => p.id === req.params.id);
  if (removed && removed.address) {
    syncDismissedAddress(removed.address, true);
  }
  writeJson(PROPS_FILE, props.filter(p => p.id !== req.params.id));
  res.json({ success: true });
});

// Live Florida DOR Cadastral + Comps Lookup
app.post('/api/dor/lookup', async (req, res) => {
  try {
    const { address, zip, lat, lng, sqft } = req.body;
    const dor = await lookupFloridaParcel({ address, zip, lat, lng });
    if (!dor) return res.status(404).json({ error: 'Parcel not found in Florida DOR Cadastral' });
    const comps = await fetchNeighborhoodComps({
      coNo: dor.CO_NO,
      dorUc: dor.DOR_UC,
      sqft: sqft || dor.TOT_LVG_AR,
      excludeParcel: dor.PARCELNO,
      lat: lat || dor._lat,
      lng: lng || dor._lng
    });
    const useSale2 = (Number(dor.SALE_PRC1) || 0) < 100000 && (Number(dor.SALE_PRC2) || 0) >= 100000;
    let saleDate = (useSale2 ? dor.SALE_YR2 : dor.SALE_YR1)
      ? `${useSale2 ? dor.SALE_YR2 : dor.SALE_YR1}-${String((useSale2 ? dor.SALE_MO2 : dor.SALE_MO1) || 1).padStart(2, '0')}`
      : '';
    let salePrc = Number(useSale2 ? dor.SALE_PRC2 : dor.SALE_PRC1) || 0;
    const county = countyFromDorCode(dor.CO_NO);
    if (county === 'Orange' && (!saleDate || salePrc < 50000)) {
      const ocpaSale = await fetchOcpaSalesHistory(dor.PARCELNO);
      if (ocpaSale) {
        saleDate = ocpaSale.date;
        salePrc = ocpaSale.price;
      }
    }
    res.json({
      apn: dor.PARCELNO,
      altKey: (dor.ALT_KEY || '').trim() || null,
      county,
      ownerName: dor.OWN_NAME,
      ownerMailingAddress: [dor.OWN_ADDR1, dor.OWN_CITY, dor.OWN_STATE, dor.OWN_ZIPCD].filter(Boolean).join(', '),
      purchaseDate: saleDate,
      purchasePrice: salePrc,
      justValue: Number(dor.JV) || 0,
      assessedValue: Number(dor.AV_SD) || 0,
      homesteaded: Number(dor.JV_HMSTD) > 0,
      orBook: ((useSale2 ? dor.OR_BOOK2 : dor.OR_BOOK1) || '').trim(),
      orPage: ((useSale2 ? dor.OR_PAGE2 : dor.OR_PAGE1) || '').trim(),
      clerkInstrument: ((useSale2 ? dor.CLERK_NO2 : dor.CLERK_NO1) || '').trim(),
      comps
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/archive/history', (req, res) => {
  res.json(readJson(logFile, []));
});

app.post('/api/archive/run', (req, res) => {
  try {
    res.json({ success: true, record: runBackup() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`FHA Hunter Dashboard running at http://localhost:${PORT}`);
});
