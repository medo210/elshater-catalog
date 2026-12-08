const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const { parseTelegramPost } = require('./parser');
const { getProducts, saveProducts, getSettings, saveSettings } = require('./store');

const IMAGES_DIR = path.join(__dirname, '..', 'public', 'images', 'products');

function ensureImagesDir() {
  if (!fs.existsSync(IMAGES_DIR)) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
  }
}

async function fetchChannelPage(channel, beforeId = null) {
  const url = beforeId
    ? `https://t.me/s/${encodeURIComponent(channel)}?before=${beforeId}`
    : `https://t.me/s/${encodeURIComponent(channel)}`;

  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'ar,en;q=0.9',
    },
  });

  if (!res.ok) {
    throw new Error(`Telegram responded with HTTP ${res.status} for ${url}`);
  }

  const html = await res.text();
  const $ = cheerio.load(html);

  const moreHref = $('.tme_messages_more').attr('href') || '';
  const beforeMatch = moreHref.match(/before=(\d+)/);
  const nextBeforeId = beforeMatch ? Number(beforeMatch[1]) : null;

  const posts = [];
  $('.tgme_widget_message_wrap').each((_, wrap) => {
    const msg = $(wrap).find('.tgme_widget_message');
    const dataPost = msg.attr('data-post') || '';
    const parts = dataPost.split('/');
    const messageId = Number(parts[1]);
    if (!messageId) return;

    const textHtml = msg.find('.tgme_widget_message_text').html() || '';
    const rawText = textHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();

    const photos = [];
    msg.find('.tgme_widget_message_photo_wrap').each((__, p) => {
      const style = $(p).attr('style') || '';
      const m = style.match(/url\(['"]?(https?:\/\/[^'")]+)['"]?\)/);
      if (m && !photos.includes(m[1])) {
        photos.push(m[1]);
      }
    });

    // Also check video thumbnails if no photos
    if (photos.length === 0) {
      msg.find('.tgme_widget_message_video_thumb').each((__, v) => {
        const style = $(v).attr('style') || '';
        const m = style.match(/url\(['"]?(https?:\/\/[^'")]+)['"]?\)/);
        if (m && !photos.includes(m[1])) {
          photos.push(m[1]);
        }
      });
    }

    const date = msg.find('time').attr('datetime') || null;
    const views = msg.find('.tgme_widget_message_views').text().trim();

    const parsed = parseTelegramPost({
      messageId,
      channel,
      rawText,
      photos,
      date,
      views,
    });
    posts.push(parsed);
  });

  // Return posts newest-first and backfill any missing dates from adjacent messages
  posts.sort((a, b) => b.messageId - a.messageId);
  let lastKnownDate = null;
  for (let i = 0; i < posts.length; i++) {
    if (posts[i].date) lastKnownDate = posts[i].date;
    else if (lastKnownDate) posts[i].date = lastKnownDate;
  }
  for (let i = posts.length - 1; i >= 0; i--) {
    if (posts[i].date) lastKnownDate = posts[i].date;
    else if (lastKnownDate) posts[i].date = lastKnownDate;
  }
  return { posts, nextBeforeId };
}

async function downloadImage(url, filename) {
  ensureImagesDir();
  const dest = path.join(IMAGES_DIR, filename);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
    return `/images/products/${filename}`;
  }
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500) return null;
    fs.writeFileSync(dest, buf);
    return `/images/products/${filename}`;
  } catch {
    return null;
  }
}

