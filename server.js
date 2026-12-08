const path = require('path');
const express = require('express');
const { CATEGORIES, normalizeArabic } = require('./lib/parser');
const {
  getSettings,
  saveSettings,
  getProducts,
  saveProducts,
  computeEffectiveProduct,
  toCsv,
} = require('./lib/store');
const { syncFromTelegram } = require('./lib/scraper');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let syncInProgress = false;
let cancelRequested = false;
let syncState = {
  running: false,
  phase: 'idle',
  mode: null,
  fromDate: null,
  toDate: null,
  startedAt: null,
  finishedAt: null,
  pagesFetched: 0,
  maxPages: 0,
  scannedPosts: 0,
  matchedInRange: 0,
  added: 0,
  updated: 0,
  currentDate: null,
  imagesDone: 0,
  imagesTotal: 0,
  totalProducts: 0,
  message: '',
  error: null,
};

// GET /api/products
app.get('/api/products', (req, res) => {
  const settings = getSettings();
  const raw = getProducts();
  const isAdmin = req.query.admin === '1';

  let list = raw.map((p) => computeEffectiveProduct(p, settings));

  if (!isAdmin) {
    list = list.filter((p) => !p.hidden);
  }

  // Filter by search query (Arabic-normalized, matches title, code, description, category)
  const q = (req.query.q || '').trim();
  if (q) {
    const nq = normalizeArabic(q);
    list = list.filter((p) => {
      const haystack = normalizeArabic(
        `${p.effectiveTitle} ${p.code} ${p.description} ${p.effectiveCategory}`
      );
      return haystack.includes(nq);
    });
  }

  // Filter by category
  const category = (req.query.category || '').trim();
  if (category && category !== 'الكل') {
    list = list.filter((p) => p.effectiveCategory === category);
  }

  // Filter by offers only
  if (req.query.offers === '1') {
    list = list.filter((p) => p.isOffer || p.effectiveDiscountPercent > 0);
  }

  // Filter by imported only
  if (req.query.imported === '1') {
    list = list.filter((p) => p.isImported);
  }

  // Filter by inStock
  if (req.query.inStock === '1') {
    list = list.filter((p) => p.inStock !== false);
  }

  // Admin-specific status filter
  if (isAdmin && req.query.status) {
    if (req.query.status === 'hidden') list = list.filter((p) => p.hidden);
    if (req.query.status === 'visible') list = list.filter((p) => !p.hidden);
    if (req.query.status === 'out_of_stock') list = list.filter((p) => p.inStock === false);
    if (req.query.status === 'featured') list = list.filter((p) => p.featured);
  }

  // Filter by date range (YYYY-MM-DD in Egypt +02:00)
  const fromDate = (req.query.fromDate || '').trim();
  const toDate = (req.query.toDate || '').trim();
  if (fromDate) {
    const fromMs = new Date(`${fromDate}T00:00:00+02:00`).getTime();
    if (!isNaN(fromMs)) {
      list = list.filter((p) => p.date && new Date(p.date).getTime() >= fromMs);
    }
  }
  if (toDate) {
    const toMs = new Date(`${toDate}T23:59:59.999+02:00`).getTime();
    if (!isNaN(toMs)) {
      list = list.filter((p) => p.date && new Date(p.date).getTime() <= toMs);
    }
  }

  // Filter by price range
  const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
  const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
  if (minPrice !== null && !isNaN(minPrice)) {
    list = list.filter((p) => p.effectivePrice !== null && p.effectivePrice >= minPrice);
  }
  if (maxPrice !== null && !isNaN(maxPrice)) {
    list = list.filter((p) => p.effectivePrice !== null && p.effectivePrice <= maxPrice);
  }

  // Sorting
  const sort = req.query.sort || 'newest';
  if (sort === 'price_asc') {
    list.sort((a, b) => (a.effectivePrice ?? 9e9) - (b.effectivePrice ?? 9e9));
  } else if (sort === 'price_desc') {
    list.sort((a, b) => (b.effectivePrice ?? -1) - (a.effectivePrice ?? -1));
  } else if (sort === 'discount') {
    list.sort((a, b) => (b.effectiveDiscountPercent || 0) - (a.effectiveDiscountPercent || 0));
  } else if (sort === 'featured') {
    list.sort((a, b) => Number(b.featured) - Number(a.featured) || b.messageId - a.messageId);
  } else {
    list.sort((a, b) => Number(b.featured) - Number(a.featured) || b.messageId - a.messageId);
  }

  res.json({
    total: list.length,
    products: list,
  });
});

// GET /api/meta (categories, stats, public settings)
app.get('/api/meta', (req, res) => {
  const settings = getSettings();
  const raw = getProducts();
  const effective = raw.map((p) => computeEffectiveProduct(p, settings));
  const visible = effective.filter((p) => !p.hidden);

  const catCounts = {};
  for (const cat of CATEGORIES) catCounts[cat] = 0;
  for (const p of visible) {
    catCounts[p.effectiveCategory] = (catCounts[p.effectiveCategory] || 0) + 1;
  }

  const prices = visible.map((p) => p.effectivePrice).filter((n) => n !== null && n > 0);
  const minPrice = prices.length ? Math.min(...prices) : 0;
  const maxPrice = prices.length ? Math.max(...prices) : 10000;

  res.json({
    settings,
    categories: Object.entries(catCounts)
      .filter(([, count]) => count > 0)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    allCategories: CATEGORIES,
    stats: {
      totalAll: effective.length,
      totalVisible: visible.length,
      totalHidden: effective.length - visible.length,
      totalOffers: visible.filter((p) => p.isOffer || p.effectiveDiscountPercent > 0).length,
      totalOutOfStock: effective.filter((p) => p.inStock === false).length,
      minPrice,
      maxPrice,
    },
    syncInProgress,
  });
});

