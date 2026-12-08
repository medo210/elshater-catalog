const PAGE_SIZE = 15;

const state = {
  meta: null,
  products: [],
  currentPage: 1,
  activePreset: 'all',
  filters: {
    q: '',
    category: 'الكل',
    fromDate: '',
    toDate: '',
    minPrice: '',
    maxPrice: '',
    offers: false,
    imported: false,
    sort: 'newest',
  },
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// ==================== HELPERS ====================
function formatPrice(n) {
  if (n === null || n === undefined || isNaN(n)) return 'بدون سعر';
  return `${Number(n).toLocaleString('en-US')} جنيه`;
}

function formatShortDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}/${m}/${day}`;
  } catch {
    return '';
  }
}

function formatFullDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-EG-u-nu-latn', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function toInputDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPresetRange(preset) {
  const now = new Date();
  if (preset === 'today') {
    const s = toInputDate(now);
    return { fromDate: s, toDate: s };
  }
  if (preset === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const s = toInputDate(y);
    return { fromDate: s, toDate: s };
  }
  if (preset === 'this_month') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    return { fromDate: toInputDate(first), toDate: toInputDate(now) };
  }
  if (preset === 'last_month') {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    return { fromDate: toInputDate(first), toDate: toInputDate(last) };
  }
  return { fromDate: '', toDate: '' };
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastTimer;
function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function debounce(fn, ms = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

async function copyCode(code, btnEl) {
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = code;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  showToast(`تم نسخ الكود: ${code} ✓`);
  if (btnEl) {
    const orig = btnEl.innerHTML;
    btnEl.classList.add('copied');
    btnEl.textContent = `✓ ${code}`;
    setTimeout(() => {
      btnEl.classList.remove('copied');
      btnEl.innerHTML = orig;
    }, 1300);
  }
}

// ==================== API ====================
async function fetchMeta() {
  const res = await fetch('/api/meta');
  state.meta = await res.json();
  renderMeta();
}

async function fetchProducts(resetPage = true) {
  const params = new URLSearchParams();
  const f = state.filters;
  if (f.q) params.set('q', f.q);
  if (f.category && f.category !== 'الكل') params.set('category', f.category);
  if (f.fromDate) params.set('fromDate', f.fromDate);
  if (f.toDate) params.set('toDate', f.toDate);
  if (f.minPrice) params.set('minPrice', f.minPrice);
  if (f.maxPrice) params.set('maxPrice', f.maxPrice);
  if (f.offers) params.set('offers', '1');
  if (f.imported) params.set('imported', '1');
  if (f.sort) params.set('sort', f.sort);

  const res = await fetch(`/api/products?${params.toString()}`);
  const data = await res.json();
  state.products = data.products || [];
  if (resetPage) state.currentPage = 1;
  renderProducts();
  renderPagination();
  updateResetButton();
}

// ==================== RENDER ====================
function renderMeta() {
  if (!state.meta) return;
  const { settings, categories, stats } = state.meta;

  const headerName = $('#headerStoreName');
  if (headerName) headerName.textContent = settings.storeName || 'الشاطر للأدوات المنزلية';
  $('#lastSyncText').innerHTML = settings.lastSyncAt
    ? `<span class="meta-pill-group">
         <span class="meta-pill subtle">🕒 آخر تحديث: ${escapeHtml(formatFullDate(settings.lastSyncAt))}</span>
         <span class="meta-pill gold">🗂️ إجمالي القناة: ${Number(stats.totalVisible || 0).toLocaleString('en-US')} منتج</span>
       </span>`
    : '';

  const pillsWrap = $('#categoryPills');
  const allBtn = `
    <button class="cat-pill ${state.filters.category === 'الكل' ? 'active' : ''}" data-cat="الكل">
      الكل <span class="count">${stats.totalVisible}</span>
    </button>
  `;
  const catBtns = categories
    .map(
      (c) => `
      <button class="cat-pill ${state.filters.category === c.name ? 'active' : ''}" data-cat="${escapeHtml(c.name)}">
        ${escapeHtml(c.name)} <span class="count">${c.count}</span>
      </button>
    `
    )
    .join('');
  pillsWrap.innerHTML = allBtn + catBtns;
}

function renderProducts() {
  const grid = $('#productsGrid');
  const total = state.products.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (state.currentPage > totalPages) state.currentPage = totalPages;

  const start = (state.currentPage - 1) * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, total);
  const pageItems = state.products.slice(start, end);

  if (total === 0) {
    $('#resultsCountText').innerHTML = `<span class="meta-pill subtle">لا توجد منتجات مطابقة للفلاتر الحالية</span>`;
    grid.innerHTML = `
      <div class="empty-state">
        <h3>لا توجد منتجات في هذه الفترة أو الفلتر 🔎</h3>
        <p style="margin-top:6px;">لو اخترت تاريخ أقدم، اضغط على زرار <strong>"📡 سحب هذه الفترة من التليجرام"</strong> فوق عشان نسحب منتجاتها من القناة.</p>
      </div>
    `;
    return;
  }

  $('#resultsCountText').innerHTML = `
    <span class="meta-pill-group">
      <span class="meta-pill">📦 المعروض: ${start + 1} – ${end} من ${total.toLocaleString('en-US')} منتج</span>
      <span class="meta-pill subtle">صفحة ${state.currentPage} من ${totalPages}</span>
    </span>
  `;

  grid.innerHTML = pageItems
    .map((p) => {
      const img = p.displayImages[0] || '';
      const hasDiscount = p.effectiveDiscountPercent > 0;
      const dateStr = formatShortDate(p.date);

      return `
        <article class="product-card">
          <div class="product-media" data-zoom-img="${escapeHtml(img)}" data-zoom-title="${escapeHtml(p.effectiveTitle)}">
            <img src="${escapeHtml(img)}" alt="${escapeHtml(p.effectiveTitle)}" loading="lazy" />
            <div class="card-badges">
              ${hasDiscount ? `<span class="badge badge-danger">وفر ${p.effectiveDiscountPercent}%</span>` : ''}
              ${!hasDiscount && p.isOffer ? `<span class="badge badge-danger">🔥 عرض</span>` : ''}
            </div>
            ${dateStr ? `<span class="card-date-badge" title="تاريخ رسالة المنتج">📅 ${dateStr}</span>` : ''}
            ${p.displayImages.length > 1 ? `<span class="photo-count-badge">📷 ${p.displayImages.length}</span>` : ''}
          </div>
          <div class="product-body">
            <div class="product-meta-row">
              <span class="product-cat">${escapeHtml(p.effectiveCategory)}</span>
              ${
                p.code
                  ? `<button type="button" class="code-copy-btn" data-copy-code="${escapeHtml(p.code)}" title="اضغط لنسخ الكود">📋 ${escapeHtml(p.code)}</button>`
                  : ''
              }
            </div>
            <h3 class="product-title" data-open-detail="${escapeHtml(p.id)}">${escapeHtml(p.effectiveTitle)}</h3>
            <div class="product-footer-row">
              <div class="price-wrap">
                <span class="price-current">${formatPrice(p.effectivePrice)}</span>
                ${p.effectiveOldPrice ? `<span class="price-old">${formatPrice(p.effectiveOldPrice)}</span>` : ''}
              </div>
              <div class="card-action-btns">
                <button type="button" class="btn-card-details" data-open-detail="${escapeHtml(p.id)}">📄 تفاصيل</button>
                <a href="${escapeHtml(p.telegramUrl)}" target="_blank" rel="noopener" class="btn-card-tg">
                  <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>
                  تليجرام
                </a>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderPagination() {
  const wrap = $('#paginationWrap');
  const total = state.products.length;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  if (totalPages <= 1) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    return;
  }

  wrap.classList.remove('hidden');
  const cur = state.currentPage;

  // Build visible page list (shows up to 9 pages directly, or smart window with first/last)
  const pages = [];
  if (totalPages <= 10) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    let winStart = Math.max(2, cur - 3);
    let winEnd = Math.min(totalPages - 1, cur + 3);
    if (cur <= 4) winEnd = 7;
    if (cur >= totalPages - 3) winStart = totalPages - 6;

    if (winStart > 2) pages.push('...');
    for (let i = winStart; i <= winEnd; i++) pages.push(i);
    if (winEnd < totalPages - 1) pages.push('...');
    pages.push(totalPages);
  }

  let html = `<button class="page-btn" data-page="${cur - 1}" ${cur === 1 ? 'disabled' : ''}>السابق</button>`;
  for (const p of pages) {
    if (p === '...') {
      html += `<span class="page-ellipsis">...</span>`;
    } else {
      html += `<button class="page-btn ${p === cur ? 'active' : ''}" data-page="${p}">${p}</button>`;
    }
  }
  html += `<button class="page-btn" data-page="${cur + 1}" ${cur === totalPages ? 'disabled' : ''}>التالي</button>`;

  wrap.innerHTML = html;
}

