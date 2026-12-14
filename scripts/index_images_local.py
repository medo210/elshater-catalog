#!/usr/bin/env python3
"""
Fast Local Visual Indexer & Searcher for Elshater Catalog (Google SigLIP 2 ONNX, DINOv2, DINOv3)

Default mode uses native C++ ONNX Runtime (multi-threaded CPU, zero PyTorch needed!)
with the exact same Google SigLIP 2 model (`onnx-community/siglip2-base-patch16-224-ONNX`)
used in the browser — 100% vector-compatible and super fast!

Usage:
  1) Install once (lightweight ~20MB):
     pip install onnxruntime pillow numpy requests tqdm

  2) Fast-index all products with Google SigLIP 2:
     python scripts/index_images_local.py

  3) Or run PyTorch DINOv3 locally (requires `pip install -r scripts/requirements-vision.txt`):
     python scripts/index_images_local.py --model dinov3 --hf-token hf_YOUR_TOKEN
"""

import argparse
import base64
import io
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
from PIL import Image
from tqdm import tqdm

DEFAULT_SITE = "https://elshater-catalog.ammareweda1.workers.dev"
SIGLIP2_ONNX_URL = (
    "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/main/onnx/vision_model_q4.onnx"
)
DINOV3_ONNX_GRAPH_URL = (
    "https://huggingface.co/onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX/resolve/main/onnx/model_q4.onnx"
)
DINOV3_ONNX_DATA_URL = (
    "https://huggingface.co/onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX/resolve/main/onnx/model_q4.onnx_data"
)
CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".cache")


def _download_file(url: str, dest: str, min_bytes: int, desc: str) -> str:
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        return dest
    print(f"[AI] Downloading {desc}...")
    with requests.get(url, stream=True, timeout=120) as r:
        r.raise_for_status()
        total = int(r.headers.get("Content-Length", 0))
        with open(dest + ".tmp", "wb") as f, tqdm(
            total=total, unit="B", unit_scale=True, desc=desc
        ) as bar:
            for chunk in r.iter_content(chunk_size=1024 * 256):
                if chunk:
                    f.write(chunk)
                    bar.update(len(chunk))
    os.replace(dest + ".tmp", dest)
    return dest


def download_siglip2_onnx() -> str:
    return _download_file(
        SIGLIP2_ONNX_URL,
        os.path.join(CACHE_DIR, "siglip2_vision_q4.onnx"),
        50_000_000,
        "SigLIP2 ONNX",
    )


def download_dinov3_onnx() -> str:
    d3_dir = os.path.join(CACHE_DIR, "dinov3")
    graph_path = _download_file(
        DINOV3_ONNX_GRAPH_URL,
        os.path.join(d3_dir, "model_q4.onnx"),
        100_000,
        "DINOv3 Graph",
    )
    _download_file(
        DINOV3_ONNX_DATA_URL,
        os.path.join(d3_dir, "model_q4.onnx_data"),
        10_000_000,
        "DINOv3 Weights (15MB)",
    )
    return graph_path


class Dinov3OnnxEngine:
    MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)

    def __init__(self):
        import onnxruntime as ort

        model_path = download_dinov3_onnx()
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = max(1, os.cpu_count() or 4)
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        providers = (
            ["CUDAExecutionProvider", "CPUExecutionProvider"]
            if "CUDAExecutionProvider" in ort.get_available_providers()
            else ["CPUExecutionProvider"]
        )
        print(f"[AI] Loading Meta DINOv3 ONNX on {providers[0]} ({opts.intra_op_num_threads} threads)...")
        self.sess = ort.InferenceSession(model_path, sess_options=opts, providers=providers)
        self.input_name = self.sess.get_inputs()[0].name
        out_names = [o.name for o in self.sess.get_outputs()]
        self.output_name = "pooler_output" if "pooler_output" in out_names else out_names[-1]

    def embed_batch(self, images: list[Image.Image]) -> np.ndarray:
        batch = []
        for img in images:
            im = img.resize((224, 224), Image.BILINEAR)
            arr = np.asarray(im, dtype=np.float32) / 255.0
            arr = (arr - self.MEAN) / self.STD
            arr = np.transpose(arr, (2, 0, 1))
            batch.append(arr)
        pixel_values = np.stack(batch, axis=0).astype(np.float32)
        out = self.sess.run([self.output_name], {self.input_name: pixel_values})[0]
        if out.ndim == 3:
            out = out[:, 0, :]
        norms = np.linalg.norm(out, axis=1, keepdims=True)
        norms = np.where(norms == 0, 1.0, norms)
        return out / norms


