// 100% Cloud-Powered Triple AI Visual Search Engine:
// - Google SigLIP 2 (768-dim) + Meta DINOv3 (384-dim) running on Render.com Cloud (ZERO browser downloads!)
// - Cloudflare Workers AI Vision + OCR
// - Automatic Render Cloud wake-up & retry if sleeping

const cachedPacks = { siglip2: null, dinov3: null };

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function base64ToInt8(b64) {
  const bin = atob(b64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  return out;
}

export async function wakeRenderServer(onStatus = () => {}, maxAttempts = 4) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt === 1) {
      onStatus('☁️ جاري التحقق من سيرفر Render السحابي...');
    } else {
      onStatus(`⏳ سيرفر Render كان نايم — جاري إيقاظه الآن (محاولة ${attempt}/${maxAttempts})...`);
    }
    try {
      const res = await fetch('/api/vision/health');
      const data = await res.json().catch(() => ({}));
      if (data?.online) {
        return { online: true, provider: data.provider || 'Render Cloud (SigLIP 2 + DINOv3)' };
      }
    } catch {
      // retry
    }
    if (attempt < maxAttempts) await sleep(3500);
  }
  return { online: false, provider: 'Render Cloud (SigLIP 2 + DINOv3)' };
}

async function embedViaRenderCloud(imgSrc, wantedEngines = ['siglip2', 'dinov3'], onStatus = () => {}) {
  const imageBase64 = await imageToCompressedBase64(imgSrc, 384);

  for (let attempt = 1; attempt <= 3; attempt++) {
    onStatus(
      attempt === 1
        ? '☁️ جاري تحليل الصورة على سيرفر Render السحابي (SigLIP 2 + DINOv3)...'
        : `⏳ سيرفر Render بيصحى من وضع السكون — جاري المحاولة (${attempt}/3)...`
    );
    try {
      const res = await fetch('/api/vision/embed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, engines: wantedEngines }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && data?.vectors) {
          const out = {};
          for (const [k, v] of Object.entries(data.vectors)) {
            if (typeof v === 'string' && v.length > 32) out[k] = base64ToInt8(v);
          }
          if (Object.keys(out).length > 0) return out;
        }
      }
    } catch {
      // retry after wake
    }
    if (attempt < 3) {
      await wakeRenderServer(onStatus, 2);
    }
  }
  throw new Error('سيرفر Render لسه بيصحى — جرب مرة تانية بعد 10 ثواني');
}

async function loadVectorPack(engineName = 'siglip2', fresh = false) {
  if (cachedPacks[engineName] && !fresh) return cachedPacks[engineName];
  const res = await fetch(`/api/vectors/pack?engine=${encodeURIComponent(engineName)}${fresh ? '&fresh=1' : ''}`);
  if (!res.ok) throw new Error(`تعذر تحميل فهرس ${engineName}`);
  const buf = await res.arrayBuffer();
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const count = view.getUint32(0, true);
  const dec = new TextDecoder();

  const ids = new Array(count);
  const vecs = new Array(count);
  let off = 4;
  for (let i = 0; i < count; i++) {
    const idLen = view.getUint16(off, true);
    off += 2;
    ids[i] = dec.decode(bytes.subarray(off, off + idLen));
    off += idLen;
    const vecLen = view.getUint16(off, true);
    off += 2;
    vecs[i] = new Int8Array(buf, off, vecLen);
    off += vecLen;
  }
  cachedPacks[engineName] = { count, ids, vecs };
  return cachedPacks[engineName];
}

function cosineInt8(a, b) {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na * nb);
  return denom ? dot / denom : 0;
}

async function imageToCompressedBase64(imgSrc, maxDim = 512) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        const scale = maxDim / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, w);
      canvas.height = Math.max(1, h);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    img.src = imgSrc;
  });
}

