const PAGE_SIZE = 15;

const state = {
  view: 'catalog', // 'catalog' | 'channels'
  meta: null,
  channels: [],
  products: [],
  currentPage: 1,
  activePreset: 'all',
  filters: {
    channel: 'all',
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
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function debounce(fn, ms = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function getChannelByUsername(username) {
  return state.channels.find((c) => c.username === username) || null;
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

function buildCatalogUrl(overrides = {}) {
  const f = { ...state.filters, ...overrides };
  const page = overrides.page !== undefined ? overrides.page : state.currentPage;
  const params = new URLSearchParams();
  if (f.channel && f.channel !== 'all') params.set('channel', f.channel);
  if (f.category && f.category !== 'الكل') params.set('category', f.category);
  if (f.q) params.set('q', f.q);
  if (f.fromDate) params.set('from', f.fromDate);
  if (f.toDate) params.set('to', f.toDate);
  if (f.minPrice) params.set('min', f.minPrice);
  if (f.maxPrice) params.set('max', f.maxPrice);
  if (f.offers) params.set('offers', '1');
  if (f.imported) params.set('imported', '1');
  if (f.sort && f.sort !== 'newest') params.set('sort', f.sort);
  if (page > 1) params.set('page', String(page));
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}

function syncUrl(replace = false) {
  const url = state.view === 'channels' ? '/channels' : buildCatalogUrl();
  if (window.location.pathname + window.location.search === url) return;
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
}

function hydrateStateFromUrl() {
  const path = window.location.pathname;
  state.view = path === '/channels' || path === '/channels/' ? 'channels' : 'catalog';
  const sp = new URLSearchParams(window.location.search);
  state.filters.channel = sp.get('channel') || 'all';
  state.filters.category = sp.get('category') || 'الكل';
  state.filters.q = sp.get('q') || '';
  state.filters.fromDate = sp.get('from') || '';
  state.filters.toDate = sp.get('to') || '';
  state.filters.minPrice = sp.get('min') || '';
  state.filters.maxPrice = sp.get('max') || '';
  state.filters.offers = sp.get('offers') === '1';
  state.filters.imported = sp.get('imported') === '1';
  state.filters.sort = sp.get('sort') || 'newest';
  state.currentPage = Math.max(1, Number(sp.get('page')) || 1);

  $('#globalSearch').value = state.filters.q;
  $('#clearSearchBtn').classList.toggle('hidden', !state.filters.q);
  $('#fromDateInput').value = state.filters.fromDate;
  $('#toDateInput').value = state.filters.toDate;
  $('#minPriceInput').value = state.filters.minPrice;
  $('#maxPriceInput').value = state.filters.maxPrice;
  $('#offersOnlyCheck').checked = state.filters.offers;
  $('#importedOnlyCheck').checked = state.filters.imported;
  $('#sortSelect').value = state.filters.sort;
}

function isPlainLeftClick(e) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

// ==================== API ====================
async function fetchMeta() {
  const params = new URLSearchParams();
  if (state.filters.channel && state.filters.channel !== 'all') {
    params.set('channel', state.filters.channel);
  }
  const qs = params.toString();
  const res = await fetch(`/api/meta${qs ? `?${qs}` : ''}`);
  state.meta = await res.json();
  state.channels = state.meta.channels || [];
  renderMeta();
  if (state.view === 'channels') renderChannelsPage();
}

async function fetchProducts(resetPage = true) {
  const params = new URLSearchParams();
  const f = state.filters;
  if (f.channel && f.channel !== 'all') params.set('channel', f.channel);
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

// ==================== RENDER META & CHANNEL FILTER ====================
function renderMeta() {
  if (!state.meta) return;
  const { settings, categories, stats, channels = [] } = state.meta;

  $('#channelsCountBadge').textContent = channels.length;

  $('#lastSyncText').innerHTML = settings.lastSyncAt
    ? `<span class="meta-pill-group">
         <span class="meta-pill subtle">🕒 آخر تحديث: ${escapeHtml(formatFullDate(settings.lastSyncAt))}</span>
         <span class="meta-pill gold">🗂️ إجمالي القنوات: ${Number(stats.totalAll || stats.totalVisible || 0).toLocaleString('en-US')} منتج</span>
       </span>`
    : '';

  // Channel filter pills (real <a> links for Open in New Tab!)
  const chRow = $('#channelFilterPills');
  const allChBtn = `
    <a href="${escapeHtml(buildCatalogUrl({ channel: 'all', category: 'الكل', page: 1 }))}" class="ch-filter-pill ${state.filters.channel === 'all' ? 'active' : ''}" data-ch="all">
      📢 كل القنوات
      <span class="count">${Number(stats.totalAll || stats.totalVisible || 0).toLocaleString('en-US')}</span>
    </a>
  `;
  const chBtns = channels
    .map(
      (c) => `
      <a href="${escapeHtml(buildCatalogUrl({ channel: c.username, category: 'الكل', page: 1 }))}" class="ch-filter-pill ${state.filters.channel === c.username ? 'active' : ''}" data-ch="${escapeHtml(c.username)}">
        ${c.avatarUrl ? `<img src="${escapeHtml(c.avatarUrl)}" alt="" />` : '📡'}
        <span>${escapeHtml(c.title)}</span>
        <span class="count">${Number(c.productCount || 0).toLocaleString('en-US')}</span>
      </a>
    `
    )
    .join('');
  chRow.innerHTML = allChBtn + chBtns;

  // Category pills (real <a> links!)
  const pillsWrap = $('#categoryPills');
  const allBtn = `
    <a href="${escapeHtml(buildCatalogUrl({ category: 'الكل', page: 1 }))}" class="cat-pill ${state.filters.category === 'الكل' ? 'active' : ''}" data-cat="الكل">
      الكل <span class="count">${Number(stats.totalVisible || 0).toLocaleString('en-US')}</span>
    </a>
  `;
  const catBtns = categories
    .map(
      (c) => `
      <a href="${escapeHtml(buildCatalogUrl({ category: c.name, page: 1 }))}" class="cat-pill ${state.filters.category === c.name ? 'active' : ''}" data-cat="${escapeHtml(c.name)}">
        ${escapeHtml(c.name)} <span class="count">${Number(c.count || 0).toLocaleString('en-US')}</span>
      </a>
    `
    )
    .join('');
  pillsWrap.innerHTML = allBtn + catBtns;
}

// ==================== CHANNELS MANAGEMENT PAGE ====================
function renderChannelsPage() {
  const grid = $('#channelsGrid');
  if (state.channels.length === 0) {
    grid.innerHTML = `<div class="empty-state">لا توجد قنوات مضافة بعد — أضف رابط أول قناة تليجرام فوق</div>`;
    return;
  }

  grid.innerHTML = state.channels
    .map((c) => {
      const avatarHtml = c.avatarUrl
        ? `<img src="${escapeHtml(c.avatarUrl)}" class="channel-avatar" alt="${escapeHtml(c.title)}" />`
        : `<div class="channel-avatar-fallback">${escapeHtml((c.title || 'T')[0])}</div>`;
      return `
        <div class="channel-card ${c.enabled ? '' : 'disabled'}">
          <div class="channel-card-top">
            ${avatarHtml}
            <div class="channel-info">
              <h3>${escapeHtml(c.title)}</h3>
              <a href="${escapeHtml(c.telegramUrl)}" target="_blank" rel="noopener" class="channel-handle" dir="ltr">@${escapeHtml(c.username)} ↗</a>
            </div>
          </div>

          <div class="channel-stats-row">
            <span class="meta-pill gold">📦 ${Number(c.productCount || 0).toLocaleString('en-US')} منتج</span>
            ${c.subscribers ? `<span class="meta-pill subtle">👥 ${escapeHtml(c.subscribers)}</span>` : ''}
            <span class="meta-pill subtle">🕒 ${c.lastSyncAt ? escapeHtml(formatFullDate(c.lastSyncAt)) : 'لم يتم السحب بعد'}</span>
          </div>

          <div class="channel-card-actions">
            <button class="btn btn-gold btn-sm" data-ch-sync="${escapeHtml(c.username)}">🔄 سحب منتجاتها</button>
            <a href="/?channel=${encodeURIComponent(c.username)}" class="btn btn-primary btn-sm" data-ch-view="${escapeHtml(c.username)}">👁️ عرض منتجاتها</a>
            <button class="btn btn-outline btn-sm" data-ch-toggle="${escapeHtml(c.username)}">
              ${c.enabled ? '✓ مفعّلة' : '⏸️ متوقفة'}
            </button>
            <button class="btn btn-outline btn-sm" data-ch-refresh="${escapeHtml(c.username)}" title="تحديث الاسم والصورة من التليجرام">🖼️ تحديث</button>
            <button class="btn btn-outline btn-sm" style="color:#DC2626;" data-ch-delete="${escapeHtml(c.username)}">🗑️</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function setView(view, pushUrl = true) {
  state.view = view;
  const isChannels = view === 'channels';
  $('#channelsView').classList.toggle('hidden', !isChannels);
  $('#catalogView').classList.toggle('hidden', isChannels);
  $('#navHomeLink').classList.toggle('nav-active', !isChannels);
  $('#navChannelsLink').classList.toggle('nav-active', isChannels);
  if (pushUrl) syncUrl(false);
  if (isChannels) {
    renderChannelsPage();
  }
}

// ==================== RENDER PRODUCTS ====================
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
        <p style="margin-top:6px;">لو اخترت قناة جديدة أو تاريخ أقدم، اضغط على زرار <strong>"📡 سحب هذه الفترة"</strong> أو <strong>"🔄 تحديث الجديد"</strong> فوق عشان نسحب منتجاتها من التليجرام.</p>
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

  const showChannelTag = state.channels.length > 1;

  grid.innerHTML = pageItems
    .map((p) => {
      const img = p.displayImages[0] || '';
      const hasDiscount = p.effectiveDiscountPercent > 0;
      const dateStr = formatShortDate(p.date);
      const ch = getChannelByUsername(p.channel);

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
            ${
              showChannelTag && ch
                ? `<div class="card-channel-tag">
                     ${ch.avatarUrl ? `<img src="${escapeHtml(ch.avatarUrl)}" alt="" />` : '📢'}
                     <span>${escapeHtml(ch.title)}</span>
                   </div>`
                : ''
            }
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

  const prevHref = cur > 1 ? buildCatalogUrl({ page: cur - 1 }) : '#';
  const nextHref = cur < totalPages ? buildCatalogUrl({ page: cur + 1 }) : '#';
  let html = `<a href="${escapeHtml(prevHref)}" class="page-btn ${cur === 1 ? 'disabled' : ''}" data-page="${cur - 1}">السابق</a>`;
  for (const p of pages) {
    if (p === '...') html += `<span class="page-ellipsis">...</span>`;
    else html += `<a href="${escapeHtml(buildCatalogUrl({ page: p }))}" class="page-btn ${p === cur ? 'active' : ''}" data-page="${p}">${p}</a>`;
  }
  html += `<a href="${escapeHtml(nextHref)}" class="page-btn ${cur === totalPages ? 'disabled' : ''}" data-page="${cur + 1}">التالي</a>`;
  wrap.innerHTML = html;
}

function updateResetButton() {
  const f = state.filters;
  const dirty =
    f.channel !== 'all' ||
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

// ==================== IMAGE LIGHTBOX & DETAIL MODAL ====================
function openLightbox(src, title = '') {
  if (!src) return;
  $('#lightboxImg').src = src;
  $('#lightboxCaption').textContent = title;
  $('#imageLightbox').classList.remove('hidden');
}

function closeLightbox() {
  $('#imageLightbox').classList.add('hidden');
}

function openProductModal(id) {
  const p = state.products.find((x) => x.id === id);
  if (!p) return;

  const ch = getChannelByUsername(p.channel);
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
      <div class="small muted">
        ${ch ? `📢 القناة: <strong>${escapeHtml(ch.title)}</strong> • ` : ''}
        📅 تاريخ الرسالة: <strong>${formatFullDate(p.date)}</strong>
      </div>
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

// ==================== MULTI-CHANNEL LIVE SYNC ====================
let batchCancelRequested = false;

function formatElapsed(ms = 0) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function computeProgressPercent(s) {
  if (!s.running) return 100;
  if (s.mode === 'dateRange' && s.fromDate && s.currentDate) {
    const startMs = new Date(`${s.toDate || toInputDate(new Date())}T23:59:59+02:00`).getTime();
    const endMs = new Date(`${s.fromDate}T00:00:00+02:00`).getTime();
    const curMs = new Date(s.currentDate).getTime();
    if (startMs > endMs && !isNaN(curMs)) {
      const pct = Math.round(((startMs - curMs) / (startMs - endMs)) * 100);
      return Math.min(95, Math.max(5, pct));
    }
  }
  if (s.totalChannels > 1) {
    return Math.min(95, Math.max(8, Math.round(((s.channelIndex + 0.35) / s.totalChannels) * 100)));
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

  const curCh = s.currentChannel;
  const pct = computeProgressPercent(s);
  const reachedDateStr = s.currentDate ? formatShortDate(s.currentDate) : '—';
  const rangeLabel =
    s.mode === 'dateRange' && (s.fromDate || s.toDate)
      ? `(${s.fromDate || 'البداية'} ← ${s.toDate || 'اليوم'})`
      : '';

  let titleHtml = '';
  if (s.running && curCh) {
    titleHtml = `
      <span class="sync-spinner"></span>
      ${curCh.avatarUrl ? `<img src="${escapeHtml(curCh.avatarUrl)}" class="sync-channel-avatar" alt="" />` : ''}
      <span>جاري السحب من: <strong>${escapeHtml(curCh.title)}</strong> ${
      s.totalChannels > 1 ? `(قناة ${s.channelIndex + 1} من ${s.totalChannels})` : ''
    } ${escapeHtml(rangeLabel)}</span>
    `;
  } else if (s.phase === 'done') {
    titleHtml = `✅ اكتمل السحب بنجاح ${escapeHtml(rangeLabel)}`;
  } else if (s.phase === 'cancelled') {
    titleHtml = `⏹️ تم إيقاف السحب وحفظ البيانات ${escapeHtml(rangeLabel)}`;
  } else {
    titleHtml = `❌ حدث خطأ أثناء السحب`;
  }

  const perChannelHtml =
    s.channelLogs && s.channelLogs.length > 0
      ? `<div class="sync-channels-summary">${s.channelLogs
          .map((cl) => {
            const icon = cl.status === 'done' ? '✅' : cl.status === 'running' ? '⏳' : cl.status === 'error' ? '❌' : '🕒';
            const cls = cl.status === 'done' ? 'done' : cl.status === 'running' ? 'active' : '';
            return `
              <span class="sync-ch-chip ${cls}">
                ${cl.avatarUrl ? `<img src="${escapeHtml(cl.avatarUrl)}" alt="" />` : ''}
                <span>${icon} ${escapeHtml(cl.title)}:</span>
                <strong>+${cl.added} جديد</strong>
                ${cl.matchedInRange > 0 ? `<span>(${cl.matchedInRange} بالفترة)</span>` : ''}
              </span>
            `;
          })
          .join('')}</div>`
      : '';

  box.innerHTML = `
    <div class="sync-head-row">
      <div class="sync-title">${titleHtml}</div>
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
      <span class="sync-stat-pill">✨ إجمالي الجديد: <strong>${s.added || 0}</strong> • محدّث: <strong>${s.updated || 0}</strong></span>
      <span class="sync-stat-pill">🗂️ الإجمالي بالموقع: <strong>${Number(s.totalProducts || 0).toLocaleString('en-US')}</strong></span>
    </div>

    ${perChannelHtml}
    ${s.error ? `<div class="small" style="color:#FCA5A5;">${escapeHtml(s.error)}</div>` : ''}
  `;

  const cancelBtn = $('#cancelSyncBtn');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      cancelBtn.disabled = true;
      cancelBtn.textContent = 'جاري الإيقاف...';
      batchCancelRequested = true;
    });
  }
}

async function runMultiChannelSync({ mode, fromDate = null, toDate = null, onlyChannel = null }) {
  // Determine which channels to sync
  let targetChannels = [];
  if (onlyChannel) {
    const ch = getChannelByUsername(onlyChannel);
    targetChannels = ch ? [ch] : [{ username: onlyChannel, title: onlyChannel, avatarUrl: '' }];
  } else if (state.filters.channel !== 'all') {
    const ch = getChannelByUsername(state.filters.channel);
    targetChannels = ch ? [ch] : [];
  } else {
    targetChannels = state.channels.filter((c) => c.enabled);
  }

  if (targetChannels.length === 0) {
    showToast('لا توجد قنوات مفعّلة للسحب — فعّل قناة من صفحة القنوات أولاً');
    return;
  }

  batchCancelRequested = false;
  const startedAt = Date.now();
  const maxPagesPerChannel = mode === 'dateRange' ? 1000 : mode === 'latest' ? 6 : 20;

  const progress = {
    running: true,
    phase: 'fetching',
    mode,
    fromDate,
    toDate,
    totalChannels: targetChannels.length,
    channelIndex: 0,
    currentChannel: targetChannels[0],
    channelLogs: targetChannels.map((c) => ({
      username: c.username,
      title: c.title,
      avatarUrl: c.avatarUrl || '',
      status: 'waiting',
      added: 0,
      updated: 0,
      matchedInRange: 0,
    })),
    pagesFetched: 0,
    scannedPosts: 0,
    added: 0,
    updated: 0,
    currentDate: null,
    totalProducts: state.meta?.stats?.totalAll || 0,
    elapsedMs: 0,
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
    for (let idx = 0; idx < targetChannels.length; idx++) {
      if (batchCancelRequested) break;
      const ch = targetChannels[idx];
      const chLog = progress.channelLogs[idx];
      chLog.status = 'running';
      progress.channelIndex = idx;
      progress.currentChannel = ch;
      progress.currentDate = null;
      renderSyncStatus(progress);

      let beforeId = null;
      let chPages = 0;

      while (chPages < maxPagesPerChannel && !batchCancelRequested) {
        const res = await fetch('/api/sync/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode,
            channel: ch.username,
            fromDate,
            toDate,
            beforeId,
            pagesPerBatch: 6,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          chLog.status = 'error';
          progress.error = `خطأ في قناة ${ch.title}: ${data.error || 'فشل السحب'}`;
          renderSyncStatus(progress);
          break;
        }

        chPages += data.pagesFetched || 0;
        progress.pagesFetched += data.pagesFetched || 0;
        progress.scannedPosts += data.scannedPosts || 0;
        progress.added += data.added || 0;
        progress.updated += data.updated || 0;
        chLog.added += data.added || 0;
        chLog.updated += data.updated || 0;
        chLog.matchedInRange += data.matchedInRange || 0;
        if (data.currentDate) progress.currentDate = data.currentDate;
        progress.totalProducts = data.totalProducts ?? progress.totalProducts;
        progress.elapsedMs = Date.now() - startedAt;
        beforeId = data.nextBeforeId;

        renderSyncStatus(progress);
        if (data.done || !beforeId) break;
      }

      if (chLog.status !== 'error') {
        chLog.status = batchCancelRequested ? 'waiting' : 'done';
      }
      renderSyncStatus(progress);
    }

    progress.running = false;
    progress.elapsedMs = Date.now() - startedAt;
    progress.phase = batchCancelRequested ? 'cancelled' : 'done';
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

// ==================== EVENTS ====================
function applyPreset(preset) {
  state.activePreset = preset;
  $$('.preset-btn').forEach((b) => b.classList.toggle('active', b.dataset.preset === preset));
  const { fromDate, toDate } = getPresetRange(preset);
  state.filters.fromDate = fromDate;
  state.filters.toDate = toDate;
  $('#fromDateInput').value = fromDate;
  $('#toDateInput').value = toDate;
  if (state.view === 'catalog') fetchProducts(true);
}

function bindEvents() {
  // Real nav links (left-click SPA, right-click / ctrl-click native new tab!)
  $('#navHomeLink').addEventListener('click', (e) => {
    if (!isPlainLeftClick(e)) return;
    e.preventDefault();
    setView('catalog', true);
  });
  $('#navChannelsLink').addEventListener('click', (e) => {
    if (!isPlainLeftClick(e)) return;
    e.preventDefault();
    setView('channels', true);
  });
  $('#backToCatalogBtn').addEventListener('click', (e) => {
    if (!isPlainLeftClick(e)) return;
    e.preventDefault();
    setView('catalog', true);
  });

  window.addEventListener('popstate', async () => {
    hydrateStateFromUrl();
    setView(state.view, false);
    await fetchMeta();
    if (state.view === 'catalog') await fetchProducts(false);
  });

  // Add Channel Form
  $('#addChannelForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#channelUrlInput').value.trim();
    const errBox = $('#addChannelError');
    const submitBtn = $('#addChannelSubmitBtn');
    errBox.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = '⏳ جاري جلب بيانات القناة...';

    try {
      const res = await fetch('/api/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل إضافة القناة');
      $('#channelUrlInput').value = '';
      showToast(`تمت إضافة قناة "${data.channel.title}" بنجاح ✅`);
      await fetchMeta();
      renderChannelsPage();
    } catch (err) {
      errBox.textContent = `❌ ${err.message}`;
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '➕ إضافة القناة';
    }
  });

  // Channels Grid Actions
  $('#channelsGrid').addEventListener('click', async (e) => {
    const syncBtn = e.target.closest('[data-ch-sync]');
    if (syncBtn) {
      const username = syncBtn.dataset.chSync;
      const fromDate = $('#fromDateInput').value || null;
      const toDate = $('#toDateInput').value || null;
      const mode = fromDate || toDate ? 'dateRange' : 'latest';
      runMultiChannelSync({ mode, fromDate, toDate, onlyChannel: username });
      return;
    }

    const viewBtn = e.target.closest('[data-ch-view]');
    if (viewBtn) {
      if (!isPlainLeftClick(e)) return;
      e.preventDefault();
      state.filters.channel = viewBtn.dataset.chView;
      state.filters.category = 'الكل';
      state.currentPage = 1;
      setView('catalog', true);
      await fetchMeta();
      await fetchProducts(true);
      return;
    }

    const toggleBtn = e.target.closest('[data-ch-toggle]');
    if (toggleBtn) {
      const username = toggleBtn.dataset.chToggle;
      const ch = getChannelByUsername(username);
      if (!ch) return;
      await fetch(`/api/channels/${encodeURIComponent(username)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !ch.enabled }),
      });
      await fetchMeta();
      renderChannelsPage();
      return;
    }

    const refreshBtn = e.target.closest('[data-ch-refresh]');
    if (refreshBtn) {
      const username = refreshBtn.dataset.chRefresh;
      refreshBtn.disabled = true;
      await fetch(`/api/channels/${encodeURIComponent(username)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: true }),
      });
      showToast('تم تحديث اسم وصورة القناة ✓');
      await fetchMeta();
      renderChannelsPage();
      return;
    }

    const delBtn = e.target.closest('[data-ch-delete]');
    if (delBtn) {
      const username = delBtn.dataset.chDelete;
      const ch = getChannelByUsername(username);
      const delProds = confirm(
        `هل تريد حذف قناة "${ch?.title || username}"؟\nاضغط OK لحذف القناة مع منتجاتها، أو Cancel للإلغاء.`
      );
      if (!delProds) return;
      await fetch(`/api/channels/${encodeURIComponent(username)}?deleteProducts=1`, {
        method: 'DELETE',
      });
      if (state.filters.channel === username) state.filters.channel = 'all';
      showToast('تم حذف القناة ومنتجاتها');
      await fetchMeta();
      renderChannelsPage();
      await fetchProducts(true);
    }
  });

  // Channel Filter Pills in Catalog
  $('#channelFilterPills').addEventListener('click', async (e) => {
    const btn = e.target.closest('.ch-filter-pill');
    if (!btn || !isPlainLeftClick(e)) return;
    e.preventDefault();
    state.filters.channel = btn.dataset.ch;
    state.filters.category = 'الكل';
    state.currentPage = 1;
    syncUrl(false);
    await fetchMeta();
    await fetchProducts(true);
  });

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
    if (state.view === 'catalog') fetchProducts(true);
  };
  $('#fromDateInput').addEventListener('change', onDateInput);
  $('#toDateInput').addEventListener('change', onDateInput);

  // Sync latest
  $('#syncLatestBtn').addEventListener('click', () => {
    runMultiChannelSync({ mode: 'latest' });
  });

  // Sync by selected date range
  $('#syncRangeBtn').addEventListener('click', () => {
    const fromDate = $('#fromDateInput').value || null;
    const toDate = $('#toDateInput').value || null;
    if (!fromDate && !toDate) {
      runMultiChannelSync({ mode: 'older' });
      return;
    }
    runMultiChannelSync({ mode: 'dateRange', fromDate, toDate });
  });

  // Category pills
  $('#categoryPills').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-pill');
    if (!btn || !isPlainLeftClick(e)) return;
    e.preventDefault();
    state.filters.category = btn.dataset.cat;
    state.currentPage = 1;
    syncUrl(false);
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

  $('#resetFiltersBtn').addEventListener('click', async () => {
    state.filters = {
      channel: 'all',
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
    await fetchMeta();
    await fetchProducts(true);
  });

  // Product grid click delegation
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

  // Lightbox & Modal close
  $('#closeLightbox').addEventListener('click', closeLightbox);
  $('#imageLightbox').addEventListener('click', (e) => {
    if (e.target.id === 'imageLightbox') closeLightbox();
  });
  $('#closeProductModal').addEventListener('click', () => $('#productModal').classList.add('hidden'));
  $('#productModal').addEventListener('click', (e) => {
    if (e.target.id === 'productModal') $('#productModal').classList.add('hidden');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeLightbox();
      $('#productModal').classList.add('hidden');
    }
  });

  // Pagination (real <a> links — left-click SPA, right-click opens exact page in new tab!)
  $('#paginationWrap').addEventListener('click', (e) => {
    const btn = e.target.closest('.page-btn');
    if (!btn || btn.classList.contains('disabled')) {
      if (btn) e.preventDefault();
      return;
    }
    if (!isPlainLeftClick(e)) return;
    e.preventDefault();
    const page = Number(btn.dataset.page);
    if (!page || page === state.currentPage) return;
    state.currentPage = page;
    syncUrl(false);
    renderProducts();
    renderPagination();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

// ==================== INIT ====================
async function init() {
  bindEvents();
  hydrateStateFromUrl();
  setView(state.view, false);
  await fetchMeta();
  await fetchProducts(false);
}

init();
