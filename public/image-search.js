// In-browser DINOv2 (ONNX) Visual Product Search Engine
// Lazy-loaded only when the user opens Image Search or runs the Visual Indexer

const MODEL_ID = 'Xenova/dinov2-small';
let extractorPromise = null;
let cachedPack = null;

async function getExtractor(onStatus = () => {}) {
  if (extractorPromise) return extractorPromise;
  extractorPromise = (async () => {
    onStatus('⏳ جاري تحميل نموذج الذكاء الاصطناعي DINOv2 (مرة واحدة فقط ~22MB)...');
    const tf = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/dist/transformers.min.js');
    tf.env.allowLocalModels = false;
    tf.env.useBrowserCache = true;
    tf.env.remoteHost = `${location.origin}/api/hf/`;
    if (tf.env.backends?.onnx?.wasm) {
      tf.env.backends.onnx.wasm.numThreads = 1;
    }

    const extractor = await tf.pipeline('image-feature-extraction', MODEL_ID, {
      dtype: 'q8',
      progress_callback: (p) => {
        if (p && p.status === 'progress' && typeof p.progress === 'number') {
          onStatus(`⏳ جاري تحميل نموذج DINOv2 (${Math.round(p.progress)}%)...`);
        }
      },
    });
    return extractor;
  })().catch((err) => {
    extractorPromise = null;
    throw err;
  });
  return extractorPromise;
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
  const extractor = await getExtractor(onStatus);
  const output = await extractor(imgSrc, { pooling: 'mean', normalize: true });
  // Extract first embedding vector (384 dims for dinov2-small)
  const dims = output.dims;
  const data = output.data;
  const vecLen = dims[dims.length - 1];
  const slice = data.length === vecLen ? data : data.subarray(0, vecLen);
  return l2NormalizeAndQuantize(slice);
}

async function loadVectorPack(fresh = false) {
  if (cachedPack && !fresh) return cachedPack;
  const res = await fetch(`/api/vectors/pack${fresh ? '?fresh=1' : ''}`);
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

export async function searchByImage(imgSrc, topK = 30, onStatus = () => {}) {
  onStatus('📦 جاري فحص فهرس الصور...');
  const pack = await loadVectorPack(false);
  if (!pack || pack.count === 0) {
    return { indexedCount: 0, matches: [] };
  }

  onStatus('🧠 جاري تحليل الصورة بـ DINOv2...');
  const queryVec = await embedImage(imgSrc, onStatus);

  onStatus(`🔍 جاري مقارنة الصورة مع ${pack.count.toLocaleString('en-US')} منتج...`);
  const scored = new Array(pack.count);
  for (let i = 0; i < pack.count; i++) {
    scored[i] = {
      id: pack.ids[i],
      score: Math.max(0, Math.min(100, Math.round(cosineInt8(queryVec, pack.vecs[i]) * 100))),
    };
  }
  scored.sort((a, b) => b.score - a.score);
  return {
    indexedCount: pack.count,
    matches: scored.slice(0, topK),
  };
}

export async function indexMissingProducts({ onProgress = () => {}, shouldStop = () => false } = {}) {
  const extractor = await getExtractor((msg) => onProgress({ message: msg }));
  const statsRes = await fetch('/api/vectors/stats').then((r) => r.json());
  let indexed = statsRes.indexed || 0;
  const total = statsRes.total || 0;
  let sessionSaved = 0;
  let failed = 0;

  onProgress({ indexed, total, sessionSaved, message: '🚀 بدء فهرسة الصور بـ DINOv2...' });

  while (!shouldStop()) {
    const { items = [] } = await fetch('/api/vectors/missing?limit=10').then((r) => r.json());
    if (items.length === 0) break;

    const toUpload = [];
    for (const item of items) {
      if (shouldStop()) break;
      try {
        // Fetch image as blob URL so CORS/redirect issues never happen
        const imgRes = await fetch(item.imgUrl);
        if (!imgRes.ok) {
          failed++;
          continue;
        }
        const blob = await imgRes.blob();
        const blobUrl = URL.createObjectURL(blob);
        try {
          const output = await extractor(blobUrl, { pooling: 'mean', normalize: true });
          const vecLen = output.dims[output.dims.length - 1];
          const slice = output.data.length === vecLen ? output.data : output.data.subarray(0, vecLen);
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
        message: `🧠 تم فهرسة ${(indexed + toUpload.length).toLocaleString('en-US')} من ${total.toLocaleString('en-US')} منتج...`,
      });
    }

    if (toUpload.length > 0) {
      const upRes = await fetch('/api/vectors/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: toUpload }),
      }).then((r) => r.json());
      const saved = upRes.saved || toUpload.length;
      indexed += saved;
      sessionSaved += saved;
      cachedPack = null; // invalidate local pack cache
      onProgress({
        indexed,
        total,
        sessionSaved,
        message: `✅ تم حفظ ${indexed.toLocaleString('en-US')} من ${total.toLocaleString('en-US')} منتج`,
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
