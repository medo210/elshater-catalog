// Arabic product text parser for ElShater Telegram channel posts

const ARABIC_DIGITS = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

function toWesternDigits(str = '') {
  return String(str).replace(/[٠-٩]/g, (d) => ARABIC_DIGITS[d] || d);
}

function normalizeArabic(str = '') {
  return toWesternDigits(str)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .trim();
}

const CATEGORIES = [
  {
    name: 'أطقم حلل وطهي',
    keywords: [
      'حلة', 'حله', 'حلل', 'كسرولة', 'كسروله', 'طاسة', 'طاسه', 'مقلاية', 'مقلايه',
      'جريل', 'ووك', 'طاجن', 'طواجن', 'صينية فرن', 'صينيه فرن', 'جرانيت', 'تيفال',
      'سيراميك', 'استانلس طهي', 'لبانة', 'لبانه', 'قدر', 'براد', 'كنكة', 'كنكه',
    ],
  },
  {
    name: 'أطقم سفرة وشاي وجاتوه',
    keywords: [
      'سفرة', 'سفره', 'جاتوه', 'شاي', 'عشاء', 'بورسلين', 'اركوبال', 'أركوبال',
      'اركوبيركس', 'أركوبيركس', 'صيني', 'طبق', 'اطباق', 'أطباق', 'بولة', 'بوله',
      'فنجان', 'فناجين', 'طقم قهوة', 'طقم قهوه', 'خشاف', 'طقم تقديم',
    ],
  },
  {
    name: 'معالق وشوك وسكاكين',
    keywords: [
      'معالق', 'ملاعق', 'ملعقة', 'ملعقه', 'شوك', 'سكاكين', 'سكين', 'سكينة', 'سكينه',
      'طقم توزيع', 'توزيع', 'مغرفة', 'مقوار', 'مبشرة', 'مبشره', 'مقص مطبخ', 'ساطور',
    ],
  },
  {
    name: 'كاسات وأكواب وزمزميات',
    keywords: [
      'كاس', 'كاسات', 'كأس', 'كوب', 'اكواب', 'أكواب', 'كوبايات', 'كوباية', 'مج', 'مجات',
      'ترمس', 'زمزمية', 'زمزميه', 'زجاجة', 'زجاجه', 'زجاجات', 'قارورة', 'دورق', 'شفشق',
      'شوب', 'شوبات', 'استكانة', 'كوستر',
    ],
  },
  {
    name: 'توابل ومنظمات وحافظات',
    keywords: [
      'توابل', 'بهارات', 'منظم', 'منظمات', 'ثلاجة', 'ثلاجه', 'تلاجة', 'تلاجه',
      'حافظة', 'حافظه', 'علب', 'علبة', 'علبه', 'برطمان', 'برطمانات', 'صفاية', 'صفايه',
      'مطبقية', 'مطبخيه', 'باسكت', 'سلة', 'سله', 'لانش بوكس', 'تخزين', 'زيت', 'خل',
    ],
  },
  {
    name: 'أجهزة كهربائية ومفارم',
    keywords: [
      'خلاط', 'كبة', 'كبه', 'مضرب', 'مفرمة', 'مفرمه', 'كاتل', 'غلاية', 'غلايه',
      'ميكروويف', 'قلاية', 'قلايه', 'اير فراير', 'سخان', 'مكواة', 'مكواه',
      'كهرباء', 'كهربائي', 'كهربائيه', 'وات', 'شواية', 'شوايه', 'توستر', 'وافل',
      'صانع', 'ماكينة', 'ماكينه', 'عصارة', 'عصاره', 'هاند بلندر', 'مطحنة', 'مطحنه',
    ],
  },
  {
    name: 'مستلزمات منزل وحمام',
    keywords: [
      'منشر', 'سلم', 'حمام', 'ممسحة', 'ممسحه', 'جردل', 'مشمع', 'فوط', 'فوطة',
      'مفرش', 'مفارش', 'سجادة', 'سجاده', 'دواسة', 'دواسه', 'شماعة', 'شماعات',
      'ستارة', 'ستاره', 'ترولي', 'ترابيزة', 'ترابيزه', 'كرسي', 'بوف', 'جزامة', 'جزامه',
    ],
  },
  {
    name: 'تقديم وديكور',
    keywords: [
      'شيالة', 'شياله', 'صينية', 'صينيه', 'صواني', 'بونبونيرة', 'بونبونيره',
      'فازة', 'فازه', 'شمعدان', 'ديكور', 'كريستال', 'انتيك', 'أنتيك', 'ساعة', 'ساعه',
      'برواز', 'مراية', 'مرايه', 'تابلوه', 'مبخرة', 'مبخره',
    ],
  },
];

