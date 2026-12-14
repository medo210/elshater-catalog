#!/usr/bin/env python3
"""
Fast Local Visual Indexer & Searcher for Elshater Catalog (DINOv2 & DINOv3)

Usage:
  1) Install once:
     pip install -r scripts/requirements-vision.txt

  2) Fast-index all 4,000+ products with DINOv2 (100% compatible with browser search!):
     python scripts/index_images_local.py

  3) Or run with Meta DINOv3 (requires HuggingFace access token for gated DINOv3 repo):
     python scripts/index_images_local.py --model dinov3 --hf-token hf_YOUR_TOKEN --save-local dinov3_index.npz

  4) Search locally using saved DINOv3 index:
     python scripts/index_images_local.py --model dinov3 --hf-token hf_YOUR_TOKEN --search path/to/query.jpg --index-file dinov3_index.npz
"""

import argparse
import base64
import io
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
import torch
from PIL import Image
from tqdm import tqdm
from transformers import AutoImageProcessor, AutoModel

DEFAULT_SITE = "https://elshater-catalog.ammareweda1.workers.dev"

MODEL_MAP = {
    "siglip2": "google/siglip2-base-patch16-224",
    "dinov2": "facebook/dinov2-small",
    "dinov3": "facebook/dinov3-vits16-pretrain-lvd1689m",
}


def load_model(model_key: str, hf_token: str | None = None):
    model_id = MODEL_MAP.get(model_key, model_key)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"[AI] Loading {model_id} on {device.upper()}...")
    kwargs = {"token": hf_token} if hf_token else {}
    processor = AutoImageProcessor.from_pretrained(model_id, **kwargs)
    if model_key == "siglip2":
        from transformers import SiglipVisionModel
        model = SiglipVisionModel.from_pretrained(model_id, **kwargs).to(device)
    else:
        model = AutoModel.from_pretrained(model_id, **kwargs).to(device)
    model.eval()
    return processor, model, device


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


@torch.no_grad()
def embed_batch(processor, model, device: str, images: list[Image.Image]) -> np.ndarray:
    inputs = processor(images=images, return_tensors="pt").to(device)
    outputs = model(**inputs)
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


def quantize_int8(vecs: np.ndarray) -> np.ndarray:
    return np.clip(np.round(vecs * 127.0), -127, 127).astype(np.int8)


def run_index(args):
    processor, model, device = load_model(args.model, args.hf_token)
    session = requests.Session()
    session.headers.update({"User-Agent": "Elshater-Local-Indexer/1.0"})

    engine_param = "siglip2" if args.model == "siglip2" else "dinov2"
    stats = session.get(f"{args.site}/api/vectors/stats?engine={engine_param}", timeout=20).json()
    indexed = stats.get("indexed", 0)
    total = stats.get("total", 0)
    print(f"[DB] Currently indexed ({engine_param}): {indexed} / {total} active products")

    local_ids = []
    local_vecs = []
    upload_to_cloud = (args.model in ("siglip2", "dinov2")) or args.force_upload
    if args.model == "dinov3" and not args.force_upload:
        print("[Note] DINOv3 vectors differ from browser DINOv2; saving locally to", args.save_local)
        print("       (Pass --force-upload only if you want to overwrite cloud vectors.)")

    pbar = tqdm(total=max(0, total - indexed), desc=f"Indexing ({args.model})")
    empty_rounds = 0

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        while True:
            resp = session.get(
                f"{args.site}/api/vectors/missing?engine={engine_param}&limit={args.batch_size}",
                timeout=30,
            ).json()
            items = resp.get("items", [])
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

            if not valid_imgs:
                empty_rounds += 1
                if empty_rounds >= 5:
                    print("[Warn] Too many failed image downloads in a row; stopping.")
                    break
                continue
            empty_rounds = 0

            vecs = embed_batch(processor, model, device, valid_imgs)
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

    print("[Done] Indexing finished successfully!")


def run_local_search(args):
    if not os.path.exists(args.index_file):
        print(f"[Error] Index file not found: {args.index_file}")
        sys.exit(1)
    processor, model, device = load_model(args.model, args.hf_token)
    img = Image.open(args.search).convert("RGB")
    q_vec = embed_batch(processor, model, device, [img])[0]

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
    parser = argparse.ArgumentParser(description="Elshater Local DINOv2 / DINOv3 Fast Indexer")
    parser.add_argument("--site", default=DEFAULT_SITE, help="Live Cloudflare Workers URL")
    parser.add_argument("--model", choices=["siglip2", "dinov2", "dinov3"], default="siglip2", help="Vision model (default: siglip2)")
    parser.add_argument("--hf-token", default=os.environ.get("HF_TOKEN"), help="HuggingFace token (needed for DINOv3)")
    parser.add_argument("--batch-size", type=int, default=32, help="Products per batch (max 40)")
    parser.add_argument("--workers", type=int, default=8, help="Parallel image download threads")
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
