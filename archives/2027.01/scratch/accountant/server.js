const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const multer = require('multer');
const { runBackup, logFile } = require('./scripts/archiver');

const app = express();
const PORT = process.env.PORT || 3005;

// Middleware
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Ensure upload, data, and archives paths exist
const dataDir = path.join(__dirname, 'data');
const uploadsDir = path.join(__dirname, 'uploads');
const archivesDir = path.join(__dirname, 'archives');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(archivesDir)) fs.mkdirSync(archivesDir, { recursive: true });

// Configure Multer for File Uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, file.fieldname + '-' + uniqueSuffix + ext);
  }
});
const upload = multer({ storage });

// Database File Paths
const TX_FILE = path.join(dataDir, 'transactions.json');
const PROMO_FILE = path.join(dataDir, 'promotions.json');
const STMT_FILE = path.join(dataDir, 'statements.json');
const OFFERS_FILE = path.join(dataDir, 'offers.json');
const CREDIT_FILE = path.join(dataDir, 'credit-opps.json');
const SUBS_FILE = path.join(dataDir, 'subscriptions.json');
const DDPROMO_FILE = path.join(dataDir, 'dd-promos.json');

// Helper DB Read/Write functions
function readDb(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data || '[]');
  } catch (err) {
    console.error(`Error reading file ${filePath}:`, err);
    return [];
  }
}

function writeDb(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error(`Error writing file ${filePath}:`, err);
    return false;
  }
}

// Perform initial boot backup
try {
  runBackup();
} catch (e) {
  console.error('Initial backup error:', e.message);
}

// Native in-process background backup (every 12 hours) - completely internal to Node.js, uses 0 AI tokens
const BACKUP_INTERVAL_MS = 12 * 60 * 60 * 1000;
setInterval(() => {
  try {
    runBackup();
  } catch (err) {
    console.error('Scheduled backup error:', err.message);
  }
}, BACKUP_INTERVAL_MS);

// ================= API ENDPOINTS ================= //

// 1. Dashboard Overview Stats & Interest-Free Radar Summary
app.get('/api/dashboard/stats', (req, res) => {
  const transactions = readDb(TX_FILE);
  const promotions = readDb(PROMO_FILE);
  const statements = readDb(STMT_FILE);
  const subscriptions = readDb(SUBS_FILE);

  const cycleToMonthly = (amt, cycle) => {
    const n = Number(amt) || 0;
    if (cycle === 'Annual') return n / 12;
    if (cycle === 'Quarterly') return n / 3;
    if (cycle === 'Weekly') return (n * 52) / 12;
    return n;
  };
  const activeSubs = subscriptions.filter(s => !['Paused', 'Cancelled'].includes(s.status));
  const monthlySubscriptionBurn = Math.round(activeSubs.reduce((sum, s) => sum + cycleToMonthly(s.amount, s.cycle), 0) * 100) / 100;

  let archiveHistory = [];
  if (fs.existsSync(logFile)) {
    try {
      archiveHistory = JSON.parse(fs.readFileSync(logFile, 'utf8'));
    } catch (e) {}
  }

  const totalSpent = transactions.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  
  // Category Habits calculation
  const categoryHabits = {};
  transactions.forEach(t => {
    const cat = t.category || 'Uncategorized';
    categoryHabits[cat] = (categoryHabits[cat] || 0) + Number(t.amount);
  });

  // Calculate Expiring Interest-Free 0% APR Promos
  const now = new Date();
  const warningDaysThreshold = 90; // Warn if expiring within 90 days or active balance exists
  const expiringInterestFreePromos = promotions.filter(p => {
    if (!p.isInterestFree || p.currentBalance <= 0) return false;
    const endDate = new Date(p.endDate);
    const diffDays = Math.ceil((endDate - now) / (1000 * 60 * 60 * 24));
    return diffDays <= warningDaysThreshold;
  }).map(p => {
    const endDate = new Date(p.endDate);
    const diffDays = Math.ceil((endDate - now) / (1000 * 60 * 60 * 24));
    const monthsRemaining = Math.max(1, Math.ceil(diffDays / 30));
    const requiredMonthlyPayoff = (p.currentBalance / monthsRemaining).toFixed(2);
    return {
      ...p,
      daysRemaining: diffDays,
      monthsRemaining,
      requiredMonthlyPayoff
    };
  });

  res.json({
    totalSpent,
    totalTransactions: transactions.length,
    activePromotionsCount: promotions.length,
    expiringInterestFreeCount: expiringInterestFreePromos.length,
    expiringInterestFreePromos,
    archivedStatementsCount: statements.length,
    activeSubscriptionsCount: activeSubs.length,
    monthlySubscriptionBurn,
    categoryHabits,
    lastBackup: archiveHistory.length > 0 ? archiveHistory[0] : null
  });
});