function updateResetButton() {
  const f = state.filters;
  const dirty =
    f.q ||
    f.category !== 'الكل' ||
    f.fromDate ||
    f.toDate ||
    f.minPrice ||
    f.maxPrice ||
    f.offers ||
    f.imported ||
    f.sort !== 'newest';
  $('#resetFiltersBtn').classList.toggle('hidden', !dirty);
}

// ==================== IMAGE LIGHTBOX ====================
function openLightbox(src, title = '') {
  if (!src) return;
  $('#lightboxImg').src = src;
  $('#lightboxCaption').textContent = title;
  $('#imageLightbox').classList.remove('hidden');
}

function closeLightbox() {
  $('#imageLightbox').classList.add('hidden');
}

// ==================== PRODUCT DETAIL MODAL ====================
function openProductModal(id) {
  const p = state.products.find((x) => x.id === id);
  if (!p) return;

  const imgs = p.displayImages.length ? p.displayImages : [''];
  const thumbsHtml =
    imgs.length > 1
      ? `<div class="detail-thumbs">${imgs
          .map(
            (src, i) =>
              `<img src="${escapeHtml(src)}" class="${i === 0 ? 'active' : ''}" data-switch-img="${escapeHtml(src)}" />`
          )
          .join('')}</div>`
      : '';

  $('#productModalContent').innerHTML = `
    <div>
      <img src="${escapeHtml(imgs[0])}" class="detail-main-img" id="detailMainImg" alt="${escapeHtml(p.effectiveTitle)}" />
      ${thumbsHtml}
    </div>
    <div class="detail-info">
      <div class="product-meta-row">
        <span class="badge badge-gold">${escapeHtml(p.effectiveCategory)}</span>
        ${
          p.code
            ? `<button type="button" class="code-copy-btn" data-copy-code="${escapeHtml(p.code)}" title="اضغط لنسخ الكود">📋 ${escapeHtml(p.code)}</button>`
            : ''
        }
      </div>
      <h2>${escapeHtml(p.effectiveTitle)}</h2>
      <div class="small muted">📅 تاريخ الرسالة: <strong>${formatFullDate(p.date)}</strong></div>
      <div class="detail-price-box">
        <span class="price-current">${formatPrice(p.effectivePrice)}</span>
        ${p.effectiveOldPrice ? `<span class="price-old">${formatPrice(p.effectiveOldPrice)}</span>` : ''}
        ${p.effectiveDiscountPercent > 0 ? `<span class="badge badge-danger">وفر ${p.effectiveDiscountPercent}%</span>` : ''}
      </div>
      <div class="detail-desc">${escapeHtml(p.description || p.rawText)}</div>
      <div class="detail-actions">
        ${
          p.code
            ? `<button class="btn btn-primary" data-copy-code="${escapeHtml(p.code)}">📋 نسخ الكود (${escapeHtml(p.code)})</button>`
            : ''
        }
        <a href="${escapeHtml(p.telegramUrl)}" target="_blank" rel="noopener" class="btn btn-outline">فتح البوست على التليجرام ↗</a>
      </div>
    </div>
  `;

  $('#productModal').classList.remove('hidden');

  $('#productModalContent').querySelectorAll('[data-switch-img]').forEach((thumb) => {
    thumb.addEventListener('click', () => {
      $('#detailMainImg').src = thumb.dataset.switchImg;
      $('#productModalContent').querySelectorAll('[data-switch-img]').forEach((t) => t.classList.remove('active'));
      thumb.classList.add('active');
    });
  });

  $('#productModalContent').querySelectorAll('[data-copy-code]').forEach((btn) => {
    btn.addEventListener('click', () => copyCode(btn.dataset.copyCode, btn));
  });
}

