#!/usr/bin/env python3
"""
Ultra-Fast Serverless Vision API on Modal.com (4 vCPU / Free $30/mo credit)
Runs Google SigLIP 2 (768-dim) + Meta DINOv3 (384-dim) in ~0.3s per search
and indexes 20+ products in ~3 seconds!

Deploy once:
  1) pip install modal
  2) modal setup
  3) modal deploy vision-server/modal_app.py
"""

import modal

app = modal.App("elshater-vision")

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install(
        "fastapi==0.115.6",
        "onnxruntime==1.20.1",
        "pillow==11.1.0",
        "numpy==2.1.3",
        "requests==2.32.3",
    )
    .add_local_file("vision-server/app.py", remote_path="/root/app.py", copy=True)
    .run_commands("python -c 'import app; app.download_models()'")
)


@app.function(
    image=image,
    cpu=4.0,
    memory=2048,
    scaledown_window=180,
    timeout=120,
)
@modal.asgi_app()
def fastapi_app():
    import sys

    sys.path.insert(0, "/root")
    import app as vision_app

    # Pre-warm both ONNX models once per container
    vision_app.engines.ensure_siglip()
    vision_app.engines.ensure_dinov3()
    return vision_app.app