// 2. Transactions API
app.get('/api/transactions', (req, res) => {
  res.json(readDb(TX_FILE));
});

app.post('/api/transactions', (req, res) => {
  const transactions = readDb(TX_FILE);
  const newTx = {
    id: 'tx-' + Date.now(),
    date: req.body.date || new Date().toISOString().split('T')[0],
    merchant: req.body.merchant || 'Unknown Merchant',
    category: req.body.category || 'General',
    amount: parseFloat(req.body.amount) || 0,
    account: req.body.account || 'Checking / Card',
    indexedTag: req.body.indexedTag || 'General',
    receiptAttached: Boolean(req.body.receiptAttached),
    notes: req.body.notes || ''
  };
  transactions.unshift(newTx);
  writeDb(TX_FILE, transactions);
  res.status(201).json(newTx);
});

app.delete('/api/transactions/:id', (req, res) => {
  let transactions = readDb(TX_FILE);
  transactions = transactions.filter(t => t.id !== req.params.id);
  writeDb(TX_FILE, transactions);
  res.json({ success: true });
});

// 3. Promotions API (Card/Checking Promos + 0% APR Interest-Free Radar)
app.get('/api/promotions', (req, res) => {
  res.json(readDb(PROMO_FILE));
});

app.post('/api/promotions', (req, res) => {
  const promotions = readDb(PROMO_FILE);
  const newPromo = {
    id: 'promo-' + Date.now(),
    title: req.body.title || 'New Promotion',
    institution: req.body.institution || 'Bank',
    type: req.body.type || 'Credit Card Bonus',
    bonusValue: req.body.bonusValue || '$0',
    currentBalance: parseFloat(req.body.currentBalance) || 0,
    startDate: req.body.startDate || new Date().toISOString().split('T')[0],
    endDate: req.body.endDate || '',
    isInterestFree: Boolean(req.body.isInterestFree),
    monthlyMinPayment: parseFloat(req.body.monthlyMinPayment) || 0,
    minSpendRequired: parseFloat(req.body.minSpendRequired) || 0,
    currentSpend: parseFloat(req.body.currentSpend) || 0,
    status: req.body.status || 'Active',
    notes: req.body.notes || ''
  };
  promotions.unshift(newPromo);
  writeDb(PROMO_FILE, promotions);
  res.status(201).json(newPromo);
});

app.put('/api/promotions/:id', (req, res) => {
  const promotions = readDb(PROMO_FILE);
  const idx = promotions.findIndex(p => p.id === req.params.id);
  if (idx !== -1) {
    promotions[idx] = { ...promotions[idx], ...req.body };
    writeDb(PROMO_FILE, promotions);
    return res.json(promotions[idx]);
  }
  res.status(404).json({ error: 'Promotion not found' });
});

app.delete('/api/promotions/:id', (req, res) => {
  let promotions = readDb(PROMO_FILE);
  promotions = promotions.filter(p => p.id !== req.params.id);
  writeDb(PROMO_FILE, promotions);
  res.json({ success: true });
});

// 4. Statements Archive API
app.get('/api/statements', (req, res) => {
  res.json(readDb(STMT_FILE));
});