async function cacheProductImages(products, concurrency = 10, onProgress = null, shouldCancel = null) {
  const tasks = [];
  for (const p of products) {
    if (!p.remoteImages || p.remoteImages.length === 0) continue;
    p.remoteImages.forEach((url, idx) => {
      tasks.push({ product: p, url, idx });
    });
  }

  let cursor = 0;
  let done = 0;
  const total = tasks.length;
  if (onProgress) onProgress(0, total);

  async function worker() {
    while (cursor < tasks.length) {
      if (shouldCancel && shouldCancel()) break;
      const task = tasks[cursor++];
      const ext = '.jpg';
      const filename = `${task.product.messageId}_${task.idx}${ext}`;
      const localPath = await downloadImage(task.url, filename);
      if (localPath) {
        if (!Array.isArray(task.product.images)) task.product.images = [];
        task.product.images[task.idx] = localPath;
      }
      done++;
      if (onProgress) onProgress(done, total);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, tasks.length || 1) }, () => worker());
  await Promise.all(workers);

  // Clean sparse slots
  for (const p of products) {
    if (Array.isArray(p.images)) {
      p.images = p.images.filter(Boolean);
    }
  }
}

/**
 * Sync products from Telegram channel
 * @param {object} opts
 * @param {'latest'|'older'|'initial'|'dateRange'} opts.mode
 * @param {number} opts.targetCount - number of products to pull
 * @param {string} opts.fromDate - YYYY-MM-DD (inclusive, for dateRange mode)
 * @param {string} opts.toDate - YYYY-MM-DD (inclusive, for dateRange mode)
 * @param {string} opts.channel - override channel username
 */