async function runWorkersAISearch(imgSrc, onStatus = () => {}) {
  onStatus('🤖 جاري تحليل الصورة وقراءة النصوص (Cloudflare Workers AI + OCR)...');
  const imageBase64 = await imageToCompressedBase64(imgSrc, 512);
  const res = await fetch('/api/ai/image-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64 }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

async function scoreAgainstPack(engineName, queryVec, topK = 60) {
  const pack = await loadVectorPack(engineName, false);
  if (!pack || pack.count === 0 || !queryVec) {
    return { indexedCount: pack?.count || 0, matches: [] };
  }
  const scored = new Array(pack.count);
  for (let i = 0; i < pack.count; i++) {
    scored[i] = {
      id: pack.ids[i],
      score: Math.max(0, Math.min(100, Math.round(cosineInt8(queryVec, pack.vecs[i]) * 100))),
      source: engineName,
    };
  }
  scored.sort((a, b) => b.score - a.score);
  return {
    indexedCount: pack.count,
    matches: scored.slice(0, topK),
  };
}

export async function searchByImage(imgSrc, options = 30, legacyOnStatus = null) {
  const opts = typeof options === 'object' && options !== null
    ? options
    : { topK: Number(options) || 30, mode: 'hybrid', onStatus: legacyOnStatus || (() => {}) };
  const mode = opts.mode || 'hybrid';
  const topK = opts.topK || 30;
  const onStatus = opts.onStatus || (() => {});

  if (mode === 'ai') {
    const ai = await runWorkersAISearch(imgSrc, onStatus);
    return {
      mode: 'ai',
      provider: 'Cloudflare Workers AI + OCR',
      indexedCount: -1,
      dinov3Count: 0,
      nameAr: ai.nameAr || '',
      keywords: ai.keywords || [],
      ocrText: ai.ocrText || [],
      matches: (ai.matches || []).slice(0, topK).map((m) => ({
        id: m.id,
        score: m.score,
        source: 'ai',
        ocrHit: !!m.ocrHit,
      })),
    };
  }

  if (mode === 'siglip2' || mode === 'dinov3') {
    const remoteVecs = await embedViaRenderCloud(imgSrc, [mode], onStatus);
    onStatus('📦 جاري مطابقة الصورة مع الفهرس...');
    const vis = await scoreAgainstPack(mode, remoteVecs[mode], topK);
    return {
      mode,
      provider: `Render Cloud (${mode === 'dinov3' ? 'Meta DINOv3' : 'Google SigLIP 2'})`,
      indexedCount: vis.indexedCount,
      dinov3Count: mode === 'dinov3' ? vis.indexedCount : 0,
      nameAr: '',
      keywords: [],
      ocrText: [],
      matches: vis.matches.filter((m) => m.score >= 32),
    };
  }

  // TRIPLE FUSION MODE (100% Cloud: Render Cloud SigLIP 2 + DINOv3 & Cloudflare Workers AI OCR in parallel!)
  onStatus('☁️ جاري البحث الثلاثي السحابي (Render Cloud + Cloudflare AI OCR)...');
  const [aiResult, renderResult] = await Promise.allSettled([
    runWorkersAISearch(imgSrc, () => {}),
    embedViaRenderCloud(imgSrc, ['siglip2', 'dinov3'], (msg) => onStatus(msg)),
  ]);

  const ai = aiResult.status === 'fulfilled' ? aiResult.value : null;
  const vecs = renderResult.status === 'fulfilled' ? renderResult.value : null;

  if (!ai && !vecs) {
    const errMsg = renderResult.status === 'rejected'
      ? renderResult.reason?.message
      : aiResult.status === 'rejected'
        ? aiResult.reason?.message
        : 'تعذر البحث';
    throw new Error(errMsg || 'تعذر البحث بالصورة');
  }

  const [sig, d3] = await Promise.all([
    vecs?.siglip2 ? scoreAgainstPack('siglip2', vecs.siglip2, 60) : Promise.resolve({ indexedCount: 0, matches: [] }),
    vecs?.dinov3 ? scoreAgainstPack('dinov3', vecs.dinov3, 60) : Promise.resolve({ indexedCount: 0, matches: [] }),
  ]);

  const aiMatches = ai?.matches || [];
  const aiHasStrongMatches = aiMatches.some((m) => m.score >= 50);

  const fusedMap = new Map();
  const ensure = (id) => {
    let cur = fusedMap.get(id);
    if (!cur) {
      cur = { id, sigScore: 0, d3Score: 0, aiScore: 0, ocrHit: false };
      fusedMap.set(id, cur);
    }
    return cur;
  };

  for (const m of sig.matches || []) {
    if (m.score >= 38) ensure(m.id).sigScore = m.score;
  }
  for (const m of d3.matches || []) {
    if (m.score >= 35) ensure(m.id).d3Score = m.score;
  }
  for (const m of aiMatches) {
    const c = ensure(m.id);
    c.aiScore = m.score;
    c.ocrHit = !!m.ocrHit;
  }

  const fused = [];
  for (const item of fusedMap.values()) {
    const hasSig = item.sigScore > 0;
    const hasD3 = item.d3Score > 0;
    const hasAi = item.aiScore > 0;
    let score = 0;
    let source = 'siglip2';

    if (hasSig && hasD3 && hasAi) {
      score = Math.min(99, Math.round(item.sigScore * 0.45 + item.d3Score * 0.35 + item.aiScore * 0.20 + (item.ocrHit ? 22 : 16)));
      source = 'triple';
    } else if (hasSig && hasD3) {
      const raw = Math.round(item.sigScore * 0.55 + item.d3Score * 0.45 + 8);
      score = raw >= 72 || !aiHasStrongMatches ? Math.min(97, raw) : Math.round(raw * 0.82);
      source = 'both';
    } else if ((hasSig || hasD3) && hasAi) {
      const vis = Math.max(item.sigScore, item.d3Score);
      score = Math.min(98, Math.round(vis * 0.6 + item.aiScore * 0.4 + (item.ocrHit ? 18 : 12)));
      source = 'both';
    } else if (hasSig) {
      score = item.sigScore >= 74 || !aiHasStrongMatches ? item.sigScore : Math.round(item.sigScore * 0.72);
      source = 'siglip2';
    } else if (hasD3) {
      score = item.d3Score >= 74 || !aiHasStrongMatches ? item.d3Score : Math.round(item.d3Score * 0.72);
      source = 'dinov3';
    } else {
      score = Math.min(90, item.aiScore);
      source = 'ai';
    }

    if (score >= 38) {
      fused.push({ id: item.id, score, source, ocrHit: item.ocrHit });
    }
  }
  fused.sort((a, b) => b.score - a.score);

  return {
    mode: 'hybrid',
    provider: 'Render Cloud (SigLIP 2 + DINOv3) + Cloudflare AI OCR',
    indexedCount: sig.indexedCount || 0,
    dinov3Count: d3.indexedCount || 0,
    nameAr: ai?.nameAr || '',
    keywords: ai?.keywords || [],
    ocrText: ai?.ocrText || [],
    matches: fused.slice(0, topK),
  };
}

// 100% Cloud Indexing on Render.com (ZERO browser CPU/download!)
export async function indexMissingProducts({ onProgress = () => {}, shouldStop = () => false, maxItems = 0 } = {}) {
  const wake = await wakeRenderServer((msg) => onProgress({ message: msg }), 4);
  if (!wake.online) {
    throw new Error('تعذر إيقاظ سيرفر Render حالياً — حاول بعد 15 ثانية');
  }

  let stats = await fetch('/api/vectors/stats?engine=siglip2').then((r) => r.json());
  const total = stats.total || 0;
  let sessionSaved = 0;

  onProgress({
    indexed: stats.indexed || 0,
    dinov3Indexed: stats.dinov3Indexed || 0,
    total,
    sessionSaved: 0,
    message: '☁️ بدء الفهرسة السحابية على Render Cloud (SigLIP 2 + DINOv3)...',
  });

  let batchNum = 0;
  let retries = 0;
  while (!shouldStop()) {
    if (maxItems > 0 && sessionSaved >= maxItems) break;
    batchNum++;
    const batchLim = maxItems > 0 ? Math.min(2, Math.max(1, maxItems - sessionSaved)) : 2;

    onProgress({
      indexed: stats.indexed || 0,
      dinov3Indexed: stats.dinov3Indexed || 0,
      total: stats.total || total,
      sessionSaved,
      message: `☁️ [Render Cloud] جاري فهرسة دفعة #${batchNum} (${batchLim} منتج — SigLIP 2 + DINOv3)...`,
    });

    const res = await fetch('/api/vision/index-missing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine: 'both', limit: batchLim }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if ((res.status === 502 || res.status === 504) && retries < 2) {
        retries++;
        await sleep(3000);
        continue;
      }
      throw new Error(data.error || `Render HTTP ${res.status}`);
    }
    retries = 0;

    const s2 = data.summary?.siglip2 || { fetched: 0, saved: 0 };
    const d3 = data.summary?.dinov3 || { fetched: 0, saved: 0 };
    const savedNow = (s2.saved || 0) + (d3.saved || 0);
    sessionSaved += savedNow;

    stats = await fetch('/api/vectors/stats?engine=siglip2').then((r) => r.json());
    cachedPacks.siglip2 = null;
    cachedPacks.dinov3 = null;

    onProgress({
      indexed: stats.indexed || 0,
      dinov3Indexed: stats.dinov3Indexed || 0,
      total: stats.total || total,
      sessionSaved,
      message: `✅ [Render Cloud] تم حفظ الدفعة #${batchNum} • SigLIP 2: ${(stats.indexed || 0).toLocaleString('en-US')}/${total.toLocaleString('en-US')} • DINOv3: ${(stats.dinov3Indexed || 0).toLocaleString('en-US')}/${total.toLocaleString('en-US')}`,
    });

    if ((s2.fetched || 0) === 0 && (d3.fetched || 0) === 0) break;
    if (savedNow === 0) break;
  }

  return {
    indexed: stats.indexed || 0,
    dinov3Indexed: stats.dinov3Indexed || 0,
    total: stats.total || total,
    sessionSaved,
    stopped: shouldStop(),
  };
}

export function clearVectorCache() {
  cachedPacks.siglip2 = null;
  cachedPacks.dinov3 = null;
}