class Siglip2OnnxEngine:
    def __init__(self):
        import onnxruntime as ort

        model_path = download_siglip2_onnx()
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = max(1, os.cpu_count() or 4)
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        providers = (
            ["CUDAExecutionProvider", "CPUExecutionProvider"]
            if "CUDAExecutionProvider" in ort.get_available_providers()
            else ["CPUExecutionProvider"]
        )
        print(f"[AI] Loading SigLIP 2 ONNX on {providers[0]} ({opts.intra_op_num_threads} threads)...")
        self.sess = ort.InferenceSession(model_path, sess_options=opts, providers=providers)
        self.input_name = self.sess.get_inputs()[0].name
        out_names = [o.name for o in self.sess.get_outputs()]
        self.output_name = "pooler_output" if "pooler_output" in out_names else out_names[-1]

    def embed_batch(self, images: list[Image.Image]) -> np.ndarray:
        batch = []
        for img in images:
            im = img.resize((224, 224), Image.BILINEAR)
            arr = np.asarray(im, dtype=np.float32) / 255.0
            arr = (arr - 0.5) / 0.5
            arr = np.transpose(arr, (2, 0, 1))  # HWC -> CHW
            batch.append(arr)
        pixel_values = np.stack(batch, axis=0).astype(np.float32)
        out = self.sess.run([self.output_name], {self.input_name: pixel_values})[0]
        if out.ndim == 3:
            out = out[:, 0, :]
        norms = np.linalg.norm(out, axis=1, keepdims=True)
        norms = np.where(norms == 0, 1.0, norms)
        return out / norms


class TorchVisionEngine:
    MODEL_MAP = {
        "siglip2": "google/siglip2-base-patch16-224",
        "dinov2": "facebook/dinov2-small",
        "dinov3": "facebook/dinov3-vits16-pretrain-lvd1689m",
    }

    def __init__(self, model_key: str, hf_token: str | None = None):
        import torch
        from transformers import AutoImageProcessor, AutoModel

        self.torch = torch
        model_id = self.MODEL_MAP.get(model_key, model_key)
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        print(f"[AI] Loading {model_id} on {self.device.upper()}...")
        kwargs = {"token": hf_token} if hf_token else {}
        self.processor = AutoImageProcessor.from_pretrained(model_id, **kwargs)
        if model_key == "siglip2":
            from transformers import SiglipVisionModel
            self.model = SiglipVisionModel.from_pretrained(model_id, **kwargs).to(self.device)
        else:
            self.model = AutoModel.from_pretrained(model_id, **kwargs).to(self.device)
        self.model.eval()

    def embed_batch(self, images: list[Image.Image]) -> np.ndarray:
        with self.torch.no_grad():
            inputs = self.processor(images=images, return_tensors="pt").to(self.device)
            outputs = self.model(**inputs)
            if hasattr(outputs, "pooler_output") and outputs.pooler_output is not None:
                feats = outputs.pooler_output
            elif hasattr(outputs, "last_hidden_state"):
                feats = outputs.last_hidden_state.mean(dim=1)
            else:
                feats = outputs[0].mean(dim=1)
            feats = feats.float().cpu().numpy()
            norms = np.linalg.norm(feats, axis=1, keepdims=True)
            norms = np.where(norms == 0, 1.0, norms)
            return feats / norms


def download_image(session: requests.Session, site: str, item: dict):
    url = item["imgUrl"]
    if url.startswith("/"):
        url = site.rstrip("/") + url
    try:
        r = session.get(url, timeout=15)
        if r.status_code != 200:
            return item["id"], None
        img = Image.open(io.BytesIO(r.content)).convert("RGB")
        return item["id"], img
    except Exception:
        return item["id"], None


def quantize_int8(vecs: np.ndarray) -> np.ndarray:
    return np.clip(np.round(vecs * 127.0), -127, 127).astype(np.int8)


def create_engine(args):
    if args.model == "siglip2" and not args.use_torch:
        return Siglip2OnnxEngine()
    if args.model == "dinov3" and not args.use_torch:
        return Dinov3OnnxEngine()
    return TorchVisionEngine(args.model, args.hf_token)


