// Triple-Engine In-Browser Visual Product Search:
// 1. Google SigLIP 2 (768-dim ONNX q4 — Product Semantics & Category)
// 2. Meta DINOv3 (384-dim ONNX q4 — Exact Geometric & Visual Detail)
// 3. Cloudflare Workers AI Vision + OCR (Brand/Model Reading & Off-Category Filtering)

const TF_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';
const SIGLIP_MODEL_ID = 'onnx-community/siglip2-base-patch16-224-ONNX';
const DINOV3_MODEL_ID = 'onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX';

let tfLibPromise = null;
let siglipPromise = null;
let dinov3Promise = null;
const cachedPacks = { siglip2: null, dinov3: null };

async function getTfLib() {
  if (tfLibPromise) return tfLibPromise;
  tfLibPromise = (async () => {
    const tf = await import(TF_CDN);
    tf.env.allowLocalModels = false;
    tf.env.useBrowserCache = true;
    tf.env.remoteHost = `${location.origin}/api/hf/`;
    if (tf.env.backends?.onnx?.wasm) {
      tf.env.backends.onnx.wasm.numThreads = 1;
    }
    return tf;
  })().catch((err) => {
    tfLibPromise = null;
    throw err;
  });
  return tfLibPromise;
}

async function getSiglipEngine(onStatus = () => {}) {
  if (siglipPromise) return siglipPromise;
  siglipPromise = (async () => {
    onStatus('⏳ جاري تحميل Google SigLIP 2 (مرة واحدة ~63MB)...');
    const tf = await getTfLib();
    const processor = await tf.AutoImageProcessor.from_pretrained(SIGLIP_MODEL_ID);
    const model = await tf.SiglipVisionModel.from_pretrained(SIGLIP_MODEL_ID, {
      dtype: 'q4',
      progress_callback: (p) => {
        if (p && p.status === 'progress' && typeof p.progress === 'number') {
          onStatus(`⏳ جاري تحميل Google SigLIP 2 (${Math.round(p.progress)}%)...`);
        }
      },
    });
    return { tf, processor, model };
  })().catch((err) => {
    siglipPromise = null;
    throw err;
  });
  return siglipPromise;
}

async function getDinov3Engine(onStatus = () => {}) {
  if (dinov3Promise) return dinov3Promise;
  dinov3Promise = (async () => {
    onStatus('⏳ جاري تحميل Meta DINOv3 (مرة واحدة ~15MB)...');
    const tf = await getTfLib();
    const processor = await tf.AutoImageProcessor.from_pretrained(DINOV3_MODEL_ID);
    const model = await tf.AutoModel.from_pretrained(DINOV3_MODEL_ID, {
      dtype: 'q4',
      progress_callback: (p) => {
        if (p && p.status === 'progress' && typeof p.progress === 'number') {
          onStatus(`⏳ جاري تحميل Meta DINOv3 (${Math.round(p.progress)}%)...`);
        }
      },
    });
    return { tf, processor, model };
  })().catch((err) => {
    dinov3Promise = null;
    throw err;
  });
  return dinov3Promise;
}

function l2NormalizeAndQuantize(floatData) {
  let normSq = 0;
  for (let i = 0; i < floatData.length; i++) normSq += floatData[i] * floatData[i];
  const norm = Math.sqrt(normSq) || 1;
  const out = new Int8Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    const v = Math.round((floatData[i] / norm) * 127);
    out[i] = v > 127 ? 127 : v < -127 ? -127 : v;
  }
  return out;
}