// ==================== LIVE SYNC WITH PROGRESS ====================
let syncPollTimer = null;
let batchCancelRequested = false;

function formatElapsed(ms = 0) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function computeProgressPercent(s) {
  if (!s.running) return 100;
  if (s.phase === 'images' && s.imagesTotal > 0) {
    return Math.min(99, Math.max(5, Math.round((s.imagesDone / s.imagesTotal) * 100)));
  }
  if (s.mode === 'dateRange' && s.fromDate && s.currentDate) {
    const startMs = new Date(`${s.toDate || toInputDate(new Date())}T23:59:59+02:00`).getTime();
    const endMs = new Date(`${s.fromDate}T00:00:00+02:00`).getTime();
    const curMs = new Date(s.currentDate).getTime();
    if (startMs > endMs && !isNaN(curMs)) {
      const pct = Math.round(((startMs - curMs) / (startMs - endMs)) * 100);
      return Math.min(95, Math.max(5, pct));
    }
  }
  if (s.maxPages > 0 && s.pagesFetched > 0) {
    return Math.min(92, Math.max(6, Math.round((s.pagesFetched / s.maxPages) * 100)));
  }
  return null;
}

function renderSyncStatus(s) {
  const box = $('#syncStatusBox');
  const btnLatest = $('#syncLatestBtn');
  const btnRange = $('#syncRangeBtn');

  if (!s || s.phase === 'idle') {
    box.classList.add('hidden');
    btnLatest.disabled = false;
    btnRange.disabled = false;
    return;
  }

  box.classList.remove('hidden');
  btnLatest.disabled = Boolean(s.running);
  btnRange.disabled = Boolean(s.running);

  const phaseLabels = {
    fetching: '📡 جاري فحص رسائل القناة',
    images: '🖼️ جاري تحميل وحفظ الصور',
    saving: '💾 جاري حفظ قاعدة البيانات',
    done: '✅ اكتمل السحب بنجاح',
    cancelled: '⏹️ تم إيقاف السحب وحفظ البيانات',
    error: '❌ حدث خطأ أثناء السحب',
  };

  const titleText = phaseLabels[s.phase] || s.message;
  const pct = computeProgressPercent(s);
  const reachedDateStr = s.currentDate ? formatShortDate(s.currentDate) : '—';
  const rangeLabel =
    s.mode === 'dateRange' && (s.fromDate || s.toDate)
      ? `(${s.fromDate || 'البداية'} ← ${s.toDate || 'اليوم'})`
      : '';

  box.innerHTML = `
    <div class="sync-head-row">
      <div class="sync-title">
        ${s.running ? '<span class="sync-spinner"></span>' : ''}
        <span>${escapeHtml(titleText)} ${escapeHtml(rangeLabel)}</span>
      </div>
      <div class="sync-right-controls">
        <span class="sync-timer" title="الوقت المنقضي">⏱️ ${formatElapsed(s.elapsedMs)}</span>
        ${s.running ? '<button type="button" class="btn-stop" id="cancelSyncBtn">⏹ إيقاف وحفظ</button>' : ''}
      </div>
    </div>

    <div class="sync-progress-track">
      <div class="sync-progress-fill ${pct === null ? 'indeterminate' : ''}" style="width:${pct ?? 35}%"></div>
    </div>

    <div class="sync-stats-row">
      <span class="sync-stat-pill">📄 الصفحات: <strong>${s.pagesFetched || 0}</strong></span>
      <span class="sync-stat-pill">🔍 رسائل مفحوصة: <strong>${s.scannedPosts || 0}</strong></span>
      <span class="sync-stat-pill">📅 وصلنا لتاريخ: <strong>${reachedDateStr}</strong></span>
      ${
        s.mode === 'dateRange'
          ? `<span class="sync-stat-pill">📦 في الفترة: <strong>${s.matchedInRange || 0}</strong></span>`
          : ''
      }
      <span class="sync-stat-pill">✨ جديد: <strong>${s.added || 0}</strong> • محدّث: <strong>${s.updated || 0}</strong></span>
      ${
        s.imagesTotal > 0
          ? `<span class="sync-stat-pill">🖼️ الصور: <strong>${s.imagesDone || 0} / ${s.imagesTotal}</strong></span>`
          : ''
      }
      <span class="sync-stat-pill">🗂️ الإجمالي بالموقع: <strong>${s.totalProducts || 0}</strong></span>
    </div>

    ${s.message && s.running ? `<div class="small" style="opacity:0.85;">${escapeHtml(s.message)}</div>` : ''}
    ${s.error ? `<div class="small" style="color:#FCA5A5;">${escapeHtml(s.error)}</div>` : ''}
  `;

  const cancelBtn = $('#cancelSyncBtn');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', async () => {
      cancelBtn.disabled = true;
      cancelBtn.textContent = 'جاري الإيقاف...';
      batchCancelRequested = true;
      fetch('/api/sync/cancel', { method: 'POST' }).catch(() => {});
    });
  }
}