function classifyCategory(text) {
  const norm = normalizeArabic(text);
  for (const cat of CATEGORIES) {
    for (const kw of cat.keywords) {
      if (norm.includes(normalizeArabic(kw))) {
        return cat.name;
      }
    }
  }
  return 'أخرى';
}

function stripEmojisAndDecor(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#\d+;/g, ' ')
    .replace(/[\u00A9\u00AE\u2122\u203C\u2049\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
    .replace(/^[\s•·\-–—:*#!؟]+/, '')
    .replace(/[\s•·\-–—:*#!؟]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isGreetingOrFillerLine(line = '') {
  const raw = String(line);
  // Skip lines that are hashtags (even if preceded by emojis like "🌸✨ #شياكة_بيتك_من_الشاطر")
  if (/(?:^|\s)#[^\s]+/.test(raw) && raw.replace(/#[^\s]+/g, '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\s•·\-–—:*#!؟]/gu, '').length < 4) {
    return true;
  }
  const norm = normalizeArabic(stripEmojisAndDecor(raw)).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return true;
  if (/^(جديد|جديدنا|حصري|حصريا|وصل|وصل\s*حديثا|تريند|التريند|مفاجاه|عرض|عروض|عرض\s*خاص|عرض\s*الشاطر|عروض\s*الشاطر|عرض\s*اليوم|عروض\s*اليوم|عروض\s*رمضان|رمضان\s*كريم|كل\s*عام\s*وانتم\s*بخير|كل\s*سنه\s*وانتم\s*طيبين|جمعه\s*مباركه|صباح\s*الخير|مساء\s*الخير|السلام\s*عليكم|بسم\s*الله|اللهم\s*صل|اهلا\s*بكم|الشاطر\s*اسلوب\s*حياه|تخفيض|تخفيضات|خصم|خصومات|متاح\s*الان|متوفر\s*الان)$/.test(norm)) {
    return true;
  }
  if (
    /الشاطر\s*جنبك|ولسه\s*علي\s*اسعارنا|الحق[ي]?\s*العرض|جهز[ي]?\s*مطبخك|لكل\s*عروس[ةه]|الشاطر\s*هيفرح|عرض\s*يوم\s*(السبت|الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعه)|عرض\s*دمار|دمار\s*شامل|لهواه\s*القطع|لعشاق\s*|لمحبي\s*|بساطه\s*بتفرق|لو\s*بتدور|اخيرا\s*وصل|رجع\s*تاني/.test(norm)
  ) {
    return true;
  }
  return false;
}

function cleanInlinePriceAndCarton(str = '') {
  return toWesternDigits(str)
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:جنيه|ج\.م|ج(?=\s|$|!))/gi, ' ')
    .replace(/(?:الكرتون[ةه]|كرتون[ةه])\s*(?:فيها|عدد)?\s*[:\/\-–]?\s*\d+\s*(?:قطع[ةه]|ق(?=\s|$|!)|طقم|علب[ةه]|دست[ةه])?/gi, ' ')
    .replace(/\b\d+\s*ق(?=\s|$|!)/gi, ' ')
    .replace(/^[\s•·\-–—:*#!؟]+/, '')
    .replace(/[\s•·\-–—:*#!؟]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractCode(rawText) {
  const text = toWesternDigits(rawText);
  const m = text.match(/(?:الكود|كود|code)\s*[:\/\-–]?\s*([A-Za-z0-9\-_]{3,20})/i);
  return m ? m[1].trim() : '';
}

function extractPrices(rawText) {
  const text = toWesternDigits(rawText);
  let price = null;
  let oldPrice = null;

  // Find lines mentioning السعر or سعر
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const priceLine = lines.find((l) => /(?:السعر|سعر|بـ\s*\d)/.test(l));

  const target = priceLine || text;

  // Pattern 1: "1299 بدل 1650" or "4485 جنيه بس بدلا من 8500" or "بدلاً من"
  const offerMatch = target.match(
    /(\d[\d,\.]*)\s*(?:جنيه|ج\.م|ج|LE|EGP)?\s*(?:فقط|بس)?\s*(?:بدلا?\s*من|بدلاً\s*من|بدل|قبل\s*الخصم)\s*(\d[\d,\.]*)/i
  );
  if (offerMatch) {
    const p1 = parseFloat(offerMatch[1].replace(/,/g, ''));
    const p2 = parseFloat(offerMatch[2].replace(/,/g, ''));
    if (!isNaN(p1) && !isNaN(p2)) {
      price = Math.min(p1, p2);
      oldPrice = Math.max(p1, p2);
      if (oldPrice === price) oldPrice = null;
    }
  }

  // Pattern 2: "السعر: 1199 جنيه" or "السعر/ 1299ج"
  if (price === null && priceLine) {
    const m = priceLine.match(/(?:السعر|سعر)\s*[:\/\-–]?\s*(\d[\d,\.]*)/i);
    if (m) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0 && val < 500000) price = val;
    }
  }

  // Pattern 3: fallback number followed by جنيه or ج
  if (price === null) {
    const m = text.match(/(\d[\d,\.]*)\s*(?:جنيه|ج\.م|ج(?:\s|$|[^\u0600-\u06FF]))/);
    if (m) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0 && val < 500000) price = val;
    }
  }

  const discountPercent =
    price && oldPrice && oldPrice > price
      ? Math.round(((oldPrice - price) / oldPrice) * 100)
      : 0;

  return { price, oldPrice, discountPercent };
}

function extractTitleAndDescription(rawText) {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Filter out pure hashtag lines, code lines, price lines, shipping boilerplate
  const contentLines = lines.filter((line) => {
    if (/^\s*#/.test(line)) return false;
    const clean = stripEmojisAndDecor(line);
    if (!clean) return false;
    if (isGreetingOrFillerLine(line)) return false;
    return true;
  });

  // Pick the first line that actually has a meaningful product name (skip greetings like "رمضان كريم" and price+carton-only lines)
  const meaningfulLine = contentLines.find(
    (line) => !isGreetingOrFillerLine(line) && hasMeaningfulNameOrDesc(line, '')
  );
  let rawTitle = meaningfulLine || contentLines[0] || '';

  let title = stripEmojisAndDecor(rawTitle);
  // Strip inline price+carton tokens like "285ج كرتونه 24ق استاند ملابس" -> "استاند ملابس"
  const strippedInline = cleanInlinePriceAndCarton(title);
  if (strippedInline && hasMeaningfulNameOrDesc(strippedInline, '')) {
    title = strippedInline;
  }
  // Trim trailing marketing fluff after ".." if title is long
  if (title.includes('..') && title.indexOf('..') >= 12) {
    title = title.split('..')[0].trim();
  }
  if (title.length > 90) {
    title = title.slice(0, 87).trim() + '...';
  }

  // Build clean description without hashtags & code/price boilerplate
  const descLines = lines
    .filter((line) => {
      const clean = stripEmojisAndDecor(line);
      if (!clean) return false;
      if (/^#/.test(clean)) return false;
      if (/^(?:الكود|كود)\s*[:\/\-–]?/i.test(clean)) return false;
      if (/^(?:السعر|سعر)\s*[:\/\-–]?/i.test(clean)) return false;
      return true;
    })
    .map((l) => l.trim());

  return {
    title: title || 'منتج من الشاطر',
    description: descLines.join('\n'),
  };
}

function extractCartonQty(rawText) {
  const text = toWesternDigits(rawText || '');
  const patterns = [
    /(?:عدد\s*(?:القطع)?\s*(?:في|بـ?)?\s*)?(?:الكرتون[ةه]|كرتون[ةه]|عبو[ةه]|العبو[ةه])\s*(?:فيها|تحتوي\s*على|بها|عدد)?\s*[:\/\-–]?\s*(\d+\s*(?:قطع[ةه]|طقم|علب[ةه]|دست[ةه]|حبة|حبه|جوز|دسته|قطعه)?)/i,
    /(\d+\s*(?:قطع[ةه]|طقم|علب[ةه]|دست[ةه]|حبة|حبه|جوز)?)\s*(?:في|بـ?)\s*(?:الكرتون[ةه]|كرتون[ةه]|عبو[ةه])/,
    /(?:الشد|شد)\s*[:\/\-–]?\s*(\d+\s*(?:قطع[ةه]|علب[ةه]|دست[ةه]|حبة|حبه)?)/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m && m[1]) {
      const val = m[1].trim().replace(/\s{2,}/g, ' ');
      const num = parseInt(val, 10);
      if (num > 0 && num <= 5000) return val;
    }
  }
  return '';
}

function hasMeaningfulNameOrDesc(title = '', description = '') {
  const combined = normalizeArabic(`${title}\n${description}`)
    .replace(/#[^\s]+/g, ' ')
    .replace(/منتج\s+من\s+الشاطر/g, ' ')
    .replace(/(?:السعر|سعر|الكود|كود|code|جنيه|ج\.م|فقط|بس|بدل|بدلا|قبل|الخصم|الكرتونه|كرتونه|العبوه|عبوه|الشد|شد|قطعه|القطع|قطع|عدد|العدد|فيها|دسته|بالدسته|شحن|لجميع|المحافظات|متاح|متوفر|البيع|اكبر|تشكيل|اقل|اعلي|كواليتي|جوده|عاليه|مستورده|مستورد|اصليه|اصلي|حجم|كبير|صغير|وسط|مقاس|ملي|مل|لتر|سم|متر|جرام|كيلو|الوان|لون|اسود|ابيض|احمر|ازرق|بينك|بيج|رمادي|رصاصي|جولد|سيلفر|دهبي|فضي|اخضر|اصفر|بني|كحلي|LE|EGP)/gi, ' ')
    .replace(/(?:^|[\s\d])[جق](?=$|[\s\d!?.،,:;\-–—])/g, ' ')
    .replace(/[\d.,!?:;\/\\\-–—_+*=()[\]{}"'<>•·|~`^$%@#\u203C\u2049]/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const letters = combined.match(/[\u0600-\u06FFa-zA-Z]/g) || [];
  return letters.length >= 3;
}

function parseTelegramPost({ messageId, channel, rawText, photos, date, views }) {
  const { price, oldPrice, discountPercent } = extractPrices(rawText);
  const code = extractCode(rawText);
  const { title, description } = extractTitleAndDescription(rawText);
  const cartonQty = extractCartonQty(rawText);
  const isOffer = /عرض_الشاطر|عرض\s+خاص|خصم|بدلا?\s*من|بدل\s+\d/.test(rawText) || Boolean(oldPrice);
  const isImported = /مستورد|مستزرد/.test(rawText);
  const category = classifyCategory(`${title} ${description}`);

  // Strict rules for ALL channels:
  // 1) Must have at least 1 photo
  // 2) Must have a valid price (> 0)
  // 3) Must have a real product name or description (NOT just price + carton count!)
  const isProduct = photos.length > 0 && price !== null && price > 0 && hasMeaningfulNameOrDesc(title, description);

  return {
    id: String(messageId),
    messageId: Number(messageId),
    channel,
    telegramUrl: `https://t.me/${channel}/${messageId}`,
    title,
    description,
    rawText,
    code,
    cartonQty,
    price,
    oldPrice,
    discountPercent,
    category,
    isOffer,
    isImported,
    remoteImages: photos,
    images: [], // populated with local cached paths
    date: date || null,
    views: views || '',
    isProduct,
    // Admin editable fields
    hidden: false,
    inStock: true,
    featured: false,
    customTitle: '',
    customPrice: null,
    customOldPrice: null,
    customCategory: '',
    notes: '',
  };
}

module.exports = {
  CATEGORIES: CATEGORIES.map((c) => c.name).concat(['أخرى']),
  toWesternDigits,
  normalizeArabic,
  classifyCategory,
  parseTelegramPost,
};
