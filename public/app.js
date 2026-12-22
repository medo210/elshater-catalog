const PAGE_SIZE = 30;

const SUGGESTED_BLOCKED_KEYWORDS = [
  'اركوبال',
  'بورسلين',
  'طقم عشاء',
  'طقم سفرة',
  'طقم شاي',
  'طقم جاتوه',
  'طقم قهوة',
  'فنجان',
  'فناجين',
  'كاسات',
  'طقم مج',
  'بنبونيرة',
  'شيالة',
  'مقسمة',
  'كريستال',
  'ترمس',
  'براد',
  'طقم حلل',
  'شنطة معالق',
  'طقم معالق',
  'طقم صواني',
  'طقم طواجن',
  'طقم شوربة',
  'حافظ طعام',
];

const state = {
  view: 'catalog', // 'catalog' | 'channels' | 'blocked'
  tab: 'home', // 'home' | 'favorites' | 'archive'
  meta: null,
  channels: [],
  blockedKeywords: [],
  products: [],
  totalProducts: 0,
  currentPage: 1,
  activePreset: 'all',
  imageSearchActive: false,
  imageSearchMode: 'hybrid', // 'hybrid' | 'ai' | 'dinov2'
  imageSearchLastSrc: '',
  imageSearchScores: new Map(),
  imageSearchSources: new Map(),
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
    let h = d.getHours();
    const min = String(d.getMinutes()).padStart(2, '0');
    const ampm = h >= 12 ? 'م' : 'ص';
    h = h % 12 || 12;
    return `${y}/${m}/${day} • ${h}:${min} ${ampm}`;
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
  const tab = overrides.tab !== undefined ? overrides.tab : state.tab;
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
  const basePath = tab === 'favorites' ? '/favorites' : tab === 'archive' ? '/archive' : '/';
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

function syncUrl(replace = false) {
  const url =
    state.view === 'channels'
      ? '/channels'
      : state.view === 'blocked'
        ? '/blocked'
        : buildCatalogUrl();
  if (window.location.pathname + window.location.search === url) return;
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
}

function getDefaultDateRange() {
  const now = new Date();
  const firstOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return {
    fromDate: toInputDate(firstOfPrevMonth),
    toDate: toInputDate(now),
  };
}

function hydrateStateFromUrl() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/channels') {
    state.view = 'channels';
  } else if (path === '/blocked') {
    state.view = 'blocked';
  } else {
    state.view = 'catalog';
    if (path === '/favorites') state.tab = 'favorites';
    else if (path === '/archive') state.tab = 'archive';
    else state.tab = 'home';
  }
  const sp = new URLSearchParams(window.location.search);
  const defDates = getDefaultDateRange();
  state.filters.channel = sp.get('channel') || 'all';
  state.filters.category = sp.get('category') || 'الكل';
  state.filters.q = sp.get('q') || '';
  state.filters.fromDate = sp.has('from') ? (sp.get('from') || '') : defDates.fromDate;
  state.filters.toDate = sp.has('to') ? (sp.get('to') || '') : defDates.toDate;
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
async function fetchMeta(fresh = false) {
  const params = new URLSearchParams();
  if (state.filters.channel && state.filters.channel !== 'all') {
    params.set('channel', state.filters.channel);
  }
  if (fresh) params.set('fresh', '1');
  const qs = params.toString();
  const res = await fetch(`/api/meta${qs ? `?${qs}` : ''}`);
  state.meta = await res.json();
  state.channels = state.meta.channels || [];
  state.blockedKeywords = state.meta.blockedKeywords || [];
  renderMeta();
  if (state.view === 'channels') renderChannelsPage();
  if (state.view === 'blocked') renderBlockedPage();
}

function getKnownTotalFromMeta() {
  if (!state.meta?.stats) return null;
  const f = state.filters;
  if (f.q || f.fromDate || f.toDate || f.minPrice || f.maxPrice || f.offers || f.imported || (f.category && f.category !== 'الكل')) {
    return null;
  }
  if (state.tab === 'favorites') {
    return f.channel === 'all' ? state.meta.stats.totalFavorites : null;
  }
  if (state.tab === 'archive') {
    return f.channel === 'all' ? state.meta.stats.totalArchived : null;
  }
  if (f.channel && f.channel !== 'all') {
    const ch = state.channels.find((c) => c.username === f.channel);
    return ch ? ch.productCount : null;
  }
  return state.meta.stats.totalAll;
}

async function fetchProducts(resetPage = true) {
  if (resetPage) state.currentPage = 1;
  const params = new URLSearchParams();
  const f = state.filters;
  params.set('tab', state.tab || 'home');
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
  params.set('page', String(state.currentPage));
  params.set('limit', String(PAGE_SIZE));

  const knownTotal = getKnownTotalFromMeta();
  if (knownTotal !== null) params.set('skipCount', '1');

  const res = await fetch(`/api/products?${params.toString()}`);
  const data = await res.json();
  state.products = data.products || [];
  state.totalProducts = data.total !== null && data.total !== undefined ? data.total : (knownTotal ?? state.products.length);
  renderProducts();
  renderPagination();
  updateResetButton();
}

