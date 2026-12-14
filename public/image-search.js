// In-browser Google SigLIP 2 (ONNX q4, 768-dim) + Cloudflare Workers AI Vision/OCR Hybrid Search Engine
// Lazy-loaded only when the user opens Image Search or runs the Visual Indexer

const SIGLIP_MODEL_ID = 'onnx-community/siglip2-base-patch16-224-ONNX';
let siglipPromise = null;
let cachedPack = null;

async function getSiglipEngine(onStatus = () => {}) {
  if (siglipPromise) return siglipPromise;
  siglipPromise = (async () => {
    onStatus('⏳ جاري تحميل نموذج Google SigLIP 2 (مرة واحدة فقط ~63MB)...');
    const tf = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/dist/transformers.min.js');
    tf.env.allowLocalModels = false;
    tf.env.useBrowserCache = true;
    tf.env.remoteHost = `${location.origin}/api/hf/`;
    if (tf.env.backends?.onnx?.wasm) {
      tf.env.backends.onnx.wasm.numThreads = 1;
    }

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

async function embedImage(imgSrc, onStatus = () => {}) {
  const { tf, processor, model } = await getSiglipEngine(onStatus);
  const rawImg = await tf.RawImage.fromURL(imgSrc);
  const inputs = await processor(rawImg);
  const outputs = await model(inputs);
  const tensor = outputs.pooler_output || outputs.last_hidden_state;
  const dims = tensor.dims;
  const vecLen = dims[dims.length - 1]; // 768 for siglip2-base-patch16-224
  const slice = tensor.data.length === vecLen ? tensor.data : tensor.data.subarray(0, vecLen);
  return l2NormalizeAndQuantize(slice);
}

async function loadVectorPack(fresh = false) {
  if (cachedPack && !fresh) return cachedPack;
  const res = await fetch(`/api/vectors/pack?engine=siglip2${fresh ? '&fresh=1' : ''}`);
  if (!res.ok) throw new Error('تعذر تحميل فهرس الصور');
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
  cachedPack = { count, ids, vecs };
  return cachedPack;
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

async function runSiglipSearch(imgSrc, topK = 40, onStatus = () => {}) {
  const pack = await loadVectorPack(false);
  if (!pack || pack.count === 0) {
    return { indexedCount: 0, matches: [] };
  }
  const queryVec = await embedImage(imgSrc, onStatus);
  const scored = new Array(pack.count);
  for (let i = 0; i < pack.count; i++) {
    scored[i] = {
      id: pack.ids[i],
      score: Math.max(0, Math.min(100, Math.round(cosineInt8(queryVec, pack.vecs[i]) * 100))),
      source: 'siglip',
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

  if (mode === 'siglip2' || mode === 'dinov2') {
    onStatus('📦 جاري فحص فهرس Google SigLIP 2...');
    const sig = await runSiglipSearch(imgSrc, topK, onStatus);
    return {
      mode: 'siglip2',
      indexedCount: sig.indexedCount,
      nameAr: '',
      keywords: [],
      ocrText: [],
      matches: sig.matches.filter((m) => m.score >= 35),
    };
  }

  // Hybrid Mode: Google SigLIP 2 (768-dim semantic visual) + Cloudflare Workers AI (Vision + OCR) + Smart Rerank!
  onStatus('⚡ جاري البحث الذكي المدمج (Google SigLIP 2 + Workers AI + OCR)...');
  const [aiResult, sigResult] = await Promise.allSettled([
    runWorkersAISearch(imgSrc, () => {}),
    runSiglipSearch(imgSrc, Math.max(topK, 50), (msg) => onStatus(msg)),
  ]);

  const ai = aiResult.status === 'fulfilled' ? aiResult.value : null;
  const sig = sigResult.status === 'fulfilled' ? sigResult.value : { indexedCount: 0, matches: [] };

  if (!ai && sig.matches.length === 0) {
    const errMsg = aiResult.status === 'rejected' ? aiResult.reason?.message : 'تعذر البحث';
    throw new Error(errMsg || 'تعذر البحث بالصورة');
  }

  const aiMatches = ai?.matches || [];
  const aiHasStrongMatches = aiMatches.some((m) => m.score >= 50);

  // Smart Multi-Signal Fusion & Off-Category Reranking
  const fusedMap = new Map();
  for (const m of sig.matches || []) {
    if (m.score < 38) continue;
    fusedMap.set(m.id, {
      id: m.id,
      sigScore: m.score,
      aiScore: 0,
      ocrHit: false,
    });
  }
  for (const m of aiMatches) {
    const cur = fusedMap.get(m.id);
    if (cur) {
      cur.aiScore = m.score;
      cur.ocrHit = !!m.ocrHit;
    } else {
      fusedMap.set(m.id, {
        id: m.id,
        sigScore: 0,
        aiScore: m.score,
        ocrHit: !!m.ocrHit,
      });
    }
  }

  const fused = [];
  for (const item of fusedMap.values()) {
    let score = 0;
    let source = 'siglip';
    if (item.sigScore > 0 && item.aiScore > 0) {
      // Matched BOTH visually (SigLIP 2) AND semantically/OCR (Workers AI) -> top priority!
      score = Math.min(99, Math.round(item.sigScore * 0.62 + item.aiScore * 0.38 + (item.ocrHit ? 20 : 14)));
      source = 'both';
    } else if (item.sigScore > 0) {
      // Visual-only match: penalize medium/weak visual matches if AI already found strong category matches
      // (prevents unrelated items on white/wooden backgrounds from crowding top results)
      score = item.sigScore >= 74 || !aiHasStrongMatches
        ? item.sigScore
        : Math.round(item.sigScore * 0.72);
      source = 'siglip';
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
    nameAr: ai?.nameAr || '',
    keywords: ai?.keywords || [],
    ocrText: ai?.ocrText || [],
    matches: fused.slice(0, topK),
  };
}

export async function indexMissingProducts({ onProgress = () => {}, shouldStop = () => false, maxItems = 0 } = {}) {
  const { tf, processor, model } = await getSiglipEngine((msg) => onProgress({ message: msg }));
  const statsRes = await fetch('/api/vectors/stats?engine=siglip2').then((r) => r.json());
  let indexed = statsRes.indexed || 0;
  const total = statsRes.total || 0;
  let sessionSaved = 0;
  let failed = 0;

  onProgress({ indexed, total, sessionSaved, message: '🚀 بدء فهرسة الصور بـ Google SigLIP 2...' });

  while (!shouldStop()) {
    if (maxItems > 0 && sessionSaved >= maxItems) break;
    const batchLim = maxItems > 0 ? Math.min(10, Math.max(1, maxItems - sessionSaved)) : 10;
    const { items = [] } = await fetch(`/api/vectors/missing?engine=siglip2&limit=${batchLim}`).then((r) => r.json());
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
          const tensor = outputs.pooler_output || outputs.last_hidden_state;
          const vecLen = tensor.dims[tensor.dims.length - 1];
          const slice = tensor.data.length === vecLen ? tensor.data : tensor.data.subarray(0, vecLen);
          const qVec = l2NormalizeAndQuantize(slice);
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
        message: `🧠 تم فهرسة ${(indexed + toUpload.length).toLocaleString('en-US')} من ${total.toLocaleString('en-US')} منتج بـ SigLIP 2...`,
      });
    }

    if (toUpload.length > 0) {
      const upRes = await fetch('/api/vectors/upload?engine=siglip2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine: 'siglip2', items: toUpload }),
      }).then((r) => r.json());
      const saved = upRes.saved || toUpload.length;
      indexed += saved;
      sessionSaved += saved;
      cachedPack = null;
      onProgress({
        indexed,
        total,
        sessionSaved,
        message: `✅ تم حفظ ${indexed.toLocaleString('en-US')} من ${total.toLocaleString('en-US')} منتج (SigLIP 2)`,
      });
    } else if (failed > 25) {
      break;
    }
  }

  return { indexed, total, sessionSaved, stopped: shouldStop() };
}

export function clearVectorCache() {
  cachedPack = null;
}