function int8ToBase64(int8) {
  const bytes = new Uint8Array(int8.buffer, int8.byteOffset, int8.byteLength);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function extractEmbeddingFromOutputs(outputs) {
  const tensor = outputs.pooler_output || outputs.last_hidden_state;
  const dims = tensor.dims;
  const vecLen = dims[dims.length - 1];
  const slice = tensor.data.length === vecLen ? tensor.data : tensor.data.subarray(0, vecLen);
  return l2NormalizeAndQuantize(slice);
}

async function embedImageWith(engineName, imgSrc, onStatus = () => {}) {
  const { tf, processor, model } =
    engineName === 'dinov3' ? await getDinov3Engine(onStatus) : await getSiglipEngine(onStatus);
  const rawImg = await tf.RawImage.fromURL(imgSrc);
  const inputs = await processor(rawImg);
  const outputs = await model(inputs);
  return extractEmbeddingFromOutputs(outputs);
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
  onStatus('🤖 جاري تحليل الصورة وقراءة النصوص (Workers AI + OCR)...');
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

function base64ToInt8(b64) {
  const bin = atob(b64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  return out;
}

async function tryRemoteVisionEmbed(imgSrc, wantedEngines = ['siglip2', 'dinov3']) {
  try {
    const imageBase64 = await imageToCompressedBase64(imgSrc, 384);
    const res = await fetch('/api/vision/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64, engines: wantedEngines }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.ok || !data?.vectors) return null;
    const out = {};
    for (const [k, v] of Object.entries(data.vectors)) {
      if (typeof v === 'string' && v.length > 32) out[k] = base64ToInt8(v);
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

async function runVisualEngineSearch(engineName, imgSrc, topK = 50, onStatus = () => {}, precomputedVec = null) {
  const pack = await loadVectorPack(engineName, false);
  if (!pack || pack.count === 0) {
    return { indexedCount: 0, matches: [] };
  }
  const queryVec = precomputedVec || (await embedImageWith(engineName, imgSrc, onStatus));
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
    const label = mode === 'dinov3' ? 'Meta DINOv3' : 'Google SigLIP 2';
    onStatus(`📦 جاري فحص فهرس ${label}...`);
    const remoteVecs = await tryRemoteVisionEmbed(imgSrc, [mode]);
    const vis = await runVisualEngineSearch(mode, imgSrc, topK, onStatus, remoteVecs?.[mode] || null);
    return {
      mode,
      indexedCount: vis.indexedCount,
      dinov3Count: mode === 'dinov3' ? vis.indexedCount : 0,
      nameAr: '',
      keywords: [],
      ocrText: [],
      matches: vis.matches.filter((m) => m.score >= 32),
    };
  }

  // TRIPLE FUSION MODE: Google SigLIP 2 + Meta DINOv3 + Cloudflare Workers AI (Vision + OCR) in parallel!
  onStatus('🏆 جاري البحث الثلاثي المدمج (SigLIP 2 + DINOv3 + Workers AI OCR)...');
  const remoteVecs = await tryRemoteVisionEmbed(imgSrc, ['siglip2', 'dinov3']);
  const [aiResult, sigResult, d3Result] = await Promise.allSettled([
    runWorkersAISearch(imgSrc, () => {}),
    runVisualEngineSearch('siglip2', imgSrc, 60, (msg) => onStatus(msg), remoteVecs?.siglip2 || null),
    runVisualEngineSearch('dinov3', imgSrc, 60, () => {}, remoteVecs?.dinov3 || null),
  ]);

  const ai = aiResult.status === 'fulfilled' ? aiResult.value : null;
  const sig = sigResult.status === 'fulfilled' ? sigResult.value : { indexedCount: 0, matches: [] };
  const d3 = d3Result.status === 'fulfilled' ? d3Result.value : { indexedCount: 0, matches: [] };

  if (!ai && sig.matches.length === 0 && d3.matches.length === 0) {
    const errMsg = aiResult.status === 'rejected' ? aiResult.reason?.message : 'تعذر البحث';
    throw new Error(errMsg || 'تعذر البحث بالصورة');
  }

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
      // TRIPLE MATCH (SigLIP 2 + DINOv3 + Workers AI/OCR) -> highest confidence!
      score = Math.min(99, Math.round(item.sigScore * 0.45 + item.d3Score * 0.35 + item.aiScore * 0.20 + (item.ocrHit ? 22 : 16)));
      source = 'triple';
    } else if (hasSig && hasD3) {
      // Visual Ensemble (SigLIP 2 + DINOv3 agree on both semantics and geometry!)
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
    indexedCount: sig.indexedCount || 0,
    dinov3Count: d3.indexedCount || 0,
    nameAr: ai?.nameAr || '',
    keywords: ai?.keywords || [],
    ocrText: ai?.ocrText || [],
    matches: fused.slice(0, topK),
  };
}

async function indexEngineMissing(engineName, { onProgress = () => {}, shouldStop = () => false, maxItems = 0 } = {}) {
  const { tf, processor, model } =
    engineName === 'dinov3'
      ? await getDinov3Engine((msg) => onProgress({ message: msg }))
      : await getSiglipEngine((msg) => onProgress({ message: msg }));

  const statsRes = await fetch(`/api/vectors/stats?engine=${engineName}`).then((r) => r.json());
  let indexed = statsRes.indexed || 0;
  const total = statsRes.total || 0;
  let sessionSaved = 0;
  let failed = 0;
  const label = engineName === 'dinov3' ? 'Meta DINOv3' : 'Google SigLIP 2';

  onProgress({ indexed, total, sessionSaved, message: `🚀 بدء فهرسة الصور بـ ${label}...` });

  while (!shouldStop()) {
    if (maxItems > 0 && sessionSaved >= maxItems) break;
    const batchLim = maxItems > 0 ? Math.min(10, Math.max(1, maxItems - sessionSaved)) : 10;
    const { items = [] } = await fetch(`/api/vectors/missing?engine=${engineName}&limit=${batchLim}`).then((r) => r.json());
    if (items.length === 0) break;

    const toUpload = [];
    for (const item of items) {
      if (shouldStop()) break;
      try {
        const imgRes = await fetch(item.imgUrl);
        if (!imgRes.ok) {
          failed++;
          continue;
        }
        const blob = await imgRes.blob();
        const blobUrl = URL.createObjectURL(blob);
        try {
          const rawImg = await tf.RawImage.fromURL(blobUrl);
          const inputs = await processor(rawImg);
          const outputs = await model(inputs);
          const qVec = extractEmbeddingFromOutputs(outputs);
          toUpload.push({ id: item.id, vecBase64: int8ToBase64(qVec) });
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      } catch {
        failed++;
      }

      onProgress({
        indexed: indexed + toUpload.length,
        total,
        sessionSaved: sessionSaved + toUpload.length,
        message: `🧠 [${label}] تم فهرسة ${(indexed + toUpload.length).toLocaleString('en-US')} من ${total.toLocaleString('en-US')} منتج...`,
      });
    }

    if (toUpload.length > 0) {
      const upRes = await fetch(`/api/vectors/upload?engine=${engineName}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine: engineName, items: toUpload }),
      }).then((r) => r.json());
      const saved = upRes.saved || toUpload.length;
      indexed += saved;
      sessionSaved += saved;
      cachedPacks[engineName] = null;
      onProgress({
        indexed,
        total,
        sessionSaved,
        message: `✅ [${label}] تم حفظ ${indexed.toLocaleString('en-US')} من ${total.toLocaleString('en-US')} منتج`,
      });
    } else if (failed > 25) {
      break;
    }
  }

  return { indexed, total, sessionSaved, stopped: shouldStop() };
}

export async function indexMissingProducts(opts = {}) {
  const sigRes = await indexEngineMissing('siglip2', opts);
  if (opts.shouldStop?.()) return sigRes;
  const d3Res = await indexEngineMissing('dinov3', opts);
  return {
    indexed: sigRes.indexed,
    dinov3Indexed: d3Res.indexed,
    total: sigRes.total,
    sessionSaved: sigRes.sessionSaved + d3Res.sessionSaved,
    stopped: d3Res.stopped,
  };
}

export function clearVectorCache() {
  cachedPacks.siglip2 = null;
  cachedPacks.dinov3 = null;
}
