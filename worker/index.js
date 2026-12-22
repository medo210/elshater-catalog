// Cloudflare Worker + D1 backend for ElShater Telegram Catalog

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
      if (norm.includes(normalizeArabic(kw))) return cat.name;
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

function decodeHtmlEntities(str = '') {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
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
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const priceLine = lines.find((l) => /(?:السعر|سعر|بـ\s*\d)/.test(l));
  const target = priceLine || text;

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
  if (price === null && priceLine) {
    const m = priceLine.match(/(?:السعر|سعر)\s*[:\/\-–]?\s*(\d[\d,\.]*)/i);
    if (m) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0 && val < 500000) price = val;
    }
  }
  if (price === null) {
    const m = text.match(/(\d[\d,\.]*)\s*(?:جنيه|ج\.م|ج(?:\s|$|[^\u0600-\u06FF]))/);
    if (m) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0 && val < 500000) price = val;
    }
  }

  const discountPercent =
    price && oldPrice && oldPrice > price ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;
  return { price, oldPrice, discountPercent };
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

function extractTitleAndDescription(rawText) {
  const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
  const contentLines = lines.filter((line) => {
    if (/^\s*#/.test(line)) return false;
    const clean = stripEmojisAndDecor(line);
    if (!clean) return false;
    if (isGreetingOrFillerLine(line)) return false;
    return true;
  });

  const meaningfulLine = contentLines.find(
    (line) => !isGreetingOrFillerLine(line) && hasMeaningfulNameOrDesc(line, '')
  );
  let rawTitle = meaningfulLine || contentLines[0] || '';
  let title = stripEmojisAndDecor(rawTitle);
  const strippedInline = cleanInlinePriceAndCarton(title);
  if (strippedInline && hasMeaningfulNameOrDesc(strippedInline, '')) {
    title = strippedInline;
  }
  if (title.includes('..') && title.indexOf('..') >= 12) {
    title = title.split('..')[0].trim();
  }
  if (title.length > 90) title = title.slice(0, 87).trim() + '...';

  const descLines = lines.filter((line) => {
    const clean = stripEmojisAndDecor(line);
    if (!clean) return false;
    if (/^#/.test(clean)) return false;
    if (/^(?:الكود|كود)\s*[:\/\-–]?/i.test(clean)) return false;
    if (/^(?:السعر|سعر)\s*[:\/\-–]?/i.test(clean)) return false;
    return true;
  });

  return { title: title || 'منتج من الشاطر', description: descLines.join('\n') };
}

function extractUsernameFromInput(input = '') {
  let s = String(input).trim();
  if (!s) return '';
  // Remove protocol & t.me / telegram.me domain
  s = s.replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me|telegram\.dog)\//i, '');
  s = s.replace(/^s\//i, '');
  s = s.replace(/^@/, '');
  // Take first path segment and strip query/hash
  s = s.split(/[/?#]/)[0].trim().toLowerCase();
  if (!/^[a-z0-9_]{4,64}$/.test(s)) return '';
  return s;
}

function extractChannelInfoFromHtml(html, username) {
  let title = username;
  const titleMatch =
    html.match(/class="tgme_channel_info_header_title"[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i) ||
    html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
  if (titleMatch) {
    title = decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim()) || username;
  }

  let avatar = '';
  const avatarMatch =
    html.match(/class="tgme_page_photo_image"[^>]*>[\s\S]*?<img[^>]+src="([^"]+)"/i) ||
    html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
  if (avatarMatch && avatarMatch[1].startsWith('http')) {
    avatar = decodeHtmlEntities(avatarMatch[1]);
  }

  let subscribers = '';
  const subMatch = html.match(/class="counter_value">([^<]+)<\/span>\s*<span[^>]*class="counter_type">subscribers/i);
  if (subMatch) subscribers = subMatch[1].trim();

  const hasPreview = html.includes('tgme_channel_info') || html.includes('tgme_widget_message');
  return { title, avatar, subscribers, hasPreview };
}

async function fetchTelegramChannelMeta(username) {
  const res = await fetch(`https://t.me/s/${encodeURIComponent(username)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
  });
  if (!res.ok) throw new Error(`تعذر الوصول للقناة (HTTP ${res.status})`);
  const html = await res.text();
  const info = extractChannelInfoFromHtml(html, username);
  if (!info.hasPreview) {
    throw new Error('هذه القناة غير عامة أو غير موجودة على تليجرام (يجب أن تكون قناة عامة لها رابط t.me)');
  }
  return info;
}

async function ensureDefaultChannel(env) {
  const countRow = await env.DB.prepare('SELECT COUNT(*) AS c FROM channels').first();
  if ((countRow?.c || 0) > 0) return;

  let title = 'الشاطر للأدوات المنزلية';
  let avatar = '';
  let subscribers = '';
  try {
    const info = await fetchTelegramChannelMeta('kayanelshater');
    title = info.title || title;
    avatar = info.avatar || '';
    subscribers = info.subscribers || '';
  } catch {}

  await env.DB.prepare(
    `INSERT OR IGNORE INTO channels (username, title, avatar, subscribers, enabled, added_at)
     VALUES (?, ?, ?, ?, 1, ?)`
  ).bind('kayanelshater', title, avatar, subscribers, new Date().toISOString()).run();
}

function formatChannelRow(row, countMap) {
  let avatarUrl = '';
  if (row.avatar) {
    avatarUrl = row.avatar.startsWith('/api/')
      ? row.avatar
      : `/api/img?url=${encodeURIComponent(row.avatar)}&avatarCh=${encodeURIComponent(row.username)}`;
  }
  const isPrivate = row.username.startsWith('priv_');
  return {
    username: row.username,
    title: row.title,
    avatar: row.avatar || '',
    avatarUrl,
    subscribers: row.subscribers || '',
    enabled: Boolean(row.enabled),
    isPrivate,
    lastSyncAt: row.last_sync_at || null,
    addedAt: row.added_at || null,
    productCount: countMap[row.username] || 0,
    telegramUrl: isPrivate ? '' : `https://t.me/${row.username}`,
  };
}

function parseTelegramHtmlPage(html, channel) {
  const moreMatch =
    html.match(/tme_messages_more[^>]*href="[^"]*before=(\d+)/) ||
    html.match(/href="\/s\/[^"]*[?&]before=(\d+)"/) ||
    html.match(/data-before="(\d+)"/);
  let nextBeforeId = moreMatch ? Number(moreMatch[1]) : null;

  // Split by message wrap blocks
  const blocks = html.split('<div class="tgme_widget_message_wrap');
  const posts = [];

  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const postMatch = block.match(/data-post="([^/"]+)\/(\d+)"/);
    if (!postMatch) continue;
    const messageId = Number(postMatch[2]);

    // Extract text HTML
    let rawText = '';
    const textMatch = block.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (textMatch) {
      rawText = decodeHtmlEntities(
        textMatch[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim()
      );
    }

    // Extract photo URLs
    const photos = [];
    const photoRegex = /tgme_widget_message_photo_wrap[\s\S]*?background-image:url\(['"]?(https?:\/\/[^'")]+)['"]?\)/g;
    let pm;
    while ((pm = photoRegex.exec(block)) !== null) {
      if (!photos.includes(pm[1])) photos.push(pm[1]);
    }
    if (photos.length === 0) {
      const vidRegex = /tgme_widget_message_video_thumb[\s\S]*?background-image:url\(['"]?(https?:\/\/[^'")]+)['"]?\)/g;
      let vm;
      while ((vm = vidRegex.exec(block)) !== null) {
        if (!photos.includes(vm[1])) photos.push(vm[1]);
      }
    }

    const dateMatch = block.match(/<time[^>]*datetime="([^"]+)"/);
    const date = dateMatch ? dateMatch[1] : null;
    const viewsMatch = block.match(/class="tgme_widget_message_views">([^<]+)</);
    const views = viewsMatch ? viewsMatch[1].trim() : '';

    const { price, oldPrice, discountPercent } = extractPrices(rawText);
    const code = extractCode(rawText);
    const { title, description } = extractTitleAndDescription(rawText);
    const cartonQty = extractCartonQty(rawText);
    const isOffer = /عرض_الشاطر|عرض\s+خاص|خصم|بدلا?\s*من|بدل\s+\d/.test(rawText) || Boolean(oldPrice);
    const isImported = /مستورد|مستزرد/.test(rawText);
    const category = classifyCategory(`${title} ${description}`);
    const isProduct = photos.length > 0 && price !== null && price > 0 && hasMeaningfulNameOrDesc(title, description);
    const productId = channel === 'kayanelshater' ? String(messageId) : `${channel}:${messageId}`;

    posts.push({
      id: productId,
      messageId,
      channel,
      telegramUrl: `https://t.me/${channel}/${messageId}`,
      title,
      description,
      searchText: normalizeArabic(`${title} ${code} ${description} ${category} ${cartonQty}`),
      code,
      cartonQty,
      price,
      oldPrice,
      discountPercent,
      category,
      isOffer: isOffer ? 1 : 0,
      isImported: isImported ? 1 : 0,
      remoteImages: photos,
      date,
      views,
      isProduct,
    });
  }

  // Sort newest-first and backfill missing dates from adjacent messages
  posts.sort((a, b) => b.messageId - a.messageId);
  let lastKnown = null;
  for (let i = 0; i < posts.length; i++) {
    if (posts[i].date) lastKnown = posts[i].date;
    else if (lastKnown) posts[i].date = lastKnown;
  }
  for (let i = posts.length - 1; i >= 0; i--) {
    if (posts[i].date) lastKnown = posts[i].date;
    else if (lastKnown) posts[i].date = lastKnown;
  }
  for (const p of posts) {
    p.dateMs = p.date ? new Date(p.date).getTime() : null;
  }

  // Fallback: if Telegram HTML didn't match before= link, paginate from oldest messageId on this page
  if (!nextBeforeId && posts.length > 0) {
    nextBeforeId = posts[posts.length - 1].messageId;
  }

  return { posts, nextBeforeId };
}