async function pollSyncStatus(wasRunning = true) {
  try {
    const res = await fetch('/api/sync/status');
    if (!res.ok) return; // On Cloudflare Workers, /api/sync/status doesn't exist (uses batched sync)
    const s = await res.json();
    if (s.running) {
      renderSyncStatus(s);
      clearTimeout(syncPollTimer);
      syncPollTimer = setTimeout(() => pollSyncStatus(true), 550);
    } else if (wasRunning && s.phase !== 'idle') {
      renderSyncStatus(s);
      if (s.phase === 'done' || s.phase === 'cancelled') {
        showToast(`تم السحب! جديد: ${s.added || 0} منتج ✓`);
        await fetchMeta();
        await fetchProducts(true);
      }
    }
  } catch {}
}

async function runBatchedSync(payload) {
  batchCancelRequested = false;
  const startedAt = Date.now();
  const maxPages = payload.mode === 'dateRange' ? 1000 : payload.mode === 'latest' ? 6 : 20;
  let beforeId = null;

  const progress = {
    running: true,
    phase: 'fetching',
    mode: payload.mode,
    fromDate: payload.fromDate || null,
    toDate: payload.toDate || null,
    maxPages,
    pagesFetched: 0,
    scannedPosts: 0,
    matchedInRange: 0,
    added: 0,
    updated: 0,
    currentDate: null,
    imagesDone: 0,
    imagesTotal: 0,
    totalProducts: state.meta?.stats?.totalVisible || 0,
    elapsedMs: 0,
    message: 'جاري الاتصال بقناة التليجرام...',
    error: null,
  };

  renderSyncStatus(progress);
  const ticker = setInterval(() => {
    if (!progress.running) return;
    progress.elapsedMs = Date.now() - startedAt;
    const timerEl = document.querySelector('.sync-timer');
    if (timerEl) timerEl.textContent = `⏱️ ${formatElapsed(progress.elapsedMs)}`;
  }, 500);

  try {
    while (progress.pagesFetched < maxPages && !batchCancelRequested) {
      const res = await fetch('/api/sync/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: payload.mode,
          fromDate: payload.fromDate || null,
          toDate: payload.toDate || null,
          beforeId,
          pagesPerBatch: 6,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل السحب');

      progress.pagesFetched += data.pagesFetched || 0;
      progress.scannedPosts += data.scannedPosts || 0;
      progress.matchedInRange += data.matchedInRange || 0;
      progress.added += data.added || 0;
      progress.updated += data.updated || 0;
      if (data.currentDate) progress.currentDate = data.currentDate;
      progress.totalProducts = data.totalProducts ?? progress.totalProducts;
      progress.elapsedMs = Date.now() - startedAt;
      progress.message = `جاري فحص صفحة ${progress.pagesFetched} من التليجرام...`;
      beforeId = data.nextBeforeId;

      renderSyncStatus(progress);
      if (data.done || !beforeId) break;
    }

    progress.running = false;
    progress.elapsedMs = Date.now() - startedAt;
    progress.phase = batchCancelRequested ? 'cancelled' : 'done';
    progress.message = batchCancelRequested ? 'تم إيقاف السحب وحفظ البيانات.' : 'اكتمل السحب بنجاح!';
    renderSyncStatus(progress);
    showToast(`تم السحب! جديد: ${progress.added} منتج ✓`);
    await fetchMeta();
    await fetchProducts(true);
  } catch (err) {
    progress.running = false;
    progress.elapsedMs = Date.now() - startedAt;
    progress.phase = 'error';
    progress.error = err.message;
    renderSyncStatus(progress);
  } finally {
    clearInterval(ticker);
  }
}

async function runSync(payload) {
  try {
    // Try local Express /api/sync first; if 404/405 (Cloudflare Worker), use batched sync!
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 404 || res.status === 405) {
      await runBatchedSync(payload);
      return;
    }
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'فشل بدء السحب');
      return;
    }
    pollSyncStatus(true);
  } catch {
    await runBatchedSync(payload);
  }
}