app.post('/api/statements', upload.single('statementFile'), (req, res) => {
  const statements = readDb(STMT_FILE);
  const fileName = req.file ? req.file.filename : (req.body.fileName || 'document_statement.pdf');
  
  const newStmt = {
    id: 'stmt-' + Date.now(),
    institution: req.body.institution || 'Financial Institution',
    accountName: req.body.accountName || 'Account',
    period: req.body.period || 'Current Period',
    totalBalance: parseFloat(req.body.totalBalance) || 0,
    minimumDue: parseFloat(req.body.minimumDue) || 0,
    dueDate: req.body.dueDate || '',
    indexedChargesCount: parseInt(req.body.indexedChargesCount) || 0,
    fileName: fileName,
    archivedDate: new Date().toISOString().split('T')[0],
    notes: req.body.notes || ''
  };

  statements.unshift(newStmt);
  writeDb(STMT_FILE, statements);
  res.status(201).json(newStmt);
});

app.delete('/api/statements/:id', (req, res) => {
  let statements = readDb(STMT_FILE);
  statements = statements.filter(s => s.id !== req.params.id);
  writeDb(STMT_FILE, statements);
  res.json({ success: true });
});

// 5. Archiver Automated Backup API
app.get('/api/archive/history', (req, res) => {
  if (fs.existsSync(logFile)) {
    try {
      return res.json(JSON.parse(fs.readFileSync(logFile, 'utf8')));
    } catch (e) {}
  }
  res.json([]);
});

