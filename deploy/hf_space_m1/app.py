"""HF Spaces Free Docker runtime for KOMA STUDIO M1 Multimodal Retrieval."""

from __future__ import annotations

import asyncio
import hmac
import os
import time
from contextlib import asynccontextmanager
from io import BytesIO
from typing import Annotated, Any

import numpy as np
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

Image.MAX_IMAGE_PIXELS = 4_000_000
MAX_IMAGE_BYTES = 5 * 1024 * 1024
EMBEDDING_DIM = 768
CLIP_MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32).reshape(3, 1, 1)
CLIP_STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32).reshape(3, 1, 1)

_SEM = asyncio.Semaphore(2)
_STARTED_AT = time.monotonic()
_STATE: dict[str, Any] = {
    "models_loaded": False,
    "vision_sess": None,
    "text_sess": None,
    "tokenizer": None,
    "error": None,
}


class TextEncodeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=512)


class EmbeddingResponse(BaseModel):
    embedding: list[float]
    dim: int = EMBEDDING_DIM
    normalized: bool = True
    model: str
    latency_ms: float


def _l2_normalize(vec: np.ndarray) -> list[float]:
    flat = vec.astype(np.float32).reshape(-1)
    norm = float(np.linalg.norm(flat))
    if norm <= 1e-12:
        raise HTTPException(status_code=500, detail="Zero-norm embedding output")
    return (flat / norm).tolist()


def _verify_bearer(authorization: str | None = Header(default=None)) -> None:
    expected = (os.environ.get("HF_SPACE_TOKEN") or "").strip()
    if not expected:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    provided = authorization[7:].strip()
    if not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=401, detail="Invalid Bearer token")


def _load_models_sync() -> None:
    repo_id = (os.environ.get("M1_HUB_REPO_ID") or "").strip()
    if not repo_id:
        _STATE["error"] = "M1_HUB_REPO_ID not set"
        return

    import onnxruntime as ort
    from huggingface_hub import hf_hub_download
    from tokenizers import Tokenizer

    revision = (os.environ.get("M1_HUB_REVISION") or "").strip() or None
    token = (os.environ.get("HF_TOKEN") or "").strip() or None

    vision_path = hf_hub_download(
        repo_id=repo_id,
        filename="wise_ft_a50_vision_fp32.onnx",
        revision=revision,
        token=token,
    )
    text_path = hf_hub_download(
        repo_id=repo_id,
        filename="wise_ft_a50_text_fp32.onnx",
        revision=revision,
        token=token,
    )
    tok_path = hf_hub_download(
        repo_id=repo_id,
        filename="tokenizer.json",
        revision=revision,
        token=token,
    )

    so = ort.SessionOptions()
    so.intra_op_num_threads = 2
    so.inter_op_num_threads = 1
    so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL

    _STATE["vision_sess"] = ort.InferenceSession(
        vision_path, sess_options=so, providers=["CPUExecutionProvider"]
    )
    _STATE["text_sess"] = ort.InferenceSession(
        text_path, sess_options=so, providers=["CPUExecutionProvider"]
    )
    _STATE["tokenizer"] = Tokenizer.from_file(tok_path)
    _STATE["models_loaded"] = True
    _STATE["error"] = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        await asyncio.to_thread(_load_models_sync)
    except Exception as exc:
        _STATE["models_loaded"] = False
        _STATE["error"] = str(exc)
    yield


app = FastAPI(title="KOMA M1 Encoder", version="1.0.0", lifespan=lifespan)


@app.get("/")
async def root() -> dict[str, str]:
    return {"service": "koma-m1", "status": "ok"}


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ready" if _STATE["models_loaded"] else "loading",
        "models_loaded": bool(_STATE["models_loaded"]),
        "dim": EMBEDDING_DIM,
        "uptime_s": round(time.monotonic() - _STARTED_AT, 2),
        "error": _STATE["error"],
    }


def _preprocess_image(raw: bytes) -> np.ndarray:
    with Image.open(BytesIO(raw)) as img:
        if img.format not in ("JPEG", "PNG", "WEBP"):
            raise HTTPException(status_code=415, detail="Unsupported image format")
        rgb = ImageOps.exif_transpose(img).convert("RGB")
        resized = ImageOps.fit(rgb, (224, 224), method=Image.Resampling.BICUBIC)
        arr = np.asarray(resized, dtype=np.float32) / 255.0
        chw = np.transpose(arr, (2, 0, 1))
        norm = (chw - CLIP_MEAN) / CLIP_STD
        return np.expand_dims(norm, axis=0)


@app.post(
    "/v1/encode/text", response_model=EmbeddingResponse, dependencies=[Depends(_verify_bearer)]
)
async def encode_text(payload: TextEncodeRequest) -> EmbeddingResponse:
    if not _STATE["models_loaded"]:
        raise HTTPException(status_code=503, detail="M1 text encoder not loaded")

    started = time.perf_counter()
    async with _SEM:
        tok = _STATE["tokenizer"]
        sess = _STATE["text_sess"]
        enc = tok.encode(payload.text.strip())
        ids = enc.ids[:77] + [0] * max(0, 77 - len(enc.ids))
        input_ids = np.array([ids], dtype=np.int64)
        input_name = sess.get_inputs()[0].name
        out = await asyncio.to_thread(sess.run, None, {input_name: input_ids})
        vec = _l2_normalize(out[0])

    return EmbeddingResponse(
        embedding=vec,
        model="wise_ft_a50_text_fp32",
        latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
    )


@app.post(
    "/v1/encode/image", response_model=EmbeddingResponse, dependencies=[Depends(_verify_bearer)]
)
async def encode_image(file: Annotated[UploadFile, File(...)]) -> EmbeddingResponse:
    if not _STATE["models_loaded"]:
        raise HTTPException(status_code=503, detail="M1 vision encoder not loaded")

    raw = await file.read(MAX_IMAGE_BYTES + 1)
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds 5 MB limit")
    if len(raw) == 0:
        raise HTTPException(status_code=400, detail="Empty image upload")

    started = time.perf_counter()
    async with _SEM:
        tensor = await asyncio.to_thread(_preprocess_image, raw)
        sess = _STATE["vision_sess"]
        input_name = sess.get_inputs()[0].name
        out = await asyncio.to_thread(sess.run, None, {input_name: tensor})
        vec = _l2_normalize(out[0])

    return EmbeddingResponse(
        embedding=vec,
        model="wise_ft_a50_vision_fp32",
        latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
    )