// ==================== EVENTS ====================
function applyPreset(preset) {
  state.activePreset = preset;
  $$('.preset-btn').forEach((b) => b.classList.toggle('active', b.dataset.preset === preset));
  const { fromDate, toDate } = getPresetRange(preset);
  state.filters.fromDate = fromDate;
  state.filters.toDate = toDate;
  $('#fromDateInput').value = fromDate;
  $('#toDateInput').value = toDate;
  fetchProducts(true);
}

function bindEvents() {
  // Search
  $('#globalSearch').addEventListener(
    'input',
    debounce(() => {
      state.filters.q = $('#globalSearch').value.trim();
      $('#clearSearchBtn').classList.toggle('hidden', !state.filters.q);
      fetchProducts(true);
    }, 240)
  );
  $('#clearSearchBtn').addEventListener('click', () => {
    $('#globalSearch').value = '';
    state.filters.q = '';
    $('#clearSearchBtn').classList.add('hidden');
    fetchProducts(true);
  });

  // Date presets
  $$('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });

  // Custom date inputs
  const onDateInput = () => {
    state.activePreset = 'custom';
    $$('.preset-btn').forEach((b) => b.classList.remove('active'));
    state.filters.fromDate = $('#fromDateInput').value;
    state.filters.toDate = $('#toDateInput').value;
    fetchProducts(true);
  };
  $('#fromDateInput').addEventListener('change', onDateInput);
  $('#toDateInput').addEventListener('change', onDateInput);

  // Sync latest
  $('#syncLatestBtn').addEventListener('click', () => {
    runSync({ mode: 'latest', targetCount: 80 });
  });

  // Sync by selected date range
  $('#syncRangeBtn').addEventListener('click', () => {
    const fromDate = $('#fromDateInput').value;
    const toDate = $('#toDateInput').value;
    if (!fromDate && !toDate) {
      runSync({ mode: 'older', targetCount: 120 });
      return;
    }
    runSync({ mode: 'dateRange', fromDate: fromDate || null, toDate: toDate || null });
  });

  // Category pills
  $('#categoryPills').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-pill');
    if (!btn) return;
    state.filters.category = btn.dataset.cat;
    $$('#categoryPills .cat-pill').forEach((b) => b.classList.toggle('active', b === btn));
    fetchProducts(true);
  });

  // Price, checkboxes, sort
  const onPrice = debounce(() => {
    state.filters.minPrice = $('#minPriceInput').value.trim();
    state.filters.maxPrice = $('#maxPriceInput').value.trim();
    fetchProducts(true);
  }, 280);
  $('#minPriceInput').addEventListener('input', onPrice);
  $('#maxPriceInput').addEventListener('input', onPrice);

  $('#offersOnlyCheck').addEventListener('change', (e) => {
    state.filters.offers = e.target.checked;
    fetchProducts(true);
  });
  $('#importedOnlyCheck').addEventListener('change', (e) => {
    state.filters.imported = e.target.checked;
    fetchProducts(true);
  });
  $('#sortSelect').addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    fetchProducts(true);
  });

  $('#resetFiltersBtn').addEventListener('click', () => {
    state.filters = {
      q: '',
      category: 'الكل',
      fromDate: '',
      toDate: '',
      minPrice: '',
      maxPrice: '',
      offers: false,
      imported: false,
      sort: 'newest',
    };
    state.activePreset = 'all';
    $$('.preset-btn').forEach((b) => b.classList.toggle('active', b.dataset.preset === 'all'));
    $('#globalSearch').value = '';
    $('#clearSearchBtn').classList.add('hidden');
    $('#fromDateInput').value = '';
    $('#toDateInput').value = '';
    $('#minPriceInput').value = '';
    $('#maxPriceInput').value = '';
    $('#offersOnlyCheck').checked = false;
    $('#importedOnlyCheck').checked = false;
    $('#sortSelect').value = 'newest';
    renderMeta();
    fetchProducts(true);
  });

  // Product grid click delegation (copy code, zoom image, OR open detail modal)
  $('#productsGrid').addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy-code]');
    if (copyBtn) {
      e.stopPropagation();
      copyCode(copyBtn.dataset.copyCode, copyBtn);
      return;
    }
    const zoomEl = e.target.closest('[data-zoom-img]');
    if (zoomEl) {
      openLightbox(zoomEl.dataset.zoomImg, zoomEl.dataset.zoomTitle || '');
      return;
    }
    const openEl = e.target.closest('[data-open-detail]');
    if (openEl) {
      openProductModal(openEl.dataset.openDetail);
    }
  });

  // Lightbox close
  $('#closeLightbox').addEventListener('click', closeLightbox);
  $('#imageLightbox').addEventListener('click', (e) => {
    if (e.target.id === 'imageLightbox') closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeLightbox();
      $('#productModal').classList.add('hidden');
    }
  });

  // Pagination clicks
  $('#paginationWrap').addEventListener('click', (e) => {
    const btn = e.target.closest('.page-btn');
    if (!btn || btn.disabled) return;
    const page = Number(btn.dataset.page);
    if (!page || page === state.currentPage) return;
    state.currentPage = page;
    renderProducts();
    renderPagination();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Modal close
  $('#closeProductModal').addEventListener('click', () => $('#productModal').classList.add('hidden'));
  $('#productModal').addEventListener('click', (e) => {
    if (e.target.id === 'productModal') $('#productModal').classList.add('hidden');
  });
}

// ==================== INIT ====================
async function init() {
  bindEvents();
  await fetchMeta();
  await fetchProducts(true);
  // Resume live progress banner if a sync is already running on the server
  pollSyncStatus(false);
}

init();