app.post('/api/archive/run', (req, res) => {
  try {
    const record = runBackup();
    res.json({ success: true, record });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Offer Radar (bank offers) & Credit Opportunities (card promos) - generic CRUD
function mountCollection(route, file, prefix) {
  app.get(route, (req, res) => res.json(readDb(file)));
  app.post(route, (req, res) => {
    const items = readDb(file);
    const item = { ...req.body, id: prefix + '-' + Date.now(), lastChecked: new Date().toISOString().split('T')[0], status: req.body.status || 'Watching' };
    items.unshift(item);
    writeDb(file, items);
    res.status(201).json(item);
  });
  app.put(route + '/:id', (req, res) => {
    const items = readDb(file);
    const idx = items.findIndex(i => i.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    items[idx] = { ...items[idx], ...req.body, id: items[idx].id };
    writeDb(file, items);
    res.json(items[idx]);
  });
  app.delete(route + '/:id', (req, res) => {
    writeDb(file, readDb(file).filter(i => i.id !== req.params.id));
    res.json({ success: true });
  });
}
mountCollection('/api/offers', OFFERS_FILE, 'offer');
mountCollection('/api/credit-opps', CREDIT_FILE, 'cc');
mountCollection('/api/dd-promos', DDPROMO_FILE, 'dd');

// 6b. Subscriptions Tracker API
app.get('/api/subscriptions', (req, res) => res.json(readDb(SUBS_FILE)));

app.post('/api/subscriptions', (req, res) => {
  const subs = readDb(SUBS_FILE);
  const b = req.body || {};
  const service = String(b.service || '').trim();
  const amount = Math.round((parseFloat(b.amount) || 0) * 100) / 100;
  if (!service) return res.status(400).json({ error: 'Service name is required' });
  const sub = {
    id: 'sub-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    service,
    amount,
    cycle: b.cycle || 'Monthly',
    withdrawalDate: String(b.withdrawalDate || '').trim(),
    withdrawalDay: b.withdrawalDay ? parseInt(b.withdrawalDay, 10) : null,
    card: String(b.card || '').trim() || 'Unspecified Card',
    category: String(b.category || 'Subscriptions').trim(),
    status: b.status || 'Active',
    notes: String(b.notes || '').trim(),
    createdAt: new Date().toISOString().split('T')[0]
  };
  subs.unshift(sub);
  writeDb(SUBS_FILE, subs);
  res.status(201).json(sub);
});

app.put('/api/subscriptions/:id', (req, res) => {
  const subs = readDb(SUBS_FILE);
  const idx = subs.findIndex(s => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Subscription not found' });
  const patch = { ...req.body };
  if (patch.amount !== undefined) patch.amount = Math.round((parseFloat(patch.amount) || 0) * 100) / 100;
  if (patch.withdrawalDay !== undefined) patch.withdrawalDay = patch.withdrawalDay ? parseInt(patch.withdrawalDay, 10) : null;
  subs[idx] = { ...subs[idx], ...patch, id: subs[idx].id };
  writeDb(SUBS_FILE, subs);
  res.json(subs[idx]);
});

app.delete('/api/subscriptions/:id', (req, res) => {
  writeDb(SUBS_FILE, readDb(SUBS_FILE).filter(s => s.id !== req.params.id));
  res.json({ success: true });
});

// 7. Statement import (local CSV parsing; no AI/tokens) + analytics
const { parseStatement, analytics, dupKey } = require('./scripts/importer');
const inboxDir = path.join(__dirname, 'inbox');
if (!fs.existsSync(inboxDir)) fs.mkdirSync(inboxDir, { recursive: true });
const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 20 } });

function buildPreview(files) {
  const existing = new Set(readDb(TX_FILE).map(dupKey));
  const seen = new Set();
  const result = { files: [], rows: [], skipped: 0, errors: [] };
  files.forEach(f => {
    const acct = path.basename(f.name, path.extname(f.name));
    const p = parseStatement(f.text, acct);
    result.files.push({ name: f.name, parsed: p.rows.length, skipped: p.skipped, errors: p.errors.length });
    result.skipped += p.skipped;
    p.errors.forEach(e => result.errors.push(`${f.name}: ${e}`));
    p.rows.forEach(r => {
      const k = dupKey(r);
      result.rows.push({ ...r, duplicate: existing.has(k) || seen.has(k) });
      seen.add(k);
    });
  });
  return result;
}

app.get('/api/import/inbox', (req, res) => {
  res.json(fs.readdirSync(inboxDir).filter(f => /\.(csv|tsv|txt)$/i.test(f)));
});

app.post('/api/import/preview', importUpload.array('files', 20), (req, res) => {
  let files = [];
  if (req.query.source === 'inbox') {
    files = fs.readdirSync(inboxDir).filter(f => /\.(csv|tsv|txt)$/i.test(f))
      .map(f => ({ name: f, text: fs.readFileSync(path.join(inboxDir, f), 'utf8') }));
  } else {
    files = (req.files || []).map(f => ({ name: f.originalname, text: f.buffer.toString('utf8') }));
  }
  if (!files.length) return res.status(400).json({ error: 'No CSV files found.' });
  res.json(buildPreview(files));
});

app.post('/api/import/commit', (req, res) => {
  const incoming = Array.isArray(req.body.rows) ? req.body.rows : [];
  const isTest = Boolean(req.body.test);
  const txs = readDb(TX_FILE);
  const keys = new Set(txs.map(dupKey));
  const batchId = 'batch-' + Date.now();
  let added = 0, dupes = 0;
  incoming.forEach((r, i) => {
    const amount = Math.round(parseFloat(r.amount) * 100) / 100;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') || !(amount > 0)) return;
    const t = {
      id: `tx-${Date.now()}-${i}`, date: r.date, merchant: String(r.merchant || 'Unknown Merchant').slice(0, 120),
      category: String(r.category || 'Uncategorized').slice(0, 60), amount,
      account: String(r.account || 'Imported').slice(0, 60), indexedTag: isTest ? 'TEST' : 'Imported',
      receiptAttached: false, notes: '', test: isTest, batchId
    };
    if (keys.has(dupKey(t))) { dupes++; return; }
    keys.add(dupKey(t));
    txs.unshift(t);
    added++;
  });
  writeDb(TX_FILE, txs);
  res.json({ added, duplicatesSkipped: dupes, batchId });
});

app.delete('/api/import/test', (req, res) => {
  const txs = readDb(TX_FILE);
  const kept = txs.filter(t => !t.test);
  writeDb(TX_FILE, kept);
  res.json({ removed: txs.length - kept.length });
});

app.get('/api/analytics', (req, res) => {
  let txs = readDb(TX_FILE);
  if (req.query.includeTest === '0') txs = txs.filter(t => !t.test);
  if (req.query.onlyTest === '1') txs = txs.filter(t => t.test);
  res.json({ ...analytics(txs), testCount: readDb(TX_FILE).filter(t => t.test).length });
});

app.listen(PORT, () => {
  console.log(`Accountant Dashboard Server running at http://localhost:${PORT}`);
});