// ==================== RENDER META & CHANNEL FILTER ====================
function renderMeta() {
  if (!state.meta) return;
  const { settings, categories, stats, channels = [] } = state.meta;

  $('#channelsCountBadge').textContent = channels.length;
  const favBadge = $('#favCountBadge');
  if (favBadge) favBadge.textContent = Number(stats.totalFavorites || 0).toLocaleString('en-US');
  const archBadge = $('#archCountBadge');
  if (archBadge) archBadge.textContent = Number(stats.totalArchived || 0).toLocaleString('en-US');
  const blockedBadge = $('#blockedCountBadge');
  if (blockedBadge) blockedBadge.textContent = Number(stats.totalBlockedKeywords || state.blockedKeywords.length || 0).toLocaleString('en-US');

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

  // Category pills (only if element exists)
  const pillsWrap = $('#categoryPills');
  if (pillsWrap) {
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

function renderBlockedPage() {
  const listEl = $('#blockedChipsList');
  const sugEl = $('#suggestedChipsList');
  const countEl = $('#activeBlockedCount');
  if (!listEl || !sugEl) return;

  const kws = state.blockedKeywords || [];
  countEl.textContent = kws.length;

  if (kws.length === 0) {
    listEl.innerHTML = `<span class="muted small">لا توجد كلمات مستبعدة حالياً — أضف كلمات فوق أو اضغط على أي اقتراح بالأسفل</span>`;
  } else {
    listEl.innerHTML = kws
      .map(
        (kw, idx) => `
        <span class="blocked-chip">
          <span>${escapeHtml(kw)}</span>
          <button type="button" data-del-blocked="${idx}" title="حذف الكلمة">✕</button>
        </span>
      `
      )
      .join('');
  }

  const normSet = new Set(kws.map((k) => k.trim()));
  sugEl.innerHTML = SUGGESTED_BLOCKED_KEYWORDS.map((kw) => {
    const isAdded = normSet.has(kw);
    return `<button type="button" class="suggested-chip ${isAdded ? 'added' : ''}" data-add-suggested="${escapeHtml(kw)}">${isAdded ? '✓' : '+'} ${escapeHtml(kw)}</button>`;
  }).join('');
}

async function saveBlockedKeywords(newList, applyNow = true) {
  const msgEl = $('#blockedResultMsg');
  try {
    const res = await fetch('/api/blocked', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keywords: newList, applyNow }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'فشل الحفظ');
    state.blockedKeywords = data.keywords || [];
    renderBlockedPage();
    await fetchMeta(true);
    if (applyNow) {
      msgEl.textContent =
        data.archivedNow > 0
          ? `✅ تم الحفظ ونقل ${data.archivedNow.toLocaleString('en-US')} منتج مطابق للأرشيف تلقائياً (وسيتم استبعادها في كل سحب جديد)!`
          : '✅ تم حفظ الكلمات المستبعدة بنجاح (لا توجد منتجات جديدة مطابقة في القائمة الحالية).';
      msgEl.classList.remove('hidden');
      showToast(data.archivedNow > 0 ? `تم استبعاد ${data.archivedNow} منتج للأرشيف ✅` : 'تم حفظ الكلمات المستبعدة ✅');
    } else {
      showToast('تم تحديث القائمة ✓');
    }
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
}

async function loadFreshBlockedKeywords() {
  try {
    const res = await fetch('/api/blocked', { cache: 'no-store' });
    const data = await res.json();
    if (Array.isArray(data.keywords)) {
      state.blockedKeywords = data.keywords;
      renderBlockedPage();
      const blockedBadge = $('#blockedCountBadge');
      if (blockedBadge) blockedBadge.textContent = state.blockedKeywords.length;
    }
  } catch {}
}

function setView(view, pushUrl = true, tab = null) {
  state.view = view;
  if (tab) state.tab = tab;
  const isChannels = view === 'channels';
  const isBlocked = view === 'blocked';
  const isCatalog = view === 'catalog';
  $('#channelsView').classList.toggle('hidden', !isChannels);
  $('#blockedView').classList.toggle('hidden', !isBlocked);
  $('#catalogView').classList.toggle('hidden', !isCatalog);
  $('#navHomeLink').classList.toggle('nav-active', isCatalog && state.tab === 'home');
  $('#navFavLink').classList.toggle('nav-active', isCatalog && state.tab === 'favorites');
  $('#navArchLink').classList.toggle('nav-active', isCatalog && state.tab === 'archive');
  $('#navChannelsLink').classList.toggle('nav-active', isChannels);
  $('#navBlockedLink').classList.toggle('nav-active', isBlocked);
  if (pushUrl) syncUrl(false);
  if (isChannels) renderChannelsPage();
  if (isBlocked) {
    renderBlockedPage();
    loadFreshBlockedKeywords();
  }
}

// ==================== RENDER PRODUCTS ====================
function renderProducts() {
  const grid = $('#productsGrid');
  const total = state.totalProducts;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (state.currentPage > totalPages) state.currentPage = totalPages;

  const start = (state.currentPage - 1) * PAGE_SIZE;
  const pageItems = state.products;
  const end = Math.min(start + pageItems.length, total);

  if (total === 0) {
    const emptyMsg =
      state.tab === 'favorites'
        ? 'المفضلة فارغة حالياً ❤️ — اضغط على أيقونة القلب على أي منتج لإضافته هنا'
        : state.tab === 'archive'
          ? 'الأرشيف فارغ حالياً 🗄️ — أي منتج تضغط عليه أرشيف هيظهر هنا وتقدر ترجّعه في أي وقت'
          : 'لا توجد منتجات في هذه الفترة أو الفلتر 🔎';
    $('#resultsCountText').innerHTML = `<span class="meta-pill subtle">لا توجد منتجات</span>`;
    grid.innerHTML = `<div class="empty-state"><h3>${emptyMsg}</h3></div>`;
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

      const favIconSvg = p.isFavorite
        ? '<svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';

      const archIconSvg = p.isArchived
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>';

      const simIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>';
      const simSrcTag = state.imageSearchSources.get(p.id);
      const simIcon = simSrcTag === 'triple' ? '🏆' : simSrcTag === 'both' ? '⚡' : simSrcTag === 'dinov3' ? '🔥' : simSrcTag === 'ai' ? '🤖' : '🧠';

      return `
        <article class="product-card" data-card-id="${escapeHtml(p.id)}">
          <div class="product-media" data-zoom-img="${escapeHtml(img)}" data-zoom-title="${escapeHtml(p.effectiveTitle)}">
            <img src="${escapeHtml(img)}" alt="${escapeHtml(p.effectiveTitle)}" loading="lazy" />
            <div class="card-icon-actions">
              <button type="button" class="card-icon-btn ${p.isFavorite ? 'fav-active' : ''}" data-toggle-fav="${escapeHtml(p.id)}" title="${p.isFavorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}">
                ${favIconSvg}
              </button>
              <button type="button" class="card-icon-btn ${p.isArchived ? 'restore-btn' : 'arch-btn'}" data-toggle-arch="${escapeHtml(p.id)}" title="${p.isArchived ? 'استرجاع من الأرشيف' : 'نقل للأرشيف'}">
                ${archIconSvg}
              </button>
              ${img ? `<button type="button" class="card-icon-btn sim-btn" data-find-similar="${escapeHtml(img)}" title="ابحث عن منتجات مشابهة">${simIconSvg}</button>` : ''}
            </div>
            <div class="card-badges">
              ${
                state.imageSearchActive && state.imageSearchScores.has(p.id)
                  ? `<span class="badge badge-sim">${simIcon} تطابق ${state.imageSearchScores.get(p.id)}%</span>`
                  : ''
              }
              ${p.cartonQty ? `<span class="badge badge-carton">📦 الكرتونة: ${escapeHtml(p.cartonQty)}</span>` : ''}
            </div>
            ${dateStr ? `<span class="card-date-badge" title="تاريخ رسالة المنتج">📅 ${dateStr}</span>` : ''}
          </div>
          <div class="product-body">
            <div class="card-channel-frame">
              <div class="card-channel-tag">
                ${ch?.avatarUrl ? `<img src="${escapeHtml(ch.avatarUrl)}" alt="" />` : '📢'}
                <span title="${escapeHtml(ch?.title || p.channel)}">${escapeHtml(ch?.title || p.channel)}</span>
              </div>
            </div>
            <h3 class="product-title" data-open-detail="${escapeHtml(p.id)}" title="${escapeHtml(p.effectiveTitle)}">${escapeHtml(p.effectiveTitle)}</h3>
            <div class="product-footer-row">
              <div class="price-wrap">
                <span class="price-current">${formatPrice(p.effectivePrice)}</span>
              </div>
              <div class="card-action-btns">
                <button type="button" class="btn-card-details" data-open-detail="${escapeHtml(p.id)}">📄 تفاصيل</button>
                <a href="${escapeHtml(p.telegramUrl)}" target="_blank" rel="noopener" class="btn-card-tg">
                  <svg viewBox="0 0 24 24" fill="currentColor" width="12" height="12"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>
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
  const total = state.totalProducts;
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
        ${p.cartonQty ? ` • 📦 الكرتونة: <strong>${escapeHtml(p.cartonQty)}</strong>` : ''}
      </div>
      <div class="detail-price-box">
        <span class="price-current">${formatPrice(p.effectivePrice)}</span>
        ${p.effectiveOldPrice ? `<span class="price-old">${formatPrice(p.effectiveOldPrice)}</span>` : ''}
        ${p.effectiveDiscountPercent > 0 ? `<span class="badge badge-danger">وفر ${p.effectiveDiscountPercent}%</span>` : ''}
      </div>
      <div class="detail-desc">${escapeHtml(p.description || p.rawText)}</div>
      <div class="detail-actions">
        <button type="button" class="btn ${p.isFavorite ? 'btn-gold' : 'btn-outline'} btn-sm" id="modalFavBtn">
          ${p.isFavorite ? '❤️ في المفضلة' : '🤍 إضافة للمفضلة'}
        </button>
        <button type="button" class="btn btn-outline btn-sm" id="modalArchBtn">
          ${p.isArchived ? '↩️ استرجاع من الأرشيف' : '🗄️ نقل للأرشيف'}
        </button>
        ${imgs[0] ? `<button type="button" class="btn btn-outline btn-sm" id="modalFindSimilarBtn">🔍 منتجات مشابهة</button>` : ''}
        ${
          p.code
            ? `<button class="btn btn-primary btn-sm" data-copy-code="${escapeHtml(p.code)}">📋 نسخ الكود (${escapeHtml(p.code)})</button>`
            : ''
        }
        <a href="${escapeHtml(p.telegramUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">فتح البوست على التليجرام ↗</a>
      </div>
    </div>
  `;

  $('#productModal').classList.remove('hidden');

  $('#modalFavBtn').addEventListener('click', async () => {
    await toggleProductStatus(p.id, { isFavorite: !p.isFavorite });
    openProductModal(p.id);
  });
  $('#modalArchBtn').addEventListener('click', async () => {
    await toggleProductStatus(p.id, { isArchived: !p.isArchived });
    $('#productModal').classList.add('hidden');
  });

  $('#modalFindSimilarBtn')?.addEventListener('click', () => {
    $('#productModal').classList.add('hidden');
    $('#imgSearchModal').classList.remove('hidden');
    refreshVectorStats();
    runImageSearchWithSrc(imgs[0]);
  });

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

// ==================== IN-BROWSER TELEGRAM CLIENT (LAZY LOADED) ====================
const TG_STORAGE_KEY = 'elshater_tg_auth';
let tgBridgePromise = null;
let tgAuthState = { connected: false, me: null };
let pendingCodeResolve = null;
let pendingPassResolve = null;

function loadSavedTgAuth() {
  try {
    return JSON.parse(localStorage.getItem(TG_STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}

function saveTgAuth(obj) {
  localStorage.setItem(TG_STORAGE_KEY, JSON.stringify(obj));
}

function clearTgAuth() {
  localStorage.removeItem(TG_STORAGE_KEY);
}

function ensureTgBridge() {
  if (window.TgBridge) return Promise.resolve(window.TgBridge);
  if (tgBridgePromise) return tgBridgePromise;
  tgBridgePromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/tg-browser.js';
    s.onload = () => (window.TgBridge ? resolve(window.TgBridge) : reject(new Error('تعذر تحميل مكتبة تليجرام')));
    s.onerror = () => reject(new Error('تعذر تحميل مكتبة تليجرام للمتصفح'));
    document.head.appendChild(s);
  });
  return tgBridgePromise;
}

async function uploadPrivateMedia(key, bytes) {
  const res = await fetch(`/api/private/media?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: bytes,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'فشل رفع الصورة');
  return data.url;
}

async function importPrivateBatch(channelMeta, products) {
  const res = await fetch('/api/private/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel: channelMeta, products }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'فشل حفظ المنتجات');
  return data;
}

function updateTgAuthUI() {
  const badge = $('#tgAuthBadge');
  const formWrap = $('#tgLoginFormWrap');
  const connWrap = $('#tgConnectedWrap');
  if (!badge) return;

  if (tgAuthState.connected && tgAuthState.me) {
    badge.textContent = '✅ متصل';
    badge.className = 'meta-pill gold';
    formWrap.classList.add('hidden');
    connWrap.classList.remove('hidden');
    const name = `${tgAuthState.me.firstName || ''} ${tgAuthState.me.lastName || ''}`.trim() || tgAuthState.me.username || 'حسابك';
    $('#tgConnectedUser').textContent = `👤 متصل بحساب: ${name}`;
  } else {
    badge.textContent = 'غير متصل';
    badge.className = 'meta-pill subtle';
    formWrap.classList.remove('hidden');
    connWrap.classList.add('hidden');
    const saved = loadSavedTgAuth();
    if (saved) {
      if (saved.apiId && !$('#tgApiIdInput').value) $('#tgApiIdInput').value = saved.apiId;
      if (saved.apiHash && !$('#tgApiHashInput').value) $('#tgApiHashInput').value = saved.apiHash;
    }
  }
}

async function ensureTgConnected() {
  if (tgAuthState.connected && window.TgBridge) return true;
  const saved = loadSavedTgAuth();
  if (!saved || !saved.apiId || !saved.apiHash || !saved.sessionString) return false;
  try {
    const bridge = await ensureTgBridge();
    const res = await bridge.restore(saved);
    if (res && res.me) {
      tgAuthState = { connected: true, me: res.me };
      saveTgAuth({ ...saved, sessionString: res.sessionString, me: res.me });
      updateTgAuthUI();
      return true;
    }
  } catch {}
  return false;
}

async function addPrivateChannelViaBrowser(inputOrKey) {
  const ok = await ensureTgConnected();
  if (!ok) {
    throw new Error('سجّل دخولك في كارت "ربط حساب تليجرام" فوق الأول عشان نقدر نفتح القناة الخاصة');
  }
  const bridge = await ensureTgBridge();
  const info = await bridge.resolveChannelWithAvatar(inputOrKey);
  let avatarUrl = '';
  if (info.avatarBytes) {
    avatarUrl = await uploadPrivateMedia(`avatar_${info.username}.jpg`, info.avatarBytes);
  }
  await importPrivateBatch(
    {
      username: info.username,
      title: info.title,
      avatar: avatarUrl,
      subscribers: info.subscribers,
    },
    []
  );
  return info;
}

// ==================== MULTI-CHANNEL LIVE SYNC ====================
let batchCancelRequested = false;
let isSyncActive = false;
let lastLiveRefreshAt = 0;

function bumpLocalChannelCount(username, added) {
  if (!added || added <= 0) return;
  const ch = state.channels.find((c) => c.username === username);
  if (ch) ch.productCount = (Number(ch.productCount) || 0) + added;
  if (state.meta && state.meta.stats) {
    state.meta.stats.totalAll = (Number(state.meta.stats.totalAll) || 0) + added;
    if (state.filters.channel === 'all' || state.filters.channel === username) {
      state.meta.stats.totalVisible = (Number(state.meta.stats.totalVisible) || 0) + added;
    }
  }
  renderMeta();
  if (state.view === 'channels') renderChannelsPage();
}

function refreshCatalogLiveThrottled() {
  const now = Date.now();
  if (now - lastLiveRefreshAt < 4000) return;
  lastLiveRefreshAt = now;
  if (state.view === 'catalog') {
    fetchProducts(false).catch(() => {});
  }
}

window.addEventListener('beforeunload', (e) => {
  if (isSyncActive) {
    e.preventDefault();
    e.returnValue = '';
  }
});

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
  isSyncActive = true;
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

      // Private channels sync directly via in-browser GramJS WebSocket!
      if (ch.username.startsWith('priv_')) {
        const ok = await ensureTgConnected();
        if (!ok) {
          chLog.status = 'error';
          progress.error = `قناة "${ch.title}" خاصة — اربط حساب تليجرام من صفحة القنوات أولاً لسحبها.`;
          renderSyncStatus(progress);
          continue;
        }
        try {
          const bridge = await ensureTgBridge();
          // Fetch already-saved IDs & range once so we skip existing items & jump over already-saved months!
          const existingInfo = await fetch(`/api/channel-ids?channel=${encodeURIComponent(ch.username)}`)
            .then((r) => r.json())
            .catch(() => null);

          const res = await bridge.syncPrivateChannel({
            channelKey: ch.username,
            mode,
            fromDate,
            toDate,
            existingInfo,
            shouldCancel: () => batchCancelRequested,
            uploadMedia: uploadPrivateMedia,
            importBatch: importPrivateBatch,
            onBatchUploaded: (batchAdded) => {
              bumpLocalChannelCount(ch.username, batchAdded || 0);
              refreshCatalogLiveThrottled();
            },
            onProgress: (p) => {
              progress.scannedPosts = p.scanned || progress.scannedPosts;
              progress.added = p.added || progress.added;
              progress.updated = p.updated || progress.updated;
              chLog.added = p.added || 0;
              chLog.updated = p.updated || 0;
              chLog.matchedInRange = p.matched || 0;
              if (p.currentDate) progress.currentDate = p.currentDate;
              if (p.totalProducts) progress.totalProducts = p.totalProducts;
              progress.elapsedMs = Date.now() - startedAt;
              renderSyncStatus(progress);
            },
          });
          chLog.added = res.added || 0;
          chLog.updated = res.updated || 0;
          chLog.matchedInRange = res.matched || 0;
          if (res.totalProducts) progress.totalProducts = res.totalProducts;
          chLog.status = batchCancelRequested ? 'waiting' : 'done';
        } catch (err) {
          chLog.status = 'error';
          progress.error = `خطأ في القناة الخاصة ${ch.title}: ${err.message}`;
        }
        renderSyncStatus(progress);
        continue;
      }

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
        progress.totalProducts = (progress.totalProducts || 0) + (data.added || 0);
        progress.elapsedMs = Date.now() - startedAt;
        beforeId = data.nextBeforeId;

        renderSyncStatus(progress);
        if ((data.added || 0) > 0) {
          bumpLocalChannelCount(ch.username, data.added);
          refreshCatalogLiveThrottled();
        }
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
    await fetchMeta(true);
    await fetchProducts(true);
    if (progress.added > 0 && !indexingActive) {
      autoIndexNewProductsInBackground(progress.added);
    }
  } catch (err) {
    progress.running = false;
    progress.elapsedMs = Date.now() - startedAt;
    progress.phase = 'error';
    progress.error = err.message;
    renderSyncStatus(progress);
  } finally {
    isSyncActive = false;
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

async function toggleProductStatus(id, patch) {
  const p = state.products.find((x) => x.id === id);
  if (!p) return;
  const prevFav = p.isFavorite;
  const prevArch = p.isArchived;

  // Optimistic update
  if (patch.isFavorite !== undefined) p.isFavorite = patch.isFavorite;
  if (patch.isArchived !== undefined) p.isArchived = patch.isArchived;

  // Update live nav badges in memory (0 extra D1 reads!)
  if (state.meta?.stats) {
    if (patch.isFavorite !== undefined && patch.isFavorite !== prevFav && !p.isArchived) {
      state.meta.stats.totalFavorites = Math.max(0, (state.meta.stats.totalFavorites || 0) + (patch.isFavorite ? 1 : -1));
    }
    if (patch.isArchived !== undefined && patch.isArchived !== prevArch) {
      state.meta.stats.totalArchived = Math.max(0, (state.meta.stats.totalArchived || 0) + (patch.isArchived ? 1 : -1));
      if (p.isFavorite) {
        state.meta.stats.totalFavorites = Math.max(0, (state.meta.stats.totalFavorites || 0) + (patch.isArchived ? -1 : 1));
      }
    }
    renderMeta();
  }

  // If item no longer belongs to current tab, remove from list immediately
  const shouldRemove =
    (state.tab === 'home' && p.isArchived) ||
    (state.tab === 'favorites' && (!p.isFavorite || p.isArchived)) ||
    (state.tab === 'archive' && !p.isArchived);

  if (shouldRemove) {
    state.products = state.products.filter((x) => x.id !== id);
    state.totalProducts = Math.max(0, state.totalProducts - 1);
  }
  renderProducts();
  renderPagination();

  if (patch.isFavorite !== undefined) {
    showToast(patch.isFavorite ? 'تمت الإضافة إلى المفضلة ❤️' : 'تمت الإزالة من المفضلة');
  } else if (patch.isArchived !== undefined) {
    showToast(patch.isArchived ? 'تم نقل المنتج للأرشيف 🗄️' : 'تم استرجاع المنتج للرئيسية ↩️');
  }

  try {
    const res = await fetch(`/api/products/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...patch, title: p.effectiveTitle || p.title || '' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error('فشل الحفظ');

    if (patch.isArchived === true && data.autoBlockedKeyword) {
      if (!state.blockedKeywords.includes(data.autoBlockedKeyword)) {
        state.blockedKeywords.push(data.autoBlockedKeyword);
        const blockedBadge = $('#blockedCountBadge');
        if (blockedBadge) blockedBadge.textContent = state.blockedKeywords.length;
      }
      if (data.similarArchived > 0) {
        if (state.meta?.stats) {
          state.meta.stats.totalArchived = (state.meta.stats.totalArchived || 0) + data.similarArchived;
          renderMeta();
        }
        showToast(
          `تم الأرشفة وإضافة "${data.autoBlockedKeyword}" للاستبعاد (+${data.similarArchived} منتج مشابه) 🚫`
        );
        fetchProducts(false);
      } else {
        showToast(`تم الأرشفة وإضافة "${data.autoBlockedKeyword}" لكلمات الاستبعاد 🚫`);
      }
    }
  } catch {
    showToast('❌ تعذر حفظ الحالة — حاول مرة أخرى');
    fetchMeta(true);
    fetchProducts(false);
  }
}

function bindEvents() {
  // Real nav links: do a clean full refresh when NOT syncing (so everything resets fresh!),
  // and keep SPA navigation ONLY while a sync is actively running so sync never stops!
  $('#navHomeLink').addEventListener('click', (e) => {
    if (!isSyncActive || !isPlainLeftClick(e)) return;
    e.preventDefault();
    state.currentPage = 1;
    setView('catalog', true, 'home');
    fetchProducts(true);
  });
  $('#navFavLink').addEventListener('click', (e) => {
    if (!isSyncActive || !isPlainLeftClick(e)) return;
    e.preventDefault();
    state.currentPage = 1;
    setView('catalog', true, 'favorites');
    fetchProducts(true);
  });
  $('#navArchLink').addEventListener('click', (e) => {
    if (!isSyncActive || !isPlainLeftClick(e)) return;
    e.preventDefault();
    state.currentPage = 1;
    setView('catalog', true, 'archive');
    fetchProducts(true);
  });
  $('#navChannelsLink').addEventListener('click', (e) => {
    if (!isSyncActive || !isPlainLeftClick(e)) return;
    e.preventDefault();
    setView('channels', true);
  });
  $('#navBlockedLink').addEventListener('click', (e) => {
    if (!isSyncActive || !isPlainLeftClick(e)) return;
    e.preventDefault();
    setView('blocked', true);
  });
  $('#backToCatalogBtn').addEventListener('click', (e) => {
    if (!isSyncActive || !isPlainLeftClick(e)) return;
    e.preventDefault();
    state.currentPage = 1;
    setView('catalog', true, 'home');
    fetchProducts(true);
  });
  $('#backFromBlockedBtn').addEventListener('click', (e) => {
    if (!isSyncActive || !isPlainLeftClick(e)) return;
    e.preventDefault();
    state.currentPage = 1;
    setView('catalog', true, 'home');
    fetchProducts(true);
  });

  // Blocked Keywords Page Events
  $('#addBlockedForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = $('#blockedKeywordInput').value.trim();
    if (!raw) return;
    const parts = raw.split(/[,،\n]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return;
    $('#blockedKeywordInput').value = '';
    await saveBlockedKeywords([...state.blockedKeywords, ...parts], true);
  });

  $('#applyBlockedNowBtn').addEventListener('click', async () => {
    if (state.blockedKeywords.length === 0) return showToast('أضف كلمة مستبعدة واحدة على الأقل أولاً');
    const btn = $('#applyBlockedNowBtn');
    btn.disabled = true;
    btn.textContent = '⏳ جاري التطبيق...';
    await saveBlockedKeywords(state.blockedKeywords, true);
    btn.disabled = false;
    btn.textContent = '⚡ تطبيق على الحالي الآن';
  });

  $('#blockedChipsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-blocked]');
    if (!btn) return;
    const idx = Number(btn.dataset.delBlocked);
    const next = state.blockedKeywords.filter((_, i) => i !== idx);
    await saveBlockedKeywords(next, false);
  });

  $('#suggestedChipsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-add-suggested]');
    if (!btn) return;
    const kw = btn.dataset.addSuggested;
    await saveBlockedKeywords([...state.blockedKeywords, kw], true);
  });

  $('#addAllSuggestionsBtn').addEventListener('click', async () => {
    const btn = $('#addAllSuggestionsBtn');
    btn.disabled = true;
    btn.textContent = '⏳ جاري الإضافة والتطبيق...';
    await saveBlockedKeywords([...state.blockedKeywords, ...SUGGESTED_BLOCKED_KEYWORDS], true);
    btn.disabled = false;
    btn.textContent = '➕ إضافة كل المقترحات';
  });

  window.addEventListener('popstate', async () => {
    hydrateStateFromUrl();
    setView(state.view, false);
    await fetchMeta();
    if (state.view === 'catalog') await fetchProducts(false);
  });

  // In-browser Telegram Auth Events
  $('#tgStartLoginBtn').addEventListener('click', async () => {
    const apiId = $('#tgApiIdInput').value.trim();
    const apiHash = $('#tgApiHashInput').value.trim();
    const phone = $('#tgPhoneInput').value.trim();
    const errBox = $('#tgAuthError');
    const btn = $('#tgStartLoginBtn');
    errBox.classList.add('hidden');

    if (!apiId || !apiHash || !phone) {
      errBox.textContent = '❌ من فضلك أدخل API_ID و API_HASH ورقم الموبايل (مثلاً +2010xxxxxxxx)';
      errBox.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    btn.textContent = '⏳ جاري الاتصال بتليجرام...';

    try {
      const bridge = await ensureTgBridge();
      const loginPromise = bridge.connect({
        apiId: Number(apiId),
        apiHash,
        phoneNumber: async () => phone,
        phoneCode: () =>
          new Promise((resolve) => {
            pendingCodeResolve = resolve;
            $('#tgCodeStep').classList.remove('hidden');
            $('#tgCodeInput').focus();
            btn.textContent = '✉️ تم إرسال الكود — أدخله بالأسفل';
          }),
        password: () =>
          new Promise((resolve) => {
            const p = $('#tgPassInput').value.trim();
            if (p) return resolve(p);
            pendingPassResolve = resolve;
            showToast('أدخل كلمة سر التحقق بخطوتين واضغط تأكيد');
          }),
      });

      const result = await loginPromise;
      tgAuthState = { connected: true, me: result.me };
      saveTgAuth({ apiId: Number(apiId), apiHash, sessionString: result.sessionString, me: result.me });
      $('#tgCodeStep').classList.add('hidden');
      updateTgAuthUI();
      showToast('تم ربط حساب تليجرام بنجاح ✅ تقدر تضيف وتسحب القنوات الخاصة دلوقتي!');
    } catch (err) {
      errBox.textContent = `❌ ${err.message || 'فشل تسجيل الدخول'}`;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = '📲 إرسال كود التفعيل';
      pendingCodeResolve = null;
      pendingPassResolve = null;
    }
  });

  $('#tgSubmitCodeBtn').addEventListener('click', () => {
    const code = $('#tgCodeInput').value.trim();
    const pass = $('#tgPassInput').value.trim();
    if (pendingCodeResolve && code) {
      const fn = pendingCodeResolve;
      pendingCodeResolve = null;
      fn(code);
    } else if (pendingPassResolve && pass) {
      const fn = pendingPassResolve;
      pendingPassResolve = null;
      fn(pass);
    }
  });

  $('#tgLogoutBtn').addEventListener('click', async () => {
    clearTgAuth();
    tgAuthState = { connected: false, me: null };
    if (window.TgBridge) await window.TgBridge.disconnect();
    $('#tgMyChannelsList').classList.add('hidden');
    updateTgAuthUI();
    showToast('تم تسجيل الخروج من حساب تليجرام');
  });

  $('#tgLoadMyChannelsBtn').addEventListener('click', async () => {
    const btn = $('#tgLoadMyChannelsBtn');
    const listEl = $('#tgMyChannelsList');
    btn.disabled = true;
    btn.textContent = '⏳ جاري جلب قنواتك...';
    try {
      const bridge = await ensureTgBridge();
      const myChannels = await bridge.listChannels();
      listEl.classList.remove('hidden');
      if (myChannels.length === 0) {
        listEl.innerHTML = '<div class="small muted">لم يتم العثور على قنوات في حسابك</div>';
      } else {
        listEl.innerHTML = myChannels
          .map(
            (c) => `
            <div class="tg-my-ch-item">
              <span title="${escapeHtml(c.title)}">${c.isPrivate ? '🔒' : '🌐'} ${escapeHtml(c.title)}</span>
              <button type="button" class="btn btn-gold btn-sm" data-pick-my-ch="${escapeHtml(c.username)}">➕ إضافة</button>
            </div>
          `
          )
          .join('');
      }
    } catch (err) {
      showToast(`خطأ: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '📋 عرض قنواتي الخاصة لإضافتها';
    }
  });

  $('#tgMyChannelsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-pick-my-ch]');
    if (!btn) return;
    const key = btn.dataset.pickMyCh;
    btn.disabled = true;
    btn.textContent = '⏳...';
    try {
      const info = await addPrivateChannelViaBrowser(key);
      showToast(`تمت إضافة "${info.title}" ✅`);
      btn.textContent = '✓ مضافة';
      await fetchMeta();
      renderChannelsPage();
    } catch (err) {
      showToast(`❌ ${err.message}`);
      btn.disabled = false;
      btn.textContent = '➕ إضافة';
    }
  });

  // Add Channel Form (supports BOTH public links AND private invite links t.me/+...!)
  $('#addChannelForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#channelUrlInput').value.trim();
    const errBox = $('#addChannelError');
    const submitBtn = $('#addChannelSubmitBtn');
    errBox.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = '⏳ جاري جلب بيانات القناة...';

    try {
      if (/t\.me\/(\+|joinchat\/)/i.test(input)) {
        const info = await addPrivateChannelViaBrowser(input);
        $('#channelUrlInput').value = '';
        showToast(`تمت إضافة القناة الخاصة "${info.title}" بنجاح ✅`);
        await fetchMeta();
        renderChannelsPage();
      } else {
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
      }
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

  // Sync latest (respects fromDate floor so it never wanders into older months!)
  $('#syncLatestBtn').addEventListener('click', () => {
    const fromDate = $('#fromDateInput').value || null;
    runMultiChannelSync({ mode: 'latest', fromDate });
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

  // Category pills (if present)
  const catPillsEl = $('#categoryPills');
  if (catPillsEl) {
    catPillsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.cat-pill');
      if (!btn || !isPlainLeftClick(e)) return;
      e.preventDefault();
      state.filters.category = btn.dataset.cat;
      state.currentPage = 1;
      syncUrl(false);
      $$('#categoryPills .cat-pill').forEach((b) => b.classList.toggle('active', b === btn));
      fetchProducts(true);
    });
  }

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
    const favBtn = e.target.closest('[data-toggle-fav]');
    if (favBtn) {
      e.stopPropagation();
      const id = favBtn.dataset.toggleFav;
      const p = state.products.find((x) => x.id === id);
      if (p) toggleProductStatus(id, { isFavorite: !p.isFavorite });
      return;
    }
    const archBtn = e.target.closest('[data-toggle-arch]');
    if (archBtn) {
      e.stopPropagation();
      const id = archBtn.dataset.toggleArch;
      const p = state.products.find((x) => x.id === id);
      if (p) toggleProductStatus(id, { isArchived: !p.isArchived });
      return;
    }
    const copyBtn = e.target.closest('[data-copy-code]');
    if (copyBtn) {
      e.stopPropagation();
      copyCode(copyBtn.dataset.copyCode, copyBtn);
      return;
    }
    const simBtn = e.target.closest('[data-find-similar]');
    if (simBtn) {
      e.stopPropagation();
      $('#imgSearchModal').classList.remove('hidden');
      refreshVectorStats();
      runImageSearchWithSrc(simBtn.dataset.findSimilar);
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

  // Pagination (real <a> links — left-click fetches server-side page, right-click opens exact page in new tab!)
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
    fetchProducts(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

// ==================== VISUAL IMAGE SEARCH (DINOv2) ====================
let imgSearchModPromise = null;
let stopIndexingFlag = false;
let indexingActive = false;

function loadImageSearchModule() {
  if (!imgSearchModPromise) {
    imgSearchModPromise = import('/image-search.js');
  }
  return imgSearchModPromise;
}

async function autoIndexNewProductsInBackground(newCount = 10) {
  if (indexingActive || newCount <= 0) return;
  indexingActive = true;
  stopIndexingFlag = false;
  try {
    showToast(`🧠 جاري فهرسة ${newCount} منتج جديد تلقائياً في الخلفية...`);
    const mod = await loadImageSearchModule();
    const res = await mod.indexMissingProducts({
      maxItems: Math.min(200, Math.max(10, newCount)),
      shouldStop: () => stopIndexingFlag,
      onProgress: (p) => {
        if (p.total > 0 && p.indexed !== undefined) {
          const pct = Math.min(100, Math.round((p.indexed / p.total) * 100));
          const el = $('#vectorStatsText');
          if (el) el.textContent = `مفهرس: ${p.indexed.toLocaleString('en-US')} من أصل ${p.total.toLocaleString('en-US')} منتج نشط (${pct}%)`;
        }
      },
    });
    if (res.sessionSaved > 0) {
      showToast(`✅ تمت الفهرسة التلقائية لـ ${res.sessionSaved} صورة جديدة بنجاح`);
    }
  } catch {
    // Silent fallback — user can still run manual indexing anytime
  } finally {
    indexingActive = false;
  }
}

async function refreshVectorStats() {
  try {
    const res = await fetch('/api/vectors/stats?engine=siglip2');
    const data = await res.json();
    const el = $('#vectorStatsText');
    if (el) {
      const tot = (data.total || 0).toLocaleString('en-US');
      const s2 = (data.indexed || 0).toLocaleString('en-US');
      const d3 = (data.dinov3Indexed || 0).toLocaleString('en-US');
      el.textContent = `SigLIP 2: ${s2}/${tot} • DINOv3: ${d3}/${tot}`;
    }
    return data;
  } catch {
    return { indexed: 0, total: 0, dinov3Indexed: 0 };
  }
}

function renderAiTagsInto(containerEl, { nameAr = '', keywords = [], ocrText = [] }) {
  if (!containerEl) return;
  const parts = [];
  if (nameAr) parts.push(`<span class="ai-tag-chip name">🏷️ ${escapeHtml(nameAr)}</span>`);
  for (const ocr of ocrText || []) {
    parts.push(`<button type="button" class="ai-tag-chip ocr" data-search-kw="${escapeHtml(ocr)}" title="بحث نصي بهذه الكلمة">🔤 OCR: ${escapeHtml(ocr)}</button>`);
  }
  for (const kw of (keywords || []).slice(0, 7)) {
    parts.push(`<button type="button" class="ai-tag-chip" data-search-kw="${escapeHtml(kw)}" title="بحث نصي بهذه الكلمة">🔎 ${escapeHtml(kw)}</button>`);
  }
  if (parts.length === 0) {
    containerEl.innerHTML = '';
    containerEl.classList.add('hidden');
    return;
  }
  containerEl.innerHTML = parts.join('');
  containerEl.classList.remove('hidden');
}

async function runImageSearchWithSrc(imgSrc) {
  if (!imgSrc) return;
  state.imageSearchLastSrc = imgSrc;
  $('#imgDropzonePrompt').classList.add('hidden');
  $('#imgSearchPreview').src = imgSrc;
  $('#imgSearchPreview').classList.remove('hidden');

  const statusEl = $('#imgSearchStatus');
  const tagsEl = $('#imgSearchAiTags');
  statusEl.classList.remove('hidden');
  if (tagsEl) tagsEl.classList.add('hidden');

  const modeLabels = {
    hybrid: '🏆 ثلاثي مدمج (SigLIP 2 + DINOv3 + Workers AI OCR)',
    ai: '🤖 ذكاء فوري + OCR (Workers AI)',
    siglip2: '🧠 بصري (Google SigLIP 2)',
    dinov3: '🔥 هندسي دقيق (Meta DINOv3)',
  };
  statusEl.textContent = `⏳ جاري البحث بوضع: ${modeLabels[state.imageSearchMode] || modeLabels.hybrid}...`;

  try {
    const mod = await loadImageSearchModule();
    const res = await mod.searchByImage(imgSrc, {
      mode: state.imageSearchMode,
      topK: 30,
      onStatus: (msg) => { statusEl.textContent = msg; },
    });

    renderAiTagsInto(tagsEl, res);

    if (res.matches.length === 0) {
      if ((state.imageSearchMode === 'siglip2' || state.imageSearchMode === 'dinov3') && res.indexedCount === 0) {
        statusEl.textContent = '⚠️ لم تتم فهرسة صور هذا المحرك بعد — اضغط "🚀 فهرسة الصور" أو اختر وضع "🏆 ثلاثي مدمج"!';
      } else {
        statusEl.textContent = '🔎 لم نجد منتجات مطابقة — جرب التبديل بين أوضاع البحث بالأعلى أو اضغط على أي كلمة من الكلمات المستخرجة.';
      }
      return;
    }

    const ids = res.matches.map((m) => m.id);
    const prodRes = await fetch('/api/products/by-ids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    }).then((r) => r.json());

    state.imageSearchActive = true;
    state.imageSearchScores = new Map(res.matches.map((m) => [m.id, m.score]));
    state.imageSearchSources = new Map(res.matches.map((m) => [m.id, m.source]));
    state.products = prodRes.products || [];
    state.totalProducts = state.products.length;
    state.currentPage = 1;

    $('#imgSearchBannerThumb').src = imgSrc;
    $('#imgSearchBannerTitle').textContent = `📷 نتائج البحث بالصورة — ${modeLabels[state.imageSearchMode] || ''}`;
    $('#imgSearchBannerSub').textContent =
      state.imageSearchMode === 'ai'
        ? `أقرب ${state.products.length} منتج • الخادم: Cloudflare Workers AI + OCR`
        : state.imageSearchMode === 'dinov3'
          ? `أقرب ${state.products.length} منتج • ☁️ Render Cloud (DINOv3: ${(res.indexedCount || 0).toLocaleString('en-US')})`
          : `أقرب ${state.products.length} منتج • ☁️ Render Cloud + Cloudflare AI (SigLIP 2: ${(res.indexedCount || 0).toLocaleString('en-US')} • DINOv3: ${(res.dinov3Count || 0).toLocaleString('en-US')})`;
    renderAiTagsInto($('#imgSearchBannerTags'), res);
    $('#imgSearchActiveBanner').classList.remove('hidden');
    $('#imgSearchModal').classList.add('hidden');

    if (state.view !== 'catalog') setView('catalog', false, 'home');
    renderProducts();
    renderPagination();
    showToast(`تم العثور على أقرب ${state.products.length} منتج مشابه 🎯`);
  } catch (err) {
    statusEl.textContent = `❌ حدث خطأ: ${err.message}`;
  }
}

async function handleImageFileForSearch(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const previewUrl = URL.createObjectURL(file);
  await runImageSearchWithSrc(previewUrl);
}

function clearImageSearch() {
  state.imageSearchActive = false;
  state.imageSearchScores.clear();
  state.imageSearchSources.clear();
  $('#imgSearchActiveBanner').classList.add('hidden');
  fetchProducts(true);
}

async function checkAndWakeVisionServerUI() {
  const bar = $('#visionServerBar');
  const badge = $('#visionServerBadge');
  if (!bar || !badge) return;
  bar.classList.remove('online');
  bar.classList.add('waking');
  badge.innerHTML = '☁️ شغال على: <strong>Render Cloud (SigLIP 2 + DINOv3) + Cloudflare AI</strong> • 🟡 جاري التأكد / الإيقاظ...';
  try {
    const mod = await loadImageSearchModule();
    const res = await mod.wakeRenderServer((msg) => {
      badge.innerHTML = `☁️ شغال على: <strong>Render Cloud (SigLIP 2 + DINOv3) + Cloudflare AI</strong> • 🟡 ${escapeHtml(msg)}`;
    }, 3);
    if (res.online) {
      bar.classList.remove('waking');
      bar.classList.add('online');
      badge.innerHTML = '☁️ شغال على: <strong>Render Cloud (SigLIP 2 + DINOv3) + Cloudflare AI</strong> • 🟢 متصل وجاهز';
    } else {
      badge.innerHTML = '☁️ شغال على: <strong>Render Cloud (SigLIP 2 + DINOv3)</strong> • 🟡 السيرفر بيصحى، جرب البحث وهيكمل تلقائياً';
    }
  } catch {
    badge.innerHTML = '☁️ شغال على: <strong>Render Cloud (SigLIP 2 + DINOv3)</strong> • 🟡 جاري الإيقاظ...';
  }
}

function bindImageSearchEvents() {
  const openModal = () => {
    $('#imgSearchModal').classList.remove('hidden');
    $('#imgSearchStatus').classList.add('hidden');
    refreshVectorStats();
    checkAndWakeVisionServerUI();
  };

  // Mode selector tabs
  $('#imgModeTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-img-mode]');
    if (!btn) return;
    state.imageSearchMode = btn.dataset.imgMode;
    $$('#imgModeTabs .img-mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
    if (state.imageSearchLastSrc && !$('#imgSearchPreview').classList.contains('hidden')) {
      runImageSearchWithSrc(state.imageSearchLastSrc);
    }
  });

  // Clicking any AI-detected keyword/OCR chip runs a text search for it
  const onTagClick = (e) => {
    const chip = e.target.closest('[data-search-kw]');
    if (!chip) return;
    const kw = chip.dataset.searchKw;
    if (!kw) return;
    state.imageSearchActive = false;
    state.imageSearchScores.clear();
    state.imageSearchSources.clear();
    $('#imgSearchActiveBanner').classList.add('hidden');
    $('#imgSearchModal').classList.add('hidden');
    state.filters.q = kw;
    $('#searchInput').value = kw;
    state.currentPage = 1;
    if (state.view !== 'catalog') setView('catalog', false, 'home');
    syncUrl(false);
    fetchProducts(true);
  };
  $('#imgSearchAiTags')?.addEventListener('click', onTagClick);
  $('#imgSearchBannerTags')?.addEventListener('click', onTagClick);

  $('#openImgSearchBtn').addEventListener('click', openModal);
  $('#reopenImgSearchBtn').addEventListener('click', openModal);
  $('#clearImgSearchBtn').addEventListener('click', clearImageSearch);
  $('#closeImgSearchModal').addEventListener('click', () => $('#imgSearchModal').classList.add('hidden'));
  $('#imgSearchModal').addEventListener('click', (e) => {
    if (e.target.id === 'imgSearchModal') $('#imgSearchModal').classList.add('hidden');
  });

  const dropzone = $('#imgDropzone');
  const fileInput = $('#imgSearchFileInput');
  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) handleImageFileForSearch(e.target.files[0]);
    fileInput.value = '';
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleImageFileForSearch(file);
  });

  // Global Ctrl+V paste image anywhere on the page!
  document.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          $('#imgSearchModal').classList.remove('hidden');
          refreshVectorStats();
          handleImageFileForSearch(file);
          return;
        }
      }
    }
  });

  // Visual Indexer button
  $('#startIndexingBtn').addEventListener('click', async () => {
    if (indexingActive) return;
    indexingActive = true;
    stopIndexingFlag = false;
    $('#startIndexingBtn').disabled = true;
    $('#stopIndexingBtn').classList.remove('hidden');
    $('#indexerProgressWrap').classList.remove('hidden');
    const msgEl = $('#indexerStatusMsg');
    const fillEl = $('#indexerProgressFill');
    msgEl.textContent = '☁️ جاري الاتصال بسيرفر Render السحابي للفهرسة...';

    try {
      const mod = await loadImageSearchModule();
      const res = await mod.indexMissingProducts({
        shouldStop: () => stopIndexingFlag,
        onProgress: (p) => {
          if (p.message) msgEl.textContent = p.message;
          if (p.total > 0 && p.indexed !== undefined) {
            const pct = Math.min(100, Math.round((p.indexed / p.total) * 100));
            fillEl.style.width = `${pct}%`;
            const d3 = (p.dinov3Indexed ?? 0).toLocaleString('en-US');
            $('#vectorStatsText').textContent = `SigLIP 2: ${p.indexed.toLocaleString('en-US')}/${p.total.toLocaleString('en-US')} • DINOv3: ${d3}/${p.total.toLocaleString('en-US')} (${pct}%)`;
          }
        },
      });
      msgEl.textContent = res.stopped
        ? `⏹️ تم إيقاف الفهرسة وحفظ ${res.sessionSaved} صورة جديدة (الإجمالي المفهرس: ${res.indexed}).`
        : `✅ اكتملت الفهرسة! تم فهرسة ${res.indexed.toLocaleString('en-US')} منتج وجاهز للبحث بالصورة.`;
      showToast(`تم فهرسة ${res.sessionSaved} صورة جديدة بـ SigLIP 2 ✅`);
    } catch (err) {
      msgEl.textContent = `❌ خطأ في الفهرسة: ${err.message}`;
    } finally {
      indexingActive = false;
      $('#startIndexingBtn').disabled = false;
      $('#stopIndexingBtn').classList.add('hidden');
    }
  });

  $('#stopIndexingBtn').addEventListener('click', () => {
    stopIndexingFlag = true;
    $('#indexerStatusMsg').textContent = '⏳ جاري الإيقاف وحفظ آخر دفعة...';
  });
}

// ==================== INIT ====================
async function init() {
  bindEvents();
  bindImageSearchEvents();
  hydrateStateFromUrl();
  setView(state.view, false);
  updateTgAuthUI();
  await fetchMeta();
  await fetchProducts(false);
  // Silently restore Telegram browser session if previously logged in
  if (loadSavedTgAuth()?.sessionString) {
    ensureTgConnected();
  }
}

init();