def run_index(args):
    engine = create_engine(args)
    session = requests.Session()
    session.headers.update({"User-Agent": "Elshater-Local-Indexer/2.0"})

    engine_param = args.model
    stats = session.get(f"{args.site}/api/vectors/stats?engine={engine_param}", timeout=20).json()
    indexed = stats.get("indexed", 0)
    total = stats.get("total", 0)
    remaining = max(0, total - indexed)
    print(f"[DB] Currently indexed ({engine_param}): {indexed} / {total} active products (remaining: {remaining})")
    if remaining == 0:
        print("[Done] All active products are already indexed!")
        return

    local_ids = []
    local_vecs = []
    upload_to_cloud = True
    failed_ids = set()

    pbar = tqdm(total=remaining, desc=f"Indexing ({args.model})", unit="img")
    empty_rounds = 0

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        while True:
            resp = session.get(
                f"{args.site}/api/vectors/missing?engine={engine_param}&limit={args.batch_size}",
                timeout=30,
            ).json()
            items = [it for it in resp.get("items", []) if it["id"] not in failed_ids]
            if not items:
                break

            futures = [pool.submit(download_image, session, args.site, it) for it in items]
            valid_ids = []
            valid_imgs = []
            for f in futures:
                pid, img = f.result()
                if img is not None:
                    valid_ids.append(pid)
                    valid_imgs.append(img)
                else:
                    failed_ids.add(pid)

            if not valid_imgs:
                empty_rounds += 1
                if empty_rounds >= 5:
                    print("[Warn] Too many failed image downloads in a row; stopping.")
                    break
                continue
            empty_rounds = 0

            vecs = engine.embed_batch(valid_imgs)
            q_vecs = quantize_int8(vecs)

            if upload_to_cloud:
                payload = [
                    {
                        "id": pid,
                        "vecBase64": base64.b64encode(q_vecs[i].tobytes()).decode("ascii"),
                    }
                    for i, pid in enumerate(valid_ids)
                ]
                up = session.post(
                    f"{args.site}/api/vectors/upload?engine={engine_param}",
                    json={"engine": engine_param, "items": payload},
                    timeout=30,
                ).json()
                saved = up.get("saved", len(payload))
                pbar.update(saved)
            else:
                local_ids.extend(valid_ids)
                local_vecs.append(q_vecs)
                pbar.update(len(valid_ids))

            if args.limit and pbar.n >= args.limit:
                break

    pbar.close()

    if local_ids and args.save_local:
        all_vecs = np.concatenate(local_vecs, axis=0)
        np.savez_compressed(args.save_local, ids=np.array(local_ids), vecs=all_vecs)
        print(f"[Saved] Local {args.model} index saved to {args.save_local} ({len(local_ids)} items)")

    final_stats = session.get(f"{args.site}/api/vectors/stats?engine={engine_param}", timeout=20).json()
    print(f"[Done] Indexed: {final_stats.get('indexed', '?')} / {final_stats.get('total', '?')} ({engine_param})!")


def run_local_search(args):
    if not os.path.exists(args.index_file):
        print(f"[Error] Index file not found: {args.index_file}")
        sys.exit(1)
    engine = create_engine(args)
    img = Image.open(args.search).convert("RGB")
    q_vec = engine.embed_batch([img])[0]

    data = np.load(args.index_file, allow_pickle=True)
    ids = data["ids"]
    vecs = data["vecs"].astype(np.float32)
    norms = np.linalg.norm(vecs, axis=1, keepdims=True)
    vecs = vecs / np.where(norms == 0, 1.0, norms)
    scores = vecs @ q_vec
    top_idx = np.argsort(-scores)[: args.top_k]

    top_ids = [str(ids[i]) for i in top_idx]
    prod_res = requests.post(
        f"{args.site}/api/products/by-ids",
        json={"ids": top_ids},
        timeout=20,
    ).json()
    by_id = {p["id"]: p for p in prod_res.get("products", [])}

    print(f"\nTop {len(top_idx)} matches ({args.model}):")
    for rank, idx in enumerate(top_idx, 1):
        pid = str(ids[idx])
        pct = int(round(float(scores[idx]) * 100))
        p = by_id.get(pid, {})
        print(f"  {rank:2d}. [{pct:2d}%] {p.get('title', pid)} — {p.get('price', '?')} EGP | {p.get('telegramUrl', '')}")


def main():
    parser = argparse.ArgumentParser(description="Elshater Local SigLIP 2 / DINOv2 / DINOv3 Fast Indexer")
    parser.add_argument("--site", default=DEFAULT_SITE, help="Live Cloudflare Workers URL")
    parser.add_argument("--model", choices=["siglip2", "dinov2", "dinov3"], default="siglip2", help="Vision model")
    parser.add_argument("--use-torch", action="store_true", help="Force PyTorch backend instead of fast ONNX")
    parser.add_argument("--hf-token", default=os.environ.get("HF_TOKEN"), help="HuggingFace token (needed for DINOv3)")
    parser.add_argument("--batch-size", type=int, default=24, help="Products per batch (max 40)")
    parser.add_argument("--workers", type=int, default=12, help="Parallel image download threads")
    parser.add_argument("--limit", type=int, default=0, help="Max products to index (0 = all)")
    parser.add_argument("--save-local", default="dinov3_index.npz", help="Local .npz file path for DINOv3")
    parser.add_argument("--force-upload", action="store_true", help="Force uploading DINOv3 vectors to cloud")
    parser.add_argument("--search", help="Path to a query image for local search")
    parser.add_argument("--index-file", default="dinov3_index.npz", help="Local .npz index file for --search")
    parser.add_argument("--top-k", type=int, default=15, help="Number of results for --search")
    args = parser.parse_args()

    if args.search:
        run_local_search(args)
    else:
        run_index(args)


if __name__ == "__main__":
    main()
