#!/usr/bin/env python3
"""
FastAPI + ONNX Runtime Vision Server for Render.com (Free 512MB RAM)
Optimized with parallel image fetching & batched ONNX inference (~2x faster).
Runs BOTH Google SigLIP 2 (768-dim q4) AND Meta DINOv3 (384-dim q4).
"""

import base64
import gc
import io
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

import numpy as np
import onnxruntime as ort
import requests
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel

MODEL_DIR = os.environ.get("MODEL_DIR", "/app/models")
SITE_URL = os.environ.get("SITE_URL", "https://elshater-catalog.ammareweda1.workers.dev").rstrip("/")

SIGLIP2_URL = (
    "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/main/onnx/vision_model_q4.onnx"
)
DINOV3_GRAPH_URL = (
    "https://huggingface.co/onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX/resolve/main/onnx/model_q4.onnx"
)
DINOV3_DATA_URL = (
    "https://huggingface.co/onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX/resolve/main/onnx/model_q4.onnx_data"
)

DINO_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
DINO_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def _download(url: str, dest: str, min_bytes: int):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        return dest
    print(f"[Model] Downloading {os.path.basename(dest)}...")
    with requests.get(url, stream=True, timeout=180) as r:
        r.raise_for_status()
        with open(dest + ".tmp", "wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 256):
                if chunk:
                    f.write(chunk)
    os.replace(dest + ".tmp", dest)
    return dest


def download_models():
    _download(SIGLIP2_URL, os.path.join(MODEL_DIR, "siglip2_vision_q4.onnx"), 50_000_000)
    _download(DINOV3_GRAPH_URL, os.path.join(MODEL_DIR, "dinov3", "model_q4.onnx"), 100_000)
    _download(DINOV3_DATA_URL, os.path.join(MODEL_DIR, "dinov3", "model_q4.onnx_data"), 10_000_000)
    print("[Model] All ONNX models ready.")


class VisionEngines:
    def __init__(self):
        self._lock = threading.Lock()
        self.siglip_sess = None
        self.siglip_in = None
        self.siglip_out = None
        self.dinov3_sess = None
        self.dinov3_in = None
        self.dinov3_out = None

    def _make_opts(self):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = max(1, min(4, os.cpu_count() or 2))
        opts.inter_op_num_threads = 1
        opts.enable_mem_pattern = False
        opts.enable_cpu_mem_arena = False
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
        return opts

    def ensure_siglip(self):
        if self.siglip_sess is not None:
            return
        with self._lock:
            if self.siglip_sess is not None:
                return
            path = _download(SIGLIP2_URL, os.path.join(MODEL_DIR, "siglip2_vision_q4.onnx"), 50_000_000)
            self.siglip_sess = ort.InferenceSession(path, sess_options=self._make_opts(), providers=["CPUExecutionProvider"])
            self.siglip_in = self.siglip_sess.get_inputs()[0].name
            outs = [o.name for o in self.siglip_sess.get_outputs()]
            self.siglip_out = "pooler_output" if "pooler_output" in outs else outs[-1]

    def ensure_dinov3(self):
        if self.dinov3_sess is not None:
            return
        with self._lock:
            if self.dinov3_sess is not None:
                return
            g = _download(DINOV3_GRAPH_URL, os.path.join(MODEL_DIR, "dinov3", "model_q4.onnx"), 100_000)
            _download(DINOV3_DATA_URL, os.path.join(MODEL_DIR, "dinov3", "model_q4.onnx_data"), 10_000_000)
            self.dinov3_sess = ort.InferenceSession(g, sess_options=self._make_opts(), providers=["CPUExecutionProvider"])
            self.dinov3_in = self.dinov3_sess.get_inputs()[0].name
            outs = [o.name for o in self.dinov3_sess.get_outputs()]
            self.dinov3_out = "pooler_output" if "pooler_output" in outs else outs[-1]

    @staticmethod
    def _quantize_b64_batch(vecs: np.ndarray) -> list[str]:
        norms = np.linalg.norm(vecs, axis=1, keepdims=True)
        norms = np.where(norms == 0, 1.0, norms)
        q = np.clip(np.round((vecs / norms) * 127.0), -127, 127).astype(np.int8)
        return [base64.b64encode(q[i].tobytes()).decode("ascii") for i in range(len(q))]

    def embed_siglip2_batch(self, imgs: list[Image.Image]) -> list[str]:
        if not imgs:
            return []
        self.ensure_siglip()
        batch = []
        for img in imgs:
            im = img.resize((224, 224), Image.BILINEAR)
            arr = (np.asarray(im, dtype=np.float32) / 255.0 - 0.5) / 0.5
            batch.append(np.transpose(arr, (2, 0, 1)))
        pv = np.stack(batch, axis=0).astype(np.float32)
        out = self.siglip_sess.run([self.siglip_out], {self.siglip_in: pv})[0]
        vecs = out[:, 0, :] if out.ndim == 3 else out
        return self._quantize_b64_batch(vecs)

    def embed_dinov3_batch(self, imgs: list[Image.Image]) -> list[str]:
        if not imgs:
            return []
        self.ensure_dinov3()
        batch = []
        for img in imgs:
            im = img.resize((224, 224), Image.BILINEAR)
            arr = (np.asarray(im, dtype=np.float32) / 255.0 - DINO_MEAN) / DINO_STD
            batch.append(np.transpose(arr, (2, 0, 1)))
        pv = np.stack(batch, axis=0).astype(np.float32)
        out = self.dinov3_sess.run([self.dinov3_out], {self.dinov3_in: pv})[0]
        vecs = out[:, 0, :] if out.ndim == 3 else out
        return self._quantize_b64_batch(vecs)


engines = VisionEngines()
app = FastAPI(title="Elshater Vision API (SigLIP 2 + DINOv3)")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class EmbedRequest(BaseModel):
    imageBase64: str
    engines: list[str] = ["siglip2", "dinov3"]


class IndexRequest(BaseModel):
    engine: str = "both"  # "siglip2" | "dinov3" | "both"
    limit: int = 4
    siteUrl: Optional[str] = None


def decode_base64_image(raw: str) -> Image.Image:
    b64 = raw.split(",", 1)[1] if "," in raw else raw
    data = base64.b64decode(b64)
    return Image.open(io.BytesIO(data)).convert("RGB")


def fetch_pil_image(sess: requests.Session, site: str, item: dict):
    url = item["imgUrl"]
    if url.startswith("/"):
        url = site + url
    try:
        r = sess.get(url, timeout=15)
        if r.status_code != 200:
            return item["id"], None
        return item["id"], Image.open(io.BytesIO(r.content)).convert("RGB")
    except Exception:
        return item["id"], None


@app.get("/")
@app.get("/health")
def health():
    return {
        "ok": True,
        "service": "elshater-vision",
        "models": ["google/siglip2-base-patch16-224", "facebook/dinov3-vits16-pretrain-lvd1689m"],
    }


@app.post("/embed")
def embed(req: EmbedRequest):
    try:
        img = decode_base64_image(req.imageBase64)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image: {e}")

    wanted = {e.lower() for e in (req.engines or ["siglip2", "dinov3"])}
    result = {}
    if "siglip2" in wanted:
        result["siglip2"] = engines.embed_siglip2_batch([img])[0]
    if "dinov3" in wanted:
        result["dinov3"] = engines.embed_dinov3_batch([img])[0]
    gc.collect()
    return {"ok": True, "vectors": result}


@app.post("/index-missing")
def index_missing(req: IndexRequest):
    site = (req.siteUrl or SITE_URL).rstrip("/")
    limit = max(1, min(30, req.limit))
    eng_list = ["siglip2", "dinov3"] if req.engine == "both" else [req.engine]
    summary = {}
    img_cache: dict[str, Optional[Image.Image]] = {}

    sess = requests.Session()
    with ThreadPoolExecutor(max_workers=6) as pool:
        for eng in eng_list:
            if eng not in ("siglip2", "dinov3"):
                continue
            resp = sess.get(f"{site}/api/vectors/missing?engine={eng}&limit={limit}", timeout=20).json()
            items = resp.get("items", [])

            # Download only images not already fetched in this request (saves 50% bandwidth!)
            to_fetch = [it for it in items if it["id"] not in img_cache]
            if to_fetch:
                for pid, im in pool.map(lambda it: fetch_pil_image(sess, site, it), to_fetch):
                    img_cache[pid] = im

            valid_ids = []
            valid_imgs = []
            for it in items:
                im = img_cache.get(it["id"])
                if im is not None:
                    valid_ids.append(it["id"])
                    valid_imgs.append(im)

            saved = 0
            if valid_imgs:
                b64_list = (
                    engines.embed_siglip2_batch(valid_imgs)
                    if eng == "siglip2"
                    else engines.embed_dinov3_batch(valid_imgs)
                )
                payload = [{"id": pid, "vecBase64": vec} for pid, vec in zip(valid_ids, b64_list)]
                up = sess.post(
                    f"{site}/api/vectors/upload?engine={eng}",
                    json={"engine": eng, "items": payload},
                    timeout=30,
                ).json()
                saved = up.get("saved", len(payload))

            summary[eng] = {"fetched": len(items), "saved": saved}
            gc.collect()

    return {"ok": True, "summary": summary}