// PUT /api/settings
app.put('/api/settings', (req, res) => {
  const allowed = [
    'storeName',
    'storeTagline',
    'channelUsername',
    'whatsappNumber',
    'markupType',
    'markupValue',
    'roundTo',
  ];
  const patch = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }
  const updated = saveSettings(patch);
  res.json({ ok: true, settings: updated });
});

// PATCH /api/products/:id
app.patch('/api/products/:id', (req, res) => {
  const products = getProducts();
  const idx = products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'المنتج غير موجود' });

  const allowed = [
    'hidden',
    'inStock',
    'featured',
    'customTitle',
    'customPrice',
    'customOldPrice',
    'customCategory',
    'notes',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      products[idx][key] = req.body[key];
    }
  }
  saveProducts(products);
  const settings = getSettings();
  res.json({ ok: true, product: computeEffectiveProduct(products[idx], settings) });
});

// POST /api/products/bulk
app.post('/api/products/bulk', (req, res) => {
  const { ids, action, value } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'اختر منتجاً واحداً على الأقل' });
  }
  const idSet = new Set(ids.map(String));
  let products = getProducts();

  if (action === 'delete') {
    products = products.filter((p) => !idSet.has(p.id));
  } else {
    products = products.map((p) => {
      if (!idSet.has(p.id)) return p;
      if (action === 'hide') return { ...p, hidden: true };
      if (action === 'show') return { ...p, hidden: false };
      if (action === 'in_stock') return { ...p, inStock: true };
      if (action === 'out_of_stock') return { ...p, inStock: false };
      if (action === 'category' && value) return { ...p, customCategory: value };
      return p;
    });
  }

  saveProducts(products);
  res.json({ ok: true, affected: idSet.size });
});

// GET /api/sync/status
app.get('/api/sync/status', (req, res) => {
  const now = Date.now();
  const elapsedMs = syncState.startedAt
    ? (syncState.running ? now : syncState.finishedAt || now) - syncState.startedAt
    : 0;
  res.json({
    ...syncState,
    elapsedMs,
  });
});

// POST /api/sync/cancel
app.post('/api/sync/cancel', (req, res) => {
  if (!syncInProgress) {
    return res.json({ ok: true, message: 'لا توجد عملية سحب جارية' });
  }
  cancelRequested = true;
  syncState.message = 'جاري إيقاف السحب وحفظ ما تم سحبه...';
  res.json({ ok: true });
});

// POST /api/sync (starts background sync immediately; frontend polls /api/sync/status)
app.post('/api/sync', (req, res) => {
  if (syncInProgress) {
    return res.status(409).json({ error: 'عملية سحب جارية بالفعل، انتظر لحظات...' });
  }
  const mode = req.body?.mode || 'latest';
  const targetCount = Math.min(300, Math.max(20, Number(req.body?.targetCount) || 100));
  const fromDate = req.body?.fromDate || null;
  const toDate = req.body?.toDate || null;
  const channel = req.body?.channel || null;

  syncInProgress = true;
  cancelRequested = false;
  syncState = {
    running: true,
    phase: 'fetching',
    mode,
    fromDate,
    toDate,
    startedAt: Date.now(),
    finishedAt: null,
    pagesFetched: 0,
    maxPages: 0,
    scannedPosts: 0,
    matchedInRange: 0,
    added: 0,
    updated: 0,
    currentDate: null,
    imagesDone: 0,
    imagesTotal: 0,
    totalProducts: getProducts().length,
    message: 'جاري بدء السحب من التليجرام...',
    error: null,
  };

  syncFromTelegram({
    mode,
    targetCount,
    fromDate,
    toDate,
    channel,
    onProgress: (patch) => {
      syncState = { ...syncState, ...patch };
    },
    shouldCancel: () => cancelRequested,
  })
    .then((result) => {
      syncState = {
        ...syncState,
        ...result,
        running: false,
        finishedAt: Date.now(),
        phase: result.cancelled ? 'cancelled' : 'done',
      };
    })
    .catch((err) => {
      console.error('Sync failed:', err);
      syncState = {
        ...syncState,
        running: false,
        finishedAt: Date.now(),
        phase: 'error',
        error: err.message,
        message: `فشل السحب من التليجرام: ${err.message}`,
      };
    })
    .finally(() => {
      syncInProgress = false;
      cancelRequested = false;
    });

  res.json({ ok: true, started: true });
});

// GET /api/export/csv
app.get('/api/export/csv', (req, res) => {
  const settings = getSettings();
  const products = getProducts();
  const csv = toCsv(products, settings);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="elshater-products.csv"');
  res.send(csv);
});

app.listen(PORT, () => {
  console.log(`ElShater Store server running at http://localhost:${PORT}`);
});