function rowToProduct(row) {
  let remoteImages = [];
  try {
    remoteImages = JSON.parse(row.remote_images || '[]');
  } catch {}
  const displayImages = remoteImages.map((u, idx) =>
    u.startsWith('/api/')
      ? u
      : `/api/img?url=${encodeURIComponent(u)}&pid=${encodeURIComponent(row.id)}&ch=${encodeURIComponent(row.channel)}&mid=${row.message_id}&idx=${idx}`
  );
  return {
    id: row.id,
    messageId: row.message_id,
    channel: row.channel,
    telegramUrl: row.telegram_url,
    title: row.title,
    effectiveTitle: row.title,
    description: row.description,
    code: row.code,
    cartonQty: row.carton_qty || '',
    price: row.price,
    effectivePrice: row.price,
    oldPrice: row.old_price,
    effectiveOldPrice: row.old_price,
    discountPercent: row.discount_percent,
    effectiveDiscountPercent: row.discount_percent,
    category: row.category,
    effectiveCategory: row.category,
    isOffer: Boolean(row.is_offer),
    isImported: Boolean(row.is_imported),
    isFavorite: Boolean(row.is_favorite),
    isArchived: Boolean(row.is_archived),
    displayImages,
    date: row.date,
    views: row.views,
  };
}

