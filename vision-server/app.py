#!/usr/bin/env python3
"""
Lightweight FastAPI + ONNX Runtime Vision Server for Render.com (Free 512MB RAM)
Runs BOTH Google SigLIP 2 (768-dim q4) AND Meta DINOv3 (384-dim q4) in ~320MB RAM.
"""

import base64
import gc
import io
import os
import threading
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
        opts.intra_op_num_threads = max(1, min(2, os.cpu_count() or 2))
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
    def _quantize_b64(vec: np.ndarray) -> str:
        norm = float(np.linalg.norm(vec)) or 1.0
        q = np.clip(np.round((vec / norm) * 127.0), -127, 127).astype(np.int8)
        return base64.b64encode(q.tobytes()).decode("ascii")

    def embed_siglip2(self, img: Image.Image) -> str:
        self.ensure_siglip()
        im = img.resize((224, 224), Image.BILINEAR)
        arr = (np.asarray(im, dtype=np.float32) / 255.0 - 0.5) / 0.5
        pv = np.transpose(arr, (2, 0, 1))[None, ...].astype(np.float32)
        out = self.siglip_sess.run([self.siglip_out], {self.siglip_in: pv})[0]
        vec = out[0, 0] if out.ndim == 3 else out[0]
        return self._quantize_b64(vec)

    def embed_dinov3(self, img: Image.Image) -> str:
        self.ensure_dinov3()
        im = img.resize((224, 224), Image.BILINEAR)
        arr = (np.asarray(im, dtype=np.float32) / 255.0 - DINO_MEAN) / DINO_STD
        pv = np.transpose(arr, (2, 0, 1))[None, ...].astype(np.float32)
        out = self.dinov3_sess.run([self.dinov3_out], {self.dinov3_in: pv})[0]
        vec = out[0, 0] if out.ndim == 3 else out[0]
        return self._quantize_b64(vec)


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
    limit: int = 20
    siteUrl: Optional[str] = None


def decode_base64_image(raw: str) -> Image.Image:
    b64 = raw.split(",", 1)[1] if "," in raw else raw
    data = base64.b64decode(b64)
    return Image.open(io.BytesIO(data)).convert("RGB")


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
        result["siglip2"] = engines.embed_siglip2(img)
    if "dinov3" in wanted:
        result["dinov3"] = engines.embed_dinov3(img)
    gc.collect()
    return {"ok": True, "vectors": result}


@app.post("/index-missing")
def index_missing(req: IndexRequest):
    site = (req.siteUrl or SITE_URL).rstrip("/")
    limit = max(1, min(30, req.limit))
    eng_list = ["siglip2", "dinov3"] if req.engine == "both" else [req.engine]
    summary = {}

    sess = requests.Session()
    for eng in eng_list:
        if eng not in ("siglip2", "dinov3"):
            continue
        resp = sess.get(f"{site}/api/vectors/missing?engine={eng}&limit={limit}", timeout=20).json()
        items = resp.get("items", [])
        payload = []
        for it in items:
            url = it["imgUrl"]
            if url.startswith("/"):
                url = site + url
            try:
                r = sess.get(url, timeout=15)
                if r.status_code != 200:
                    continue
                img = Image.open(io.BytesIO(r.content)).convert("RGB")
                vec_b64 = engines.embed_siglip2(img) if eng == "siglip2" else engines.embed_dinov3(img)
                payload.append({"id": it["id"], "vecBase64": vec_b64})
            except Exception:
                continue
        saved = 0
        if payload:
            up = sess.post(
                f"{site}/api/vectors/upload?engine={eng}",
                json={"engine": eng, "items": payload},
                timeout=30,
            ).json()
            saved = up.get("saved", len(payload))
        summary[eng] = {"fetched": len(items), "saved": saved}
        gc.collect()

    return {"ok": True, "summary": summary}
