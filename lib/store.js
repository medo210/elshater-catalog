const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const DEFAULT_SETTINGS = {
  storeName: 'الشاطر للأدوات المنزلية',
  storeTagline: 'أجمل أطقم المطبخ والأدوات المنزلية المستوردة بأفضل الأسعار',
  channelUsername: 'kayanelshater',
  whatsappNumber: '', // e.g. 201001234567
  markupType: 'none', // 'none' | 'percent' | 'fixed'
  markupValue: 0,
  roundTo: 0, // 0, 5, 10
  lastSyncAt: null,
  oldestMessageId: null,
  newestMessageId: null,
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`Error reading ${filePath}:`, err.message);
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDir();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function getSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE, {}) };
}

function saveSettings(partial) {
  const updated = { ...getSettings(), ...partial };
  writeJsonAtomic(SETTINGS_FILE, updated);
  return updated;
}

function getProducts() {
  return readJson(PRODUCTS_FILE, []);
}

function saveProducts(products) {
  // Always keep sorted newest first by messageId
  const sorted = [...products].sort((a, b) => (b.messageId || 0) - (a.messageId || 0));
  writeJsonAtomic(PRODUCTS_FILE, sorted);
  return sorted;
}

function applyMarkup(basePrice, settings) {
  if (basePrice === null || basePrice === undefined || isNaN(basePrice)) return null;
  let price = Number(basePrice);
  const val = Number(settings.markupValue) || 0;

  if (settings.markupType === 'percent' && val !== 0) {
    price = price * (1 + val / 100);
  } else if (settings.markupType === 'fixed' && val !== 0) {
    price = price + val;
  }

  const roundTo = Number(settings.roundTo) || 0;
  if (roundTo > 0) {
    price = Math.ceil(price / roundTo) * roundTo;
  } else {
    price = Math.round(price);
  }
  return Math.max(0, price);
}

function computeEffectiveProduct(p, settings) {
  const title = (p.customTitle && p.customTitle.trim()) || p.title;
  const category = (p.customCategory && p.customCategory.trim()) || p.category;

  const hasCustomPrice =
    p.customPrice !== null && p.customPrice !== undefined && p.customPrice !== '';
  const effectivePrice = hasCustomPrice
    ? Number(p.customPrice)
    : applyMarkup(p.price, settings);

  const hasCustomOld =
    p.customOldPrice !== null && p.customOldPrice !== undefined && p.customOldPrice !== '';
  let effectiveOldPrice = hasCustomOld
    ? Number(p.customOldPrice)
    : p.oldPrice
      ? applyMarkup(p.oldPrice, settings)
      : null;

  if (effectiveOldPrice && effectivePrice && effectiveOldPrice <= effectivePrice) {
    effectiveOldPrice = null;
  }

  const discountPercent =
    effectivePrice && effectiveOldPrice && effectiveOldPrice > effectivePrice
      ? Math.round(((effectiveOldPrice - effectivePrice) / effectiveOldPrice) * 100)
      : 0;

  return {
    ...p,
    effectiveTitle: title,
    effectiveCategory: category,
    effectivePrice,
    effectiveOldPrice,
    effectiveDiscountPercent: discountPercent,
    displayImages: p.images && p.images.length > 0 ? p.images : p.remoteImages || [],
  };
}

function toCsv(products, settings) {
  const headers = [
    'الكود',
    'اسم المنتج',
    'القسم',
    'السعر الأصلي (القناة)',
    'السعر النهائي (الموقع)',
    'السعر قبل الخصم',
    'نسبة الخصم %',
    'عرض؟',
    'مستورد؟',
    'متوفر؟',
    'مخفي؟',
    'رابط التليجرام',
    'تاريخ النشر',
  ];

  const escape = (val) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };

  const rows = products.map((p) => {
    const ep = computeEffectiveProduct(p, settings);
    return [
      ep.code,
      ep.effectiveTitle,
      ep.effectiveCategory,
      ep.price ?? '',
      ep.effectivePrice ?? '',
      ep.effectiveOldPrice ?? '',
      ep.effectiveDiscountPercent || '',
      ep.isOffer ? 'نعم' : 'لا',
      ep.isImported ? 'نعم' : 'لا',
      ep.inStock ? 'نعم' : 'لا',
      ep.hidden ? 'نعم' : 'لا',
      ep.telegramUrl,
      ep.date || '',
    ].map(escape).join(',');
  });

  // UTF-8 BOM for proper Arabic display in Microsoft Excel
  return '\uFEFF' + [headers.map(escape).join(','), ...rows].join('\r\n');
}

module.exports = {
  getSettings,
  saveSettings,
  getProducts,
  saveProducts,
  applyMarkup,
  computeEffectiveProduct,
  toCsv,
};