async function getBlockedKeywords(env) {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'blockedKeywords'").first();
  if (!row || !row.value) return [];
  try {
    const arr = JSON.parse(row.value);
    return Array.isArray(arr) ? arr.map((s) => String(s).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileBlockedRegex(normalizedKeywords) {
  const valid = (normalizedKeywords || []).filter(Boolean).map(escapeRegex);
  if (valid.length === 0) return null;
  return new RegExp(
    `(?:^|[\\s.,!?:;\\/\\-–—()\\[\\]{}#"'])(?:ال)?(?:${valid.join('|')})(?=$|[\\s.,!?:;\\/\\-–—()\\[\\]{}#"'])`
  );
}

function matchesBlockedKeyword(text, compiledOrList) {
  if (!compiledOrList) return false;
  const rx = compiledOrList instanceof RegExp ? compiledOrList : compileBlockedRegex(compiledOrList);
  if (!rx) return false;
  return rx.test(normalizeArabic(text || ''));
}

function extractFirstTwoWords(title = '') {
  const cleaned = stripEmojisAndDecor(title)
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter((w) => /[\u0600-\u06FFa-zA-Z]/.test(w));
  if (words.length < 2) return '';
  const phrase = `${words[0]} ${words[1]}`.trim();
  return phrase.length >= 5 ? phrase : '';
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Self-healing Edge-cached image proxy for Telegram CDN (auto-refreshes expired telesco.pe URLs!)
    if (pathname === '/api/img') {
      const target = url.searchParams.get('url') || '';
      const pid = url.searchParams.get('pid') || '';
      const ch = url.searchParams.get('ch') || '';
      const mid = url.searchParams.get('mid') || '';
      const idx = Number(url.searchParams.get('idx')) || 0;
      const avatarCh = url.searchParams.get('avatarCh') || '';

      try {
        const parsed = new URL(target);
        const okHost =
          parsed.hostname.endsWith('telesco.pe') ||
          parsed.hostname.endsWith('telegram.org') ||
          parsed.hostname.endsWith('cdn-telegram.org');
        if (!okHost) return new Response('Forbidden host', { status: 403 });

        const cache = caches.default;
        // Stable cache key based on product/avatar identity so even refreshed URLs hit edge cache
        const stableCacheUrl = pid
          ? `${url.origin}/api/img-cache/prod/${encodeURIComponent(pid)}/${idx}`
          : avatarCh
            ? `${url.origin}/api/img-cache/avatar/${encodeURIComponent(avatarCh)}`
            : request.url;
        const cacheKey = new Request(stableCacheUrl, { method: 'GET' });
        let cached = await cache.match(cacheKey);
        if (cached) return cached;

        let imgRes = await fetch(target, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        });

        // Self-heal expired product image URL via Telegram single-post embed!
        if (!imgRes.ok && ch && mid && !ch.startsWith('priv_')) {
          const embedRes = await fetch(`https://t.me/${encodeURIComponent(ch)}/${encodeURIComponent(mid)}?embed=1&mode=tme`, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          });
          if (embedRes.ok) {
            const html = await embedRes.text();
            const freshPhotos = [];
            const rx = /url\(['"]?(https:\/\/[^'")]+(?:telesco\.pe|cdn-telegram\.org)[^'")]+)['"]?\)/g;
            let m;
            while ((m = rx.exec(html)) !== null) {
              if (!freshPhotos.includes(m[1])) freshPhotos.push(m[1]);
            }
            const freshUrl = freshPhotos[idx] || freshPhotos[0];
            if (freshUrl) {
              imgRes = await fetch(freshUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
              });
              if (imgRes.ok && pid && freshPhotos.length > 0) {
                ctx.waitUntil(
                  env.DB.prepare('UPDATE products SET remote_images = ? WHERE id = ?')
                    .bind(JSON.stringify(freshPhotos), pid)
                    .run()
                    .catch(() => {})
                );
              }
            }
          }
        }

        // Self-heal expired channel avatar URL!
        if (!imgRes.ok && avatarCh && !avatarCh.startsWith('priv_')) {
          try {
            const info = await fetchTelegramChannelMeta(avatarCh);
            if (info.avatar) {
              imgRes = await fetch(info.avatar, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
              });
              if (imgRes.ok) {
                ctx.waitUntil(
                  env.DB.prepare('UPDATE channels SET avatar = ? WHERE username = ?')
                    .bind(info.avatar, avatarCh)
                    .run()
                    .catch(() => {})
                );
              }
            }
          } catch {}
        }

        if (!imgRes.ok) return new Response('Image not found', { status: 404 });

        const resp = new Response(imgRes.body, {
          status: 200,
          headers: {
            'Content-Type': imgRes.headers.get('Content-Type') || 'image/jpeg',
            'Cache-Control': 'public, max-age=2592000, immutable',
          },
        });
        ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      } catch {
        return new Response('Invalid URL', { status: 400 });
      }
    }

    // 1.2 Edge-cached D1 Media serving (for private channel images & avatars)
    if (pathname.startsWith('/api/media/') && request.method === 'GET') {
      const key = decodeURIComponent(pathname.slice('/api/media/'.length));
      if (!key) return new Response('Not found', { status: 404 });

      const cache = caches.default;
      const cacheKey = new Request(request.url, request);
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      const row = await env.DB.prepare('SELECT content_type, data FROM media WHERE key = ?')
        .bind(key)
        .first();
      if (!row || !row.data) return new Response('Not found', { status: 404 });

      const bytes = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
      const resp = new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': row.content_type || 'image/jpeg',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
      await cache.put(cacheKey, resp.clone());
      return resp;
    }

    // 1.3 Private Sync Upload APIs (accepts either Bearer SYNC_SECRET or same-origin browser request)
    const isAuthorizedPrivate = () => {
      const auth = request.headers.get('Authorization') || '';
      if (env.SYNC_SECRET && auth === `Bearer ${env.SYNC_SECRET}`) return true;
      const origin = request.headers.get('Origin') || '';
      if (origin && origin === url.origin) return true;
      return false;
    };

    if (pathname === '/api/private/media' && request.method === 'POST') {
      if (!isAuthorizedPrivate()) {
        return json({ error: 'Unauthorized' }, 401);
      }
      const key = (url.searchParams.get('key') || '').trim();
      if (!key) return json({ error: 'Missing key' }, 400);
      const contentType = request.headers.get('Content-Type') || 'image/jpeg';
      const buf = new Uint8Array(await request.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 3 * 1024 * 1024) {
        return json({ error: 'Invalid image size' }, 400);
      }

      await env.DB.prepare(
        `INSERT INTO media (key, content_type, data) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET content_type=excluded.content_type, data=excluded.data`
      ).bind(key, contentType, buf).run();

      return json({ ok: true, url: `/api/media/${encodeURIComponent(key)}` });
    }

    if (pathname === '/api/private/import' && request.method === 'POST') {
      if (!isAuthorizedPrivate()) {
        return json({ error: 'Unauthorized' }, 401);
      }
      const body = await request.json().catch(() => ({}));
      const ch = body.channel;
      const items = Array.isArray(body.products) ? body.products : [];
      const nowIso = new Date().toISOString();

      if (ch && ch.username) {
        await env.DB.prepare(
          `INSERT INTO channels (username, title, avatar, subscribers, enabled, last_sync_at, added_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT(username) DO UPDATE SET
             title=excluded.title,
             avatar=CASE WHEN excluded.avatar != '' THEN excluded.avatar ELSE channels.avatar END,
             subscribers=CASE WHEN excluded.subscribers != '' THEN excluded.subscribers ELSE channels.subscribers END,
             last_sync_at=excluded.last_sync_at`
        ).bind(
          ch.username,
          ch.title || ch.username,
          ch.avatar || '',
          ch.subscribers || '',
          nowIso,
          nowIso
        ).run();
      }

      let added = 0;
      let updated = 0;
      let skippedBlocked = 0;
      const blockedList = await getBlockedKeywords(env);
      const blockedRx = compileBlockedRegex(blockedList.map((k) => normalizeArabic(k)).filter(Boolean));
      // Enforce mandatory price > 0, meaningful name/description, and blocked keywords on private imports
      const validItems = items.filter((p) => {
        const pr = p.price !== null && p.price !== undefined ? Number(p.price) : null;
        if (pr === null || isNaN(pr) || pr <= 0 || !hasMeaningfulNameOrDesc(p.title || '', p.description || '')) {
          return false;
        }
        if (matchesBlockedKeyword(`${p.title || ''} ${p.description || ''}`, blockedRx)) {
          skippedBlocked++;
          return false;
        }
        return true;
      });
      if (validItems.length > 0) {
        const stmts = validItems.map((p) => {
          const cartonQty = p.cartonQty || extractCartonQty(`${p.title || ''}\n${p.description || ''}`);
          return env.DB.prepare(
            `INSERT OR IGNORE INTO products (
              id, message_id, channel, telegram_url, title, description, search_text,
              code, carton_qty, price, old_price, discount_percent, category, is_offer, is_imported,
              remote_images, date, date_ms, views
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            p.id,
            Number(p.messageId) || 0,
            p.channel,
            p.telegramUrl || '',
            p.title,
            p.description || '',
            normalizeArabic(`${p.title} ${p.code || ''} ${p.description || ''} ${p.category || ''} ${cartonQty}`),
            p.code || '',
            cartonQty,
            Number(p.price),
            p.oldPrice !== null && p.oldPrice !== undefined ? Number(p.oldPrice) : null,
            Number(p.discountPercent) || 0,
            p.category || 'أخرى',
            p.isOffer ? 1 : 0,
            p.isImported ? 1 : 0,
            JSON.stringify(p.images || []),
            p.date || null,
            p.date ? new Date(p.date).getTime() : null,
            p.views || ''
          );
        });
        for (let i = 0; i < stmts.length; i += 40) {
          const results = await env.DB.batch(stmts.slice(i, i + 40));
          for (const r of results) {
            if (r?.meta?.changes > 0) added += r.meta.changes;
          }
        }
        updated = Math.max(0, validItems.length - added);
      }

      await env.DB.prepare(
        `INSERT INTO meta (key, value) VALUES ('lastSyncAt', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`
      ).bind(nowIso).run();

      return json({ ok: true, added, updated });
    }

    // 1.35 Maintenance cleanup & title repair endpoint
    if (pathname === '/api/maintenance/cleanup' && request.method === 'POST') {
      const { results } = await env.DB.prepare('SELECT id, title, description, price, code, category, carton_qty FROM products').all();
      const badIds = [];
      const toFix = [];
      for (const r of results || []) {
        const pr = r.price !== null && r.price !== undefined ? Number(r.price) : null;
        if (pr === null || isNaN(pr) || pr <= 0 || !hasMeaningfulNameOrDesc(r.title || '', r.description || '')) {
          badIds.push(r.id);
          continue;
        }
        // Repair titles that contain &nbsp;/emojis, greetings/hooks, inline price+carton ("285ج كرتونه 24ق ..."), or only price+carton
        const needsRepair =
          !hasMeaningfulNameOrDesc(r.title || '', '') ||
          isGreetingOrFillerLine(r.title || '') ||
          /(?:\d+\s*ج(?:\s|$|!)|كرتون[ةه]\s*\d+|!!|&nbsp;|&#\d+;)/i.test(r.title || '') ||
          /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(r.title || '');
        if (needsRepair) {
          const cleanDesc = decodeHtmlEntities(r.description || '');
          const { title: fixedTitle } = extractTitleAndDescription(cleanDesc || r.title || '');
          if (fixedTitle && hasMeaningfulNameOrDesc(fixedTitle, '')) {
            const newCat = classifyCategory(`${fixedTitle} ${cleanDesc}`);
            const newSearch = normalizeArabic(`${fixedTitle} ${r.code || ''} ${cleanDesc} ${newCat} ${r.carton_qty || ''}`);
            toFix.push({ id: r.id, title: fixedTitle, description: cleanDesc, category: newCat, searchText: newSearch });
          }
        }
      }
      for (let i = 0; i < badIds.length; i += 40) {
        const chunk = badIds.slice(i, i + 40);
        await env.DB.batch(chunk.map((id) => env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id)));
      }
      for (let i = 0; i < toFix.length; i += 40) {
        const chunk = toFix.slice(i, i + 40);
        await env.DB.batch(
          chunk.map((x) =>
            env.DB.prepare('UPDATE products SET title = ?, description = ?, category = ?, search_text = ? WHERE id = ?')
              .bind(x.title, x.description, x.category, x.searchText, x.id)
          )
        );
      }
      return json({ ok: true, deleted: badIds.length, titlesFixed: toFix.length });
    }

    // 1.4 Fast existing message IDs & saved range lookup for a channel (enables instant skip & smart gap-jump)
    if (pathname === '/api/channel-ids' && request.method === 'GET') {
      const ch = (url.searchParams.get('channel') || '').trim().toLowerCase();
      if (!ch) return json({ ids: [], minId: null, maxId: null, minDateMs: null, maxDateMs: null });
      const [idRows, rangeRow] = await Promise.all([
        env.DB.prepare('SELECT message_id FROM products WHERE channel = ?').bind(ch).all(),
        env.DB.prepare(
          'SELECT MIN(message_id) AS minId, MAX(message_id) AS maxId, MIN(date_ms) AS minDateMs, MAX(date_ms) AS maxDateMs FROM products WHERE channel = ?'
        ).bind(ch).first(),
      ]);
      return json({
        ids: (idRows.results || []).map((r) => r.message_id),
        minId: rangeRow?.minId || null,
        maxId: rangeRow?.maxId || null,
        minDateMs: rangeRow?.minDateMs || null,
        maxDateMs: rangeRow?.maxDateMs || null,
      });
    }

    // 1.45 Toggle Favorite / Archive status for a product (archiving auto-adds first 2 words to blockedKeywords & archives similar!)
    if (pathname.startsWith('/api/products/') && pathname.endsWith('/status') && request.method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/products/'.length, -'/status'.length));
      if (!id) return json({ error: 'Missing product id' }, 400);
      const body = await request.json().catch(() => ({}));
      const sets = [];
      const vals = [];
      if (body.isFavorite !== undefined) {
        sets.push('is_favorite = ?');
        vals.push(body.isFavorite ? 1 : 0);
      }
      if (body.isArchived !== undefined) {
        sets.push('is_archived = ?');
        vals.push(body.isArchived ? 1 : 0);
      }
      if (sets.length === 0) return json({ error: 'Nothing to update' }, 400);
      await env.DB.prepare(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`)
        .bind(...vals, id)
        .run();

      let autoBlockedKeyword = '';
      let similarArchived = 0;

      if (body.isArchived === true) {
        let title = String(body.title || '').trim();
        if (!title) {
          const row = await env.DB.prepare('SELECT title FROM products WHERE id = ?').bind(id).first();
          title = row?.title || '';
        }
        const phrase = extractFirstTwoWords(title);
        if (phrase) {
          const normPhrase = normalizeArabic(phrase);
          const currentBlocked = await getBlockedKeywords(env);
          const alreadyExists = currentBlocked.some((k) => normalizeArabic(k) === normPhrase);
          if (!alreadyExists) {
            const updatedBlocked = [...currentBlocked, phrase];
            await env.DB.prepare(
              `INSERT INTO meta (key, value) VALUES ('blockedKeywords', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`
            ).bind(JSON.stringify(updatedBlocked)).run();
          }
          autoBlockedKeyword = phrase;

          // Archive similar non-favorited products matching these 2 words right away!
          const singleRx = compileBlockedRegex([normPhrase]);
          if (singleRx) {
            const { results } = await env.DB.prepare(
              'SELECT id, title, description FROM products WHERE is_archived = 0 AND is_favorite = 0 AND search_text LIKE ?'
            ).bind(`%${normPhrase}%`).all();
            const toArchive = [];
            for (const r of results || []) {
              if (matchesBlockedKeyword(`${r.title || ''} ${r.description || ''}`, singleRx)) {
                toArchive.push(r.id);
              }
            }
            for (let i = 0; i < toArchive.length; i += 40) {
              const chunk = toArchive.slice(i, i + 40);
              await env.DB.batch(
                chunk.map((pid) => env.DB.prepare('UPDATE products SET is_archived = 1 WHERE id = ?').bind(pid))
              );
            }
            similarArchived = toArchive.length;
          }
        }
      }

      return json({
        ok: true,
        id,
        isFavorite: body.isFavorite,
        isArchived: body.isArchived,
        autoBlockedKeyword,
        similarArchived,
      });
    }

    // 1.46 Blocked Keywords CRUD & Apply to Existing Products
    if (pathname === '/api/blocked' && request.method === 'GET') {
      const keywords = await getBlockedKeywords(env);
      return json({ keywords });
    }

    if (pathname === '/api/blocked' && request.method === 'PUT') {
      const body = await request.json().catch(() => ({}));
      const rawList = Array.isArray(body.keywords) ? body.keywords : [];
      const seen = new Set();
      const cleaned = [];
      for (const item of rawList) {
        const s = String(item || '').trim();
        const norm = normalizeArabic(s);
        if (norm && !seen.has(norm)) {
          seen.add(norm);
          cleaned.push(s);
        }
      }
      await env.DB.prepare(
        `INSERT INTO meta (key, value) VALUES ('blockedKeywords', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`
      ).bind(JSON.stringify(cleaned)).run();

      let archivedNow = 0;
      if (body.applyNow && cleaned.length > 0) {
        const blockedRx = compileBlockedRegex(cleaned.map((k) => normalizeArabic(k)).filter(Boolean));
        // Check ONLY title + description (NEVER hidden auto-category!) and never touch favorites
        const { results } = await env.DB.prepare(
          'SELECT id, title, description FROM products WHERE is_archived = 0 AND is_favorite = 0'
        ).all();
        const toArchive = [];
        for (const r of results || []) {
          if (matchesBlockedKeyword(`${r.title || ''} ${r.description || ''}`, blockedRx)) {
            toArchive.push(r.id);
          }
        }
        for (let i = 0; i < toArchive.length; i += 40) {
          const chunk = toArchive.slice(i, i + 40);
          await env.DB.batch(
            chunk.map((id) => env.DB.prepare('UPDATE products SET is_archived = 1 WHERE id = ?').bind(id))
          );
        }
        archivedNow = toArchive.length;
      }

      return json({ ok: true, keywords: cleaned, archivedNow });
    }

    // One-time repair: restore items falsely archived ONLY because hidden category matched a blocked keyword
    if (pathname === '/api/blocked/restore-false' && request.method === 'POST') {
      const blockedList = await getBlockedKeywords(env);
      const normBlocked = blockedList.map((k) => normalizeArabic(k)).filter(Boolean);
      const { results } = await env.DB.prepare(
        'SELECT id, title, description FROM products WHERE is_archived = 1'
      ).all();
      const toRestore = [];
      for (const r of results || []) {
        if (!matchesBlockedKeyword(`${r.title || ''} ${r.description || ''}`, normBlocked)) {
          toRestore.push(r.id);
        }
      }
      for (let i = 0; i < toRestore.length; i += 40) {
        const chunk = toRestore.slice(i, i + 40);
        await env.DB.batch(
          chunk.map((id) => env.DB.prepare('UPDATE products SET is_archived = 0 WHERE id = ?').bind(id))
        );
      }
      return json({ ok: true, restored: toRestore.length });
    }

    // 1.47 Visual Search Vector APIs (SigLIP 2 768-dim, Meta DINOv3 384-dim, DINOv2 384-dim Int8 vectors in D1)
    const resolveVecTable = async (engineParam) => {
      const eng = String(engineParam || 'siglip2').toLowerCase();
      if (eng === 'dinov2') return { eng: 'dinov2', table: 'image_vectors' };
      if (eng === 'dinov3') {
        await env.DB.prepare(
          'CREATE TABLE IF NOT EXISTS image_vectors_dinov3 (id TEXT PRIMARY KEY, vec BLOB NOT NULL)'
        ).run();
        return { eng: 'dinov3', table: 'image_vectors_dinov3' };
      }
      await env.DB.prepare(
        'CREATE TABLE IF NOT EXISTS image_vectors_siglip (id TEXT PRIMARY KEY, vec BLOB NOT NULL)'
      ).run();
      return { eng: 'siglip2', table: 'image_vectors_siglip' };
    };

    if (pathname === '/api/vectors/stats' && request.method === 'GET') {
      const engParam = url.searchParams.get('engine');
      const { eng, table } = await resolveVecTable(engParam);
      await env.DB.prepare(
        'CREATE TABLE IF NOT EXISTS image_vectors_dinov3 (id TEXT PRIMARY KEY, vec BLOB NOT NULL)'
      ).run();
      const [idxRow, totRow, dino3Row] = await Promise.all([
        env.DB.prepare(
          `SELECT COUNT(*) AS c FROM ${table} v INNER JOIN products p ON p.id = v.id WHERE p.is_archived = 0`
        ).first(),
        env.DB.prepare('SELECT COUNT(*) AS c FROM products WHERE is_archived = 0').first(),
        env.DB.prepare(
          'SELECT COUNT(*) AS c FROM image_vectors_dinov3 v INNER JOIN products p ON p.id = v.id WHERE p.is_archived = 0'
        ).first(),
      ]);
      return json({
        engine: eng,
        indexed: idxRow?.c || 0,
        total: totRow?.c || 0,
        dinov3Indexed: dino3Row?.c || 0,
      });
    }

    if (pathname === '/api/vectors/missing' && request.method === 'GET') {
      const { table } = await resolveVecTable(url.searchParams.get('engine'));
      const limit = Math.min(40, Math.max(1, Number(url.searchParams.get('limit')) || 20));
      const { results } = await env.DB.prepare(
        `SELECT p.id, p.channel, p.message_id, p.remote_images
         FROM products p
         LEFT JOIN ${table} v ON v.id = p.id
         WHERE p.is_archived = 0 AND v.id IS NULL
         ORDER BY p.date_ms DESC
         LIMIT ?`
      ).bind(limit).all();

      const items = (results || [])
        .map((row) => {
          let imgs = [];
          try { imgs = JSON.parse(row.remote_images || '[]'); } catch {}
          const first = imgs[0] || '';
          if (!first) return null;
          const imgUrl = first.startsWith('/api/')
            ? first
            : `/api/img?url=${encodeURIComponent(first)}&pid=${encodeURIComponent(row.id)}&ch=${encodeURIComponent(row.channel)}&mid=${row.message_id}&idx=0`;
          return { id: row.id, imgUrl };
        })
        .filter(Boolean);
      return json({ items });
    }

    if (pathname === '/api/vectors/upload' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const { table } = await resolveVecTable(url.searchParams.get('engine') || body.engine);
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) return json({ ok: true, saved: 0 });

      const stmts = [];
      for (const it of items) {
        if (!it || !it.id || !it.vecBase64) continue;
        const binStr = atob(it.vecBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        if (bytes.length < 64) continue;
        stmts.push(
          env.DB.prepare(
            `INSERT INTO ${table} (id, vec) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET vec=excluded.vec`
          ).bind(String(it.id), bytes)
        );
      }
      for (let i = 0; i < stmts.length; i += 30) {
        await env.DB.batch(stmts.slice(i, i + 30));
      }
      return json({ ok: true, saved: stmts.length });
    }

    // 1.47b Remote Vision Server Proxy (Render.com FastAPI ONNX for SigLIP 2 + DINOv3 — Auto-Wake + Cloud Indexing)
    if (pathname === '/api/vision/health' && request.method === 'GET') {
      const visionUrl = (env.VISION_API_URL || '').trim().replace(/\/+$/, '');
      if (!visionUrl) {
        return json({ ok: false, online: false, provider: 'غير مربوط' }, 200);
      }
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 28000);
        const upstream = await fetch(`${visionUrl}/health`, { method: 'GET', signal: ctrl.signal });
        clearTimeout(timer);
        if (!upstream.ok) {
          return json({ ok: false, online: false, status: upstream.status, provider: 'Render Cloud (SigLIP 2 + DINOv3)' }, 200);
        }
        const data = await upstream.json().catch(() => ({}));
        return json({
          ok: true,
          online: true,
          provider: 'Render Cloud (SigLIP 2 + DINOv3)',
          models: data.models || ['SigLIP 2', 'DINOv3'],
        });
      } catch (err) {
        return json({ ok: false, online: false, waking: true, error: err?.message || 'Waking up', provider: 'Render Cloud (SigLIP 2 + DINOv3)' }, 200);
      }
    }

    if (pathname === '/api/vision/embed' && request.method === 'POST') {
      const visionUrl = (env.VISION_API_URL || '').trim().replace(/\/+$/, '');
      if (!visionUrl) {
        return json({ enabled: false, error: 'VISION_API_URL not configured' }, 404);
      }
      const body = await request.text();
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 28000);
        const upstream = await fetch(`${visionUrl}/embed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!upstream.ok) {
          return json({ enabled: true, error: `Render HTTP ${upstream.status}` }, 502);
        }
        const data = await upstream.json();
        return json({ enabled: true, provider: 'Render Cloud', ...data });
      } catch (err) {
        return json({ enabled: true, error: err?.message || 'Render timeout' }, 504);
      }
    }

    if (pathname === '/api/vision/index-missing' && request.method === 'POST') {
      const visionUrl = (env.VISION_API_URL || '').trim().replace(/\/+$/, '');
      if (!visionUrl) {
        return json({ error: 'VISION_API_URL not configured' }, 404);
      }
      const body = await request.text();
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 55000);
        const upstream = await fetch(`${visionUrl}/index-missing`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!upstream.ok) {
          return json({ error: `Render HTTP ${upstream.status}` }, 502);
        }
        const data = await upstream.json();
        return json({ ok: true, provider: 'Render Cloud', ...data });
      } catch (err) {
        return json({ error: err?.message || 'Render indexing timeout' }, 504);
      }
    }

    if (pathname === '/api/vectors/pack' && request.method === 'GET') {
      const { eng, table } = await resolveVecTable(url.searchParams.get('engine'));
      const fresh = url.searchParams.get('fresh') === '1';
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/api/vectors/pack?engine=${eng}`, { method: 'GET' });
      if (!fresh) {
        const cached = await cache.match(cacheKey);
        if (cached) return cached;
      }

      const { results } = await env.DB.prepare(
        `SELECT v.id, v.vec
         FROM ${table} v
         INNER JOIN products p ON p.id = v.id
         WHERE p.is_archived = 0`
      ).all();

      const rows = results || [];
      const enc = new TextEncoder();
      const encodedIds = rows.map((r) => enc.encode(String(r.id)));
      const vecs = rows.map((r) => (r.vec instanceof Uint8Array ? r.vec : new Uint8Array(r.vec)));

      // Binary format: [uint32 count][for each: uint16 idLen, idBytes, uint16 vecLen, vecBytes]
      let totalBytes = 4;
      for (let i = 0; i < rows.length; i++) {
        totalBytes += 2 + encodedIds[i].length + 2 + vecs[i].length;
      }
      const out = new Uint8Array(totalBytes);
      const view = new DataView(out.buffer);
      view.setUint32(0, rows.length, true);
      let off = 4;
      for (let i = 0; i < rows.length; i++) {
        view.setUint16(off, encodedIds[i].length, true);
        off += 2;
        out.set(encodedIds[i], off);
        off += encodedIds[i].length;
        view.setUint16(off, vecs[i].length, true);
        off += 2;
        out.set(vecs[i], off);
        off += vecs[i].length;
      }

      const resp = new Response(out, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'public, max-age=180',
        },
      });
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
      return resp;
    }

    if (pathname === '/api/products/by-ids' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 60).map(String) : [];
      if (ids.length === 0) return json({ products: [] });
      const placeholders = ids.map(() => '?').join(',');
      const { results } = await env.DB.prepare(
        `SELECT * FROM products WHERE id IN (${placeholders})`
      ).bind(...ids).all();
      const byId = new Map((results || []).map((r) => [r.id, rowToProduct(r)]));
      const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
      return json({ products: ordered });
    }

    // 1.48 POST /api/ai/image-search — Instant Cloudflare Workers AI Vision + OCR Search (No indexing needed!)
    if (pathname === '/api/ai/image-search' && request.method === 'POST') {
      try {
      if (!env.AI) {
        return json({ error: 'Workers AI binding غير مفعل' }, 500);
      }
      const body = await request.json().catch(() => ({}));
      const rawDataUrl = String(body.imageBase64 || '').trim();
      if (!rawDataUrl) return json({ error: 'يرجى إرسال صورة' }, 400);

      const base64Part = rawDataUrl.includes(',') ? rawDataUrl.split(',')[1] : rawDataUrl;
      const dataUrl = rawDataUrl.startsWith('data:') ? rawDataUrl : `data:image/jpeg;base64,${base64Part}`;

      const visionPrompt = `Identify this Egyptian houseware/kitchen product and read any printed brand/model text (OCR).
Respond ONLY with a single raw minified JSON object starting with { and ending with } (NO markdown, NO asterisks, NO explanations):
{"name_ar":"اسم المنتج بالعامية المصرية (2-5 كلمات)","keywords":["كلمة1","كلمة2","كلمة3","كلمة4","كلمة5"],"ocr_text":["BrandOrModel"]}
Example: {"name_ar":"عصارة برتقال كهرباء سوناي","keywords":["عصارة","برتقال","موالح","سكويزر","سوناي"],"ocr_text":["SONAI"]}`;

      let aiRaw = '';
      let usedModel = '@cf/meta/llama-3.2-11b-vision-instruct';

      const runLlamaVision = async () => {
        const res = await env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct', {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: dataUrl } },
                { type: 'text', text: visionPrompt },
              ],
            },
          ],
          max_tokens: 220,
        });
        if (typeof res === 'string') return res;
        return res?.response ?? res?.choices?.[0]?.message?.content ?? '';
      };

      try {
        aiRaw = await runLlamaVision();
      } catch (err) {
        const msg = String(err?.message || err || '');
        if (/5016|agree|license/i.test(msg)) {
          try {
            await env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct', { prompt: 'agree' });
            aiRaw = await runLlamaVision();
          } catch {
            aiRaw = '';
          }
        }
        if (!aiRaw) {
          try {
            usedModel = '@cf/llava-hf/llava-1.5-7b-hf';
            const bin = atob(base64Part);
            const imgArr = new Array(bin.length);
            for (let i = 0; i < bin.length; i++) imgArr[i] = bin.charCodeAt(i);
            const res = await env.AI.run(usedModel, {
              image: imgArr,
              prompt: 'Identify this household/kitchen product. List its product type, material, color, and any visible brand/model text.',
              max_tokens: 160,
            });
            aiRaw = typeof res === 'string' ? res : (res?.description ?? res?.response ?? '');
          } catch (err2) {
            return json({ error: `فشل تحليل الصورة بـ Workers AI: ${err2?.message || msg}` }, 502);
          }
        }
      }

      // Parse JSON from AI response safely (handles both parsed object and string)
      let parsed = null;
      let aiText = '';
      if (aiRaw && typeof aiRaw === 'object') {
        parsed = aiRaw;
      } else {
        aiText = String(aiRaw || '');
        const jsonMatch = aiText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try { parsed = JSON.parse(jsonMatch[0]); } catch {}
        }
      }

      const nameAr = String(parsed?.name_ar || '').replace(/[*#`"]/g, '').trim();
      const rawKeywords = Array.isArray(parsed?.keywords) ? parsed.keywords : [];
      const rawOcr = Array.isArray(parsed?.ocr_text) ? parsed.ocr_text : [];

      const stopWords = new Set([
        'من', 'في', 'علي', 'على', 'مع', 'او', 'أو', 'و', 'ال', 'منتج', 'المنتج', 'اسم',
        'ادوات', 'منزلية', 'منزليه', 'للبيع', 'جديد', 'اصلي', 'ممتاز', 'بالعامية', 'بالعاميه',
        'المصرية', 'المصريه', 'كلمات', 'مفتاحية', 'keywords', 'name_ar', 'ocr_text', 'json',
      ]);
      const keywordSet = new Set();
      const addWords = (str) => {
        const cleanedStr = String(str || '').replace(/[*#`"\[\]{}:]/g, ' ');
        for (const w of cleanedStr.split(/[\s,،.\-–\/()]+/)) {
          const clean = w.trim();
          const norm = normalizeArabic(clean);
          if (norm.length >= 2 && !stopWords.has(norm) && !/^[a-z_]+$/i.test(clean)) {
            keywordSet.add(clean);
          }
        }
      };
      for (const k of rawKeywords) addWords(k);
      addWords(nameAr);
      if (keywordSet.size === 0 && aiText) addWords(aiText.slice(0, 140));

      const ocrList = rawOcr
        .map((s) => String(s || '').trim())
        .filter((s) => s.length >= 2 && !/^لا\s*يوجد|none|null|n\/a$/i.test(s))
        .slice(0, 6);

      const keywords = [...keywordSet].slice(0, 10);
      const searchTerms = [
        ...ocrList.map((t) => ({ raw: t, norm: normalizeArabic(t), isOcr: true })),
        ...keywords.slice(0, 8).map((t) => ({ raw: t, norm: normalizeArabic(t), isOcr: false })),
      ].filter((t) => t.norm.length >= 2);

      if (searchTerms.length === 0) {
        return json({ ok: true, model: usedModel, nameAr, keywords, ocrText: ocrList, matches: [] });
      }

      const likeConds = searchTerms.map(() => 'search_text LIKE ?');
      const likeBinds = searchTerms.map((t) => `%${t.norm}%`);
      const { results } = await env.DB.prepare(
        `SELECT id, title, search_text
         FROM products
         WHERE is_archived = 0 AND (${likeConds.join(' OR ')})
         ORDER BY date_ms DESC
         LIMIT 250`
      ).bind(...likeBinds).all();

      const scored = [];
      for (const r of results || []) {
        const normTitle = normalizeArabic(r.title || '');
        const normSearch = r.search_text || '';
        let pts = 0;
        let hitCount = 0;
        let ocrHit = false;
        for (const term of searchTerms) {
          if (term.isOcr && normSearch.includes(term.norm)) {
            pts += 48;
            hitCount++;
            ocrHit = true;
          } else if (normTitle.includes(term.norm)) {
            pts += 26;
            hitCount++;
          } else if (normSearch.includes(term.norm)) {
            pts += 12;
            hitCount++;
          }
        }
        if (hitCount > 0) {
          if (hitCount >= 2) pts += hitCount * 6;
          const score = Math.min(98, Math.max(25, Math.round(pts)));
          scored.push({ id: r.id, score, ocrHit });
        }
      }
      scored.sort((a, b) => b.score - a.score);

      return json({
        ok: true,
        model: usedModel,
        nameAr,
        keywords,
        ocrText: ocrList,
        matches: scored.slice(0, 30),
      });
      } catch (outerErr) {
        return json({ error: `AI Search Error: ${outerErr?.message || String(outerErr)}` }, 500);
      }
    }

    // 1.5 CHANNELS CRUD API
    if (pathname === '/api/channels' && request.method === 'GET') {
      await ensureDefaultChannel(env);
      const [chRows, countRows] = await Promise.all([
        env.DB.prepare('SELECT * FROM channels ORDER BY added_at ASC').all(),
        env.DB.prepare('SELECT channel, COUNT(*) AS c FROM products GROUP BY channel').all(),
      ]);
      const countMap = {};
      for (const r of countRows.results || []) countMap[r.channel] = r.c;
      const channels = (chRows.results || []).map((r) => formatChannelRow(r, countMap));
      return json({ channels });
    }

    if (pathname === '/api/channels' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const rawInput = String(body.input || body.username || '').trim();
      if (/t\.me\/(\+|joinchat\/)/i.test(rawInput)) {
        return json(
          {
            error:
              'ده رابط دعوة لقناة أو جروب خاص (t.me/+...) — تليجرام لا يسمح بسحب رسائل القنوات الخاصة من الويب. لازم تكون قناة عامة وليها يوزر (مثلاً: https://t.me/kayanelshater)',
          },
          400
        );
      }
      const username = extractUsernameFromInput(rawInput);
      if (!username) {
        return json({ error: 'من فضلك أدخل رابط قناة تليجرام عامة صحيح (مثلاً: https://t.me/kayanelshater أو @username)' }, 400);
      }
      try {
        const info = await fetchTelegramChannelMeta(username);
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO channels (username, title, avatar, subscribers, enabled, added_at)
           VALUES (?, ?, ?, ?, 1, ?)
           ON CONFLICT(username) DO UPDATE SET
             title=excluded.title, avatar=excluded.avatar, subscribers=excluded.subscribers, enabled=1`
        ).bind(username, info.title, info.avatar, info.subscribers, now).run();

        const row = await env.DB.prepare('SELECT * FROM channels WHERE username = ?').bind(username).first();
        const cnt = (await env.DB.prepare('SELECT COUNT(*) AS c FROM products WHERE channel = ?').bind(username).first())?.c || 0;
        return json({ ok: true, channel: formatChannelRow(row, { [username]: cnt }) });
      } catch (err) {
        return json({ error: err.message || 'فشل جلب بيانات القناة' }, 400);
      }
    }

    if (pathname.startsWith('/api/channels/') && request.method === 'PATCH') {
      const username = decodeURIComponent(pathname.slice('/api/channels/'.length)).toLowerCase();
      const body = await request.json().catch(() => ({}));
      if (body.refresh) {
        try {
          const info = await fetchTelegramChannelMeta(username);
          await env.DB.prepare(
            'UPDATE channels SET title = ?, avatar = ?, subscribers = ? WHERE username = ?'
          ).bind(info.title, info.avatar, info.subscribers, username).run();
        } catch (err) {
          return json({ error: err.message }, 400);
        }
      }
      if (body.enabled !== undefined) {
        await env.DB.prepare('UPDATE channels SET enabled = ? WHERE username = ?')
          .bind(body.enabled ? 1 : 0, username).run();
      }
      const row = await env.DB.prepare('SELECT * FROM channels WHERE username = ?').bind(username).first();
      if (!row) return json({ error: 'القناة غير موجودة' }, 404);
      const cnt = (await env.DB.prepare('SELECT COUNT(*) AS c FROM products WHERE channel = ?').bind(username).first())?.c || 0;
      return json({ ok: true, channel: formatChannelRow(row, { [username]: cnt }) });
    }

    if (pathname.startsWith('/api/channels/') && request.method === 'DELETE') {
      const username = decodeURIComponent(pathname.slice('/api/channels/'.length)).toLowerCase();
      const deleteProducts = url.searchParams.get('deleteProducts') === '1';
      await env.DB.prepare('DELETE FROM channels WHERE username = ?').bind(username).run();
      if (deleteProducts) {
        await env.DB.prepare('DELETE FROM products WHERE channel = ?').bind(username).run();
      }
      return json({ ok: true });
    }

    // 2. GET /api/meta (Edge-cached 60s unless ?fresh=1; slashes D1 reads on page loads!)
    if (pathname === '/api/meta') {
      const fresh = url.searchParams.get('fresh') === '1';
      const cache = caches.default;
      const cacheKey = new Request(url.origin + '/api/meta' + (url.searchParams.get('channel') ? `?channel=${url.searchParams.get('channel')}` : ''));
      if (!fresh) {
        const cached = await cache.match(cacheKey);
        if (cached) return cached;
      }

      await ensureDefaultChannel(env);
      const selectedChannel = (url.searchParams.get('channel') || '').trim().toLowerCase();
      const hasChFilter = selectedChannel && selectedChannel !== 'all';

      const [metaRows, chRows, chCounts, tabCounts] = await Promise.all([
        env.DB.prepare('SELECT key, value FROM meta').all(),
        env.DB.prepare('SELECT * FROM channels ORDER BY added_at ASC').all(),
        env.DB.prepare('SELECT channel, COUNT(*) AS c FROM products WHERE is_archived = 0 GROUP BY channel').all(),
        env.DB.prepare(
          'SELECT SUM(CASE WHEN is_favorite = 1 AND is_archived = 0 THEN 1 ELSE 0 END) AS favCount, SUM(CASE WHEN is_archived = 1 THEN 1 ELSE 0 END) AS archCount FROM products'
        ).first(),
      ]);

      const metaMap = {};
      for (const r of metaRows.results || []) metaMap[r.key] = r.value;

      const countMap = {};
      let grandTotal = 0;
      for (const r of chCounts.results || []) {
        countMap[r.channel] = r.c;
        grandTotal += r.c;
      }
      const channels = (chRows.results || []).map((r) => formatChannelRow(r, countMap));

      const blockedKeywords = (() => {
        try { return JSON.parse(metaMap.blockedKeywords || '[]'); } catch { return []; }
      })();

      const payload = {
        settings: {
          storeName: 'الشاطر للأدوات المنزلية',
          channelUsername: 'kayanelshater',
          lastSyncAt: metaMap.lastSyncAt || null,
        },
        channels,
        blockedKeywords,
        categories: [],
        allCategories: CATEGORIES.map((c) => c.name).concat(['أخرى']),
        stats: {
          totalAll: grandTotal,
          totalVisible: hasChFilter ? (countMap[selectedChannel] || 0) : grandTotal,
          totalOffers: 0,
          totalFavorites: tabCounts?.favCount || 0,
          totalArchived: tabCounts?.archCount || 0,
          totalBlockedKeywords: blockedKeywords.length,
          minPrice: 0,
          maxPrice: 10000,
        },
      };

      const resp = new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
        },
      });
      await cache.put(cacheKey, resp.clone());
      return resp;
    }

    // 3. GET /api/products
    if (pathname === '/api/products') {
      const conds = [];
      const binds = [];

      const tab = (url.searchParams.get('tab') || 'home').trim().toLowerCase();
      if (tab === 'favorites') {
        conds.push('is_favorite = 1');
        conds.push('is_archived = 0');
      } else if (tab === 'archive') {
        conds.push('is_archived = 1');
      } else {
        conds.push('is_archived = 0');
      }

      const channelFilter = (url.searchParams.get('channel') || '').trim().toLowerCase();
      if (channelFilter && channelFilter !== 'all') {
        conds.push('channel = ?');
        binds.push(channelFilter);
      }

      const q = (url.searchParams.get('q') || '').trim();
      if (q) {
        conds.push('search_text LIKE ?');
        binds.push(`%${normalizeArabic(q)}%`);
      }

      const category = (url.searchParams.get('category') || '').trim();
      if (category && category !== 'الكل') {
        conds.push('category = ?');
        binds.push(category);
      }

      const fromDate = (url.searchParams.get('fromDate') || '').trim();
      if (fromDate) {
        const ms = new Date(`${fromDate}T00:00:00+02:00`).getTime();
        if (!isNaN(ms)) {
          conds.push('date_ms >= ?');
          binds.push(ms);
        }
      }

      const toDate = (url.searchParams.get('toDate') || '').trim();
      if (toDate) {
        const ms = new Date(`${toDate}T23:59:59.999+02:00`).getTime();
        if (!isNaN(ms)) {
          conds.push('date_ms <= ?');
          binds.push(ms);
        }
      }

      const minPrice = url.searchParams.get('minPrice');
      if (minPrice !== null && minPrice !== '' && !isNaN(Number(minPrice))) {
        conds.push('price >= ?');
        binds.push(Number(minPrice));
      }

      const maxPrice = url.searchParams.get('maxPrice');
      if (maxPrice !== null && maxPrice !== '' && !isNaN(Number(maxPrice))) {
        conds.push('price <= ?');
        binds.push(Number(maxPrice));
      }

      if (url.searchParams.get('offers') === '1') {
        conds.push('(is_offer = 1 OR discount_percent > 0)');
      }
      if (url.searchParams.get('imported') === '1') {
        conds.push('is_imported = 1');
      }

      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const sort = url.searchParams.get('sort') || 'newest';
      let orderBy = 'date_ms DESC, message_id DESC';
      if (sort === 'price_asc') orderBy = 'CASE WHEN price IS NULL THEN 1 ELSE 0 END, price ASC, date_ms DESC';
      if (sort === 'price_desc') orderBy = 'CASE WHEN price IS NULL THEN 1 ELSE 0 END, price DESC, date_ms DESC';
      if (sort === 'discount') orderBy = 'discount_percent DESC, date_ms DESC';

      // Server-side pagination: only read 30 rows per page; skip COUNT(*) when frontend already knows total from /api/meta!
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit')) || 30));
      const offset = (page - 1) * limit;
      const skipCount = url.searchParams.get('skipCount') === '1';

      if (skipCount) {
        const pageRes = await env.DB.prepare(`SELECT * FROM products ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
          .bind(...binds, limit, offset)
          .all();
        const products = (pageRes.results || []).map(rowToProduct);
        return json({ total: null, page, limit, products });
      }

      const [pageRes, countRes] = await Promise.all([
        env.DB.prepare(`SELECT * FROM products ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
          .bind(...binds, limit, offset)
          .all(),
        env.DB.prepare(`SELECT COUNT(*) AS c FROM products ${where}`)
          .bind(...binds)
          .first(),
      ]);

      const products = (pageRes.results || []).map(rowToProduct);
      const total = countRes?.c || 0;
      return json({ total, page, limit, products });
    }

    // 4. POST /api/sync/batch (Cloudflare-native batched Telegram sync, 6 pages per call)
    if (pathname === '/api/sync/batch' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const mode = body.mode || 'latest';
      const rawCh = String(body.channel || 'kayanelshater').trim().toLowerCase();
      if (rawCh.startsWith('priv_')) {
        const totalProducts = (await env.DB.prepare('SELECT COUNT(*) AS c FROM products').first())?.c || 0;
        return json({
          ok: true,
          channel: rawCh,
          pagesFetched: 0,
          scannedPosts: 0,
          matchedInRange: 0,
          added: 0,
          updated: 0,
          currentDate: null,
          nextBeforeId: null,
          done: true,
          totalProducts,
        });
      }
      const channel = extractUsernameFromInput(rawCh) || 'kayanelshater';
      const fromDate = body.fromDate || null;
      const toDate = body.toDate || null;
      const pagesPerBatch = Math.min(8, Math.max(1, Number(body.pagesPerBatch) || 6));

      const fromMs = fromDate ? new Date(`${fromDate}T00:00:00+02:00`).getTime() : null;
      const toMs = toDate ? new Date(`${toDate}T23:59:59.999+02:00`).getTime() : null;

      let beforeId = body.beforeId ? Number(body.beforeId) : null;

      // Load saved range for THIS channel to enable Smart Jump AND Smart Gap-Skip!
      const savedRange = await env.DB.prepare(
        'SELECT MIN(message_id) AS minId, MAX(message_id) AS maxId, MIN(date_ms) AS minDateMs, MAX(date_ms) AS maxDateMs FROM products WHERE channel = ?'
      ).bind(channel).first();
      const savedMinId = savedRange?.minId ? Number(savedRange.minId) : null;
      const savedMaxId = savedRange?.maxId ? Number(savedRange.maxId) : null;
      const savedMinDateMs = savedRange?.minDateMs ? Number(savedRange.minDateMs) : null;

      // Smart jump on first batch (scoped strictly to THIS channel!)
      if (!beforeId && mode === 'dateRange' && toMs !== null) {
        const jumpRow = await env.DB.prepare(
          'SELECT MIN(message_id) AS jumpId FROM products WHERE channel = ? AND date_ms > ?'
        ).bind(channel, toMs).first();
        if (jumpRow && jumpRow.jumpId) beforeId = Number(jumpRow.jumpId);
      } else if (!beforeId && mode === 'older') {
        if (savedMinId) beforeId = savedMinId;
      }

      const newestExistingId = mode === 'latest' ? savedMaxId : null;

      let pagesFetched = 0;
      let scannedPosts = 0;
      let matchedInRange = 0;
      let currentDate = null;
      let done = false;
      const toUpsert = [];

      for (let i = 0; i < pagesPerBatch; i++) {
        const tgUrl = beforeId
          ? `https://t.me/s/${channel}?before=${beforeId}`
          : `https://t.me/s/${channel}`;
        const tgRes = await fetch(tgUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        });
        if (!tgRes.ok) {
          return json({ error: `Telegram HTTP ${tgRes.status}` }, 502);
        }
        const html = await tgRes.text();
        const { posts, nextBeforeId } = parseTelegramHtmlPage(html, channel);
        pagesFetched++;

        if (posts.length === 0) {
          done = true;
          break;
        }

        let oldestOnPageMs = null;
        let hitExistingLatest = false;

        for (const p of posts) {
          scannedPosts++;
          if (p.dateMs !== null && !isNaN(p.dateMs)) {
            if (oldestOnPageMs === null || p.dateMs < oldestOnPageMs) {
              oldestOnPageMs = p.dateMs;
              currentDate = p.date;
            }
          }
          if (mode === 'latest' && newestExistingId && p.messageId <= newestExistingId) {
            hitExistingLatest = true;
          }
          if (!p.isProduct) continue;

          if (mode === 'dateRange') {
            if (p.dateMs !== null && !isNaN(p.dateMs)) {
              if (toMs !== null && p.dateMs > toMs) continue;
              if (fromMs !== null && p.dateMs < fromMs) continue;
            }
            matchedInRange++;
          }
          toUpsert.push(p);
        }

        if (mode === 'dateRange' && fromMs !== null && oldestOnPageMs !== null && oldestOnPageMs < fromMs) {
          done = true;
          beforeId = nextBeforeId;
          break;
        }
        if (mode === 'latest' && hitExistingLatest) {
          done = true;
          beforeId = nextBeforeId;
          break;
        }
        if (!nextBeforeId || nextBeforeId === beforeId) {
          done = true;
          break;
        }

        // Smart Gap-Skip: if we entered the already-saved contiguous range [savedMinId..savedMaxId]
        // and still need older dates (fromMs < savedMinDateMs), jump straight to savedMinId!
        if (
          mode === 'dateRange' &&
          savedMinId &&
          savedMaxId &&
          nextBeforeId <= savedMaxId &&
          nextBeforeId > savedMinId
        ) {
          if (fromMs !== null && savedMinDateMs !== null && fromMs < savedMinDateMs) {
            beforeId = savedMinId;
          } else if (fromMs !== null && savedMinDateMs !== null && fromMs >= savedMinDateMs) {
            // Entire requested range is already inside our saved block!
            done = true;
            beforeId = savedMinId;
            break;
          } else {
            beforeId = nextBeforeId;
          }
        } else {
          beforeId = nextBeforeId;
        }
      }

      // Use INSERT OR IGNORE so existing products incur 0 writes and 0 COUNT(*) full-table scans!
      const blockedList = await getBlockedKeywords(env);
      const blockedRx = compileBlockedRegex(blockedList.map((k) => normalizeArabic(k)).filter(Boolean));
      const filteredUpsert = blockedRx
        ? toUpsert.filter((p) => !matchesBlockedKeyword(`${p.title} ${p.description}`, blockedRx))
        : toUpsert;

      let added = 0;
      let updated = 0;
      if (filteredUpsert.length > 0) {
        const stmts = filteredUpsert.map((p) =>
          env.DB.prepare(
            `INSERT OR IGNORE INTO products (
              id, message_id, channel, telegram_url, title, description, search_text,
              code, carton_qty, price, old_price, discount_percent, category, is_offer, is_imported,
              remote_images, date, date_ms, views
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            p.id, p.messageId, p.channel, p.telegramUrl, p.title, p.description, p.searchText,
            p.code, p.cartonQty || '', p.price, p.oldPrice, p.discountPercent, p.category, p.isOffer, p.isImported,
            JSON.stringify(p.remoteImages), p.date, p.dateMs, p.views
          )
        );
        for (let i = 0; i < stmts.length; i += 50) {
          const results = await env.DB.batch(stmts.slice(i, i + 50));
          for (const r of results) {
            if (r?.meta?.changes > 0) added += r.meta.changes;
          }
        }
        updated = Math.max(0, filteredUpsert.length - added);
      }

      const nowIso = new Date().toISOString();
      await Promise.all([
        env.DB.prepare(
          `INSERT INTO meta (key, value) VALUES ('lastSyncAt', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`
        ).bind(nowIso).run(),
        env.DB.prepare('UPDATE channels SET last_sync_at = ? WHERE username = ?').bind(nowIso, channel).run(),
      ]);

      return json({
        ok: true,
        channel,
        pagesFetched,
        scannedPosts,
        matchedInRange,
        added,
        updated,
        currentDate,
        nextBeforeId: beforeId,
        done,
      });
    }

    // 5. GET /api/export/csv
    if (pathname === '/api/export/csv') {
      const { results } = await env.DB.prepare('SELECT * FROM products ORDER BY message_id DESC').all();
      const headers = ['الكود', 'اسم المنتج', 'القسم', 'السعر', 'قبل الخصم', 'الخصم %', 'عرض', 'مستورد', 'رابط التليجرام', 'التاريخ'];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = (results || []).map((r) =>
        [
          r.code, r.title, r.category, r.price ?? '', r.old_price ?? '',
          r.discount_percent || '', r.is_offer ? 'نعم' : 'لا',
          r.is_imported ? 'نعم' : 'لا', r.telegram_url, r.date || '',
        ].map(esc).join(',')
      );
      const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="elshater-products.csv"',
        },
      });
    }

    // 5b. GET /api/hf/* — Same-origin Edge-cached proxy for SigLIP 2, DINOv3 & DINOv2 ONNX model files
    if (pathname.startsWith('/api/hf/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const hfPath = pathname.slice('/api/hf/'.length);
      if (
        !hfPath.startsWith('onnx-community/siglip2-base-patch16-224-ONNX/') &&
        !hfPath.startsWith('onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX/') &&
        !hfPath.startsWith('Xenova/siglip-base-patch16-224/') &&
        !hfPath.startsWith('Xenova/dinov2-small/') &&
        !hfPath.startsWith('onnx-community/dinov2-small/')
      ) {
        return json({ error: 'Model path not allowed' }, 403);
      }
      const targetUrl = `https://huggingface.co/${hfPath}`;
      const upstream = await fetch(targetUrl, {
        method: request.method,
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cf: { cacheTtl: 604800, cacheEverything: true },
      });
      const respHeaders = new Headers();
      const ct = upstream.headers.get('Content-Type');
      const cl = upstream.headers.get('Content-Length');
      if (ct) respHeaders.set('Content-Type', ct);
      if (cl) respHeaders.set('Content-Length', cl);
      respHeaders.set('Cache-Control', 'public, max-age=604800, immutable');
      respHeaders.set('Access-Control-Allow-Origin', '*');
      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        headers: respHeaders,
      });
    }

    // 6. Static Assets (public/) with SPA route fallback for /channels
    if (pathname === '/channels' || pathname === '/channels/') {
      const indexUrl = new URL('/index.html', request.url);
      return env.ASSETS.fetch(new Request(indexUrl, request));
    }
    return env.ASSETS.fetch(request);
  },
};