async function syncFromTelegram({
  mode = 'latest',
  targetCount = 160,
  fromDate = null,
  toDate = null,
  channel = null,
  onProgress = null,
  shouldCancel = null,
} = {}) {
  const settings = getSettings();
  const channelUsername = (channel || settings.channelUsername || 'kayanelshater').replace(/^@/, '').trim();
  const existing = getProducts();
  const existingMap = new Map(existing.map((p) => [p.id, p]));

  // Parse date bounds in local/Cairo day boundaries
  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00+02:00`).getTime() : null;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999+02:00`).getTime() : null;

  let beforeId = null;
  if (mode === 'older' && settings.oldestMessageId) {
    beforeId = settings.oldestMessageId;
  } else if (mode === 'dateRange' && toMs !== null && existing.length > 0) {
    // Smart jump: find the oldest already-saved message that is still strictly newer than toMs
    // so we skip all newer days/months and jump straight to the target date!
    let jumpId = null;
    for (const p of existing) {
      if (!p.date || !p.messageId) continue;
      const pMs = new Date(p.date).getTime();
      if (!isNaN(pMs) && pMs > toMs) {
        if (jumpId === null || p.messageId < jumpId) {
          jumpId = p.messageId;
        }
      }
    }
    if (jumpId !== null) {
      beforeId = jumpId;
    }
  }

  const maxPages =
    mode === 'dateRange'
      ? 1000
      : mode === 'latest'
        ? 6
        : Math.min(30, Math.ceil(targetCount / 12) + 4);

  const emit = (patch) => {
    if (typeof onProgress === 'function') onProgress(patch);
  };

  const newOrUpdated = [];
  let scannedPosts = 0;
  let pagesFetched = 0;
  let addedCount = 0;
  let updatedCount = 0;
  let matchedInRange = 0;
  let reachedExisting = false;
  let passedFromDate = false;
  let cancelled = false;
  let currentDate = null;
  let minSeenId = settings.oldestMessageId || null;
  let maxSeenId = settings.newestMessageId || null;

  emit({
    phase: 'fetching',
    maxPages,
    pagesFetched: 0,
    scannedPosts: 0,
    matchedInRange: 0,
    added: 0,
    updated: 0,
    currentDate: null,
    imagesDone: 0,
    imagesTotal: 0,
    message: 'جاري الاتصال بقناة التليجرام وبدء الفحص...',
  });

  while (pagesFetched < maxPages) {
    if (shouldCancel && shouldCancel()) {
      cancelled = true;
      break;
    }

    const { posts, nextBeforeId } = await fetchChannelPage(channelUsername, beforeId);
    pagesFetched++;

    if (posts.length === 0) break;

    let oldestOnPageMs = null;
    let oldestOnPageIso = null;

    for (const post of posts) {
      scannedPosts++;
      if (minSeenId === null || post.messageId < minSeenId) minSeenId = post.messageId;
      if (maxSeenId === null || post.messageId > maxSeenId) maxSeenId = post.messageId;

      const postMs = post.date ? new Date(post.date).getTime() : null;
      if (postMs !== null && !isNaN(postMs)) {
        if (oldestOnPageMs === null || postMs < oldestOnPageMs) {
          oldestOnPageMs = postMs;
          oldestOnPageIso = post.date;
        }
      }

      if (!post.isProduct) continue;

      if (mode === 'dateRange') {
        if (postMs !== null && !isNaN(postMs)) {
          if (toMs !== null && postMs > toMs) continue; // newer than range, keep paginating
          if (fromMs !== null && postMs < fromMs) continue; // older than range
        }
        matchedInRange++;
      }

      const prev = existingMap.get(post.id);
      if (prev) {
        const merged = {
          ...post,
          hidden: prev.hidden,
          inStock: prev.inStock,
          featured: prev.featured,
          customTitle: prev.customTitle,
          customPrice: prev.customPrice,
          customOldPrice: prev.customOldPrice,
          customCategory: prev.customCategory,
          notes: prev.notes,
          images: prev.images && prev.images.length > 0 ? prev.images : [],
        };
        existingMap.set(post.id, merged);
        newOrUpdated.push(merged);
        updatedCount++;
        if (mode === 'latest') {
          reachedExisting = true;
        }
      } else {
        existingMap.set(post.id, post);
        newOrUpdated.push(post);
        addedCount++;
      }
    }

    if (oldestOnPageIso) currentDate = oldestOnPageIso;

    emit({
      phase: 'fetching',
      pagesFetched,
      scannedPosts,
      matchedInRange,
      added: addedCount,
      updated: updatedCount,
      currentDate,
      message: `جاري فحص صفحة ${pagesFetched} من التليجرام...`,
    });

    if (mode === 'dateRange' && fromMs !== null && oldestOnPageMs !== null && oldestOnPageMs < fromMs) {
      passedFromDate = true;
      break;
    }
    if (mode === 'latest' && reachedExisting) break;
    if (mode !== 'dateRange' && addedCount >= targetCount) break;
    if (!nextBeforeId || nextBeforeId === beforeId) break;
    beforeId = nextBeforeId;

    await new Promise((r) => setTimeout(r, 150));
  }

  // Download & cache images locally for newly added / missing-image products
  const needsImages = newOrUpdated.filter(
    (p) => !p.images || p.images.length < (p.remoteImages || []).length
  );
  if (needsImages.length > 0 && !(shouldCancel && shouldCancel())) {
    emit({
      phase: 'images',
      message: `جاري تحميل وحفظ صور ${needsImages.length} منتج...`,
    });
    await cacheProductImages(
      needsImages,
      10,
      (done, total) => {
        emit({
          phase: 'images',
          imagesDone: done,
          imagesTotal: total,
          message: `جاري تحميل الصور (${done} من ${total})...`,
        });
      },
      shouldCancel
    );
  }

  emit({ phase: 'saving', message: 'جاري حفظ البيانات...' });

  const allProducts = saveProducts(Array.from(existingMap.values()));
  saveSettings({
    channelUsername,
    lastSyncAt: new Date().toISOString(),
    oldestMessageId: minSeenId,
    newestMessageId: maxSeenId,
  });

  const result = {
    mode,
    channel: channelUsername,
    pagesFetched,
    scannedPosts,
    added: addedCount,
    updated: updatedCount,
    matchedInRange,
    reachedDateLimit: passedFromDate,
    cancelled,
    totalProducts: allProducts.length,
    oldestMessageId: minSeenId,
    newestMessageId: maxSeenId,
    currentDate,
  };

  emit({
    phase: cancelled ? 'cancelled' : 'done',
    ...result,
    message: cancelled
      ? `تم إيقاف السحب وحفظ ${addedCount} منتج جديد بنجاح.`
      : `تم الانتهاء بنجاح!`,
  });

  return result;
}

module.exports = {
  syncFromTelegram,
  fetchChannelPage,
};
