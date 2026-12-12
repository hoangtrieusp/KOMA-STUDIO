import hashlib
import io
import json
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from PIL import Image, ImageOps

from scripts.data_pipeline.adapters.hm_adapter import HMHybridAdapter
from scripts.data_pipeline.config import (
    IMAGES_RAW_DIR,
    IMAGES_WEBP_DIR,
    INTERIM_DIR,
    PipelineEnv,
)

LOGGER = logging.getLogger("koma.data_pipeline.media")

TIERS: dict[str, tuple[int, int]] = {
    "sm": (384, 512),
    "md": (768, 1024),
    "lg": (1200, 1600),
}


def _median_corner_bg(img: Image.Image) -> tuple[int, int, int]:
    arr = np.asarray(img.convert("RGB"), dtype=np.uint8)
    h, w, _ = arr.shape
    patch = max(4, min(16, h // 20, w // 20))
    corners = np.concatenate(
        [
            arr[:patch, :patch].reshape(-1, 3),
            arr[:patch, -patch:].reshape(-1, 3),
            arr[-patch:, :patch].reshape(-1, 3),
            arr[-patch:, -patch:].reshape(-1, 3),
        ],
        axis=0,
    )
    med = np.median(corners, axis=0)
    return (int(med[0]), int(med[1]), int(med[2]))


def _render_3_tiers_padded(
    raw_bytes: bytes,
    slug: str,
    idx: int,
) -> tuple[str, list[tuple[str, Path]]]:
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw_bytes))).convert("RGB")
    bg_color = _median_corner_bg(img)
    hash8 = hashlib.sha256(raw_bytes).hexdigest()[:8]
    base_key = f"products/{slug}/{idx}-{hash8}"
    out_dir = IMAGES_WEBP_DIR / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    files: list[tuple[str, Path]] = []
    for tier, size in TIERS.items():
        local_path = out_dir / f"{idx}-{hash8}-{tier}.webp"
        if not local_path.exists() or local_path.stat().st_size < 500:
            padded = ImageOps.pad(
                img,
                size,
                method=Image.Resampling.LANCZOS,
                color=bg_color,
                centering=(0.5, 0.5),
            )
            padded.save(local_path, format="WEBP", quality=78, method=2)
        files.append((f"{base_key}-{tier}.webp", local_path))
    return base_key, files


class _RateLimitGate:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cooldown_until = 0.0

    def wait_if_needed(self) -> None:
        while True:
            with self._lock:
                remaining = self._cooldown_until - time.monotonic()
            if remaining <= 0:
                return
            time.sleep(min(remaining, 5.0))

    def set_cooldown(self, seconds: float) -> None:
        target = time.monotonic() + max(1.0, seconds)
        with self._lock:
            if target > self._cooldown_until:
                self._cooldown_until = target
                LOGGER.info("HF rate-limit cooldown active for %.1fs", seconds)


def _download_hm_image(
    client: httpx.Client,
    gate: _RateLimitGate,
    article_id: str,
    hf_url: str,
) -> tuple[str, bytes | None]:
    IMAGES_RAW_DIR.mkdir(parents=True, exist_ok=True)
    local_jpg = IMAGES_RAW_DIR / f"{article_id}.jpg"
    if local_jpg.exists() and local_jpg.stat().st_size > 2000:
        return article_id, local_jpg.read_bytes()

    for attempt in range(6):
        gate.wait_if_needed()
        try:
            r = client.get(hf_url)
            if r.status_code == 200 and len(r.content) > 2000:
                local_jpg.write_bytes(r.content)
                return article_id, r.content
            if r.status_code in (403, 404):
                return article_id, None
            if r.status_code == 429:
                retry_after = float(r.headers.get("Retry-After", 30.0)) + 2.0
                gate.set_cooldown(retry_after)
                continue
            time.sleep(1.0 * (2 ** min(attempt, 3)))
        except httpx.HTTPError:
            if attempt == 5:
                return article_id, None
            time.sleep(1.0 * (2 ** min(attempt, 3)))
    return article_id, None


def _list_storage_prefix(
    client: httpx.Client,
    env: PipelineEnv,
    prefix: str,
) -> list[dict[str, Any]]:
    url = f"{env.supabase_url}/storage/v1/object/list/{env.storage_bucket}"
    headers = {
        "Authorization": f"Bearer {env.service_role_key}",
        "apikey": env.service_role_key,
        "Content-Type": "application/json",
    }
    items: list[dict[str, Any]] = []
    offset = 0
    while True:
        resp = client.post(
            url,
            headers=headers,
            json={"prefix": prefix, "limit": 500, "offset": offset},
        )
        if resp.status_code != 200:
            break
        batch = resp.json()
        if not batch:
            break
        items.extend(batch)
        if len(batch) < 500:
            break
        offset += 500
    return items


def purge_storage_bucket(env: PipelineEnv) -> int:
    all_keys: list[str] = []
    with httpx.Client(timeout=30.0) as client:
        top = _list_storage_prefix(client, env, "products")
        for entry in top:
            name = entry.get("name", "")
            if not name:
                continue
            if entry.get("id") is None:
                sub_items = _list_storage_prefix(client, env, f"products/{name}")
                for sub in sub_items:
                    if sub.get("name"):
                        all_keys.append(f"products/{name}/{sub['name']}")
            else:
                all_keys.append(f"products/{name}")

        if not all_keys:
            LOGGER.info("Storage bucket %s/products is already empty", env.storage_bucket)
            return 0

        del_url = f"{env.supabase_url}/storage/v1/object/{env.storage_bucket}"
        headers = {
            "Authorization": f"Bearer {env.service_role_key}",
            "apikey": env.service_role_key,
            "Content-Type": "application/json",
        }
        deleted = 0
        for i in range(0, len(all_keys), 100):
            chunk = all_keys[i : i + 100]
            resp = client.request("DELETE", del_url, headers=headers, json={"prefixes": chunk})
            if resp.status_code in (200, 204):
                deleted += len(chunk)
            else:
                LOGGER.warning("Delete chunk warning %s: %s", resp.status_code, resp.text[:160])
    LOGGER.info("Purged %d legacy objects from %s", deleted, env.storage_bucket)
    return deleted


def _upload_one(env: PipelineEnv, storage_key: str, local_path: Path) -> str:
    url = f"{env.supabase_url}/storage/v1/object/{env.storage_bucket}/{storage_key}"
    headers = {
        "Authorization": f"Bearer {env.service_role_key}",
        "apikey": env.service_role_key,
        "Content-Type": "image/webp",
        "cache-control": "31536000",
        "x-upsert": "true",
    }
    payload = local_path.read_bytes()
    for attempt in range(4):
        try:
            with httpx.Client(timeout=30.0) as client:
                r = client.post(url, headers=headers, content=payload)
                if r.status_code in (200, 201):
                    return storage_key
                if r.status_code == 429 or r.status_code >= 500:
                    time.sleep(0.8 * (2**attempt))
                    continue
                raise RuntimeError(f"Storage upload failed {r.status_code}: {r.text[:200]}")
        except httpx.HTTPError:
            if attempt == 3:
                raise
            time.sleep(0.8 * (2**attempt))
    raise RuntimeError(f"Exhausted retries uploading {storage_key}")


def build_and_upload_catalog_media(
    env: PipelineEnv,
    purge_legacy: bool = True,
) -> tuple[list[dict[str, Any]], str]:
    INTERIM_DIR.mkdir(parents=True, exist_ok=True)
    catalog_cache = INTERIM_DIR / "c2_catalog_media.json"
    uploaded_cache = INTERIM_DIR / "uploaded_media_c2.json"

    adapter = HMHybridAdapter()
    catalog, sampled_tx_path = adapter.extract_catalog_and_transactions()

    # Download all real H&M swatch JPGs concurrently
    jobs: list[tuple[str, str]] = []
    for prod in catalog:
        for sw in prod.swatches:
            jobs.append((sw.article_id, sw.image_url))

    raw_images: dict[str, bytes] = {}
    gate = _RateLimitGate()
    limits = httpx.Limits(max_connections=8, max_keepalive_connections=6)
    with (
        httpx.Client(timeout=30.0, follow_redirects=True, limits=limits) as dl_client,
        ThreadPoolExecutor(max_workers=4) as pool,
    ):
        futs = [pool.submit(_download_hm_image, dl_client, gate, aid, url) for aid, url in jobs]
        done = 0
        for fut in as_completed(futs):
            aid, data = fut.result()
            done += 1
            if data is not None:
                raw_images[aid] = data
            if done % 100 == 0 or done == len(jobs):
                LOGGER.info("Image fetch progress: %d/%d (%d ok)", done, len(jobs), len(raw_images))
    LOGGER.info("Downloaded %d/%d real H&M swatch images", len(raw_images), len(jobs))

    if purge_legacy and not uploaded_cache.exists():
        purge_storage_bucket(env)

    uploaded: set[str] = (
        set(json.loads(uploaded_cache.read_text(encoding="utf-8")))
        if uploaded_cache.exists()
        else set()
    )

    if not raw_images:
        raise RuntimeError("No real H&M swatch images downloaded")
    records: list[dict[str, Any]] = []
    to_upload: list[tuple[str, Path]] = []
    fallback_bytes = raw_images[min(raw_images)]

    for prod in catalog:
        prod_dict = asdict(prod)
        available_swatches = [sw for sw in prod.swatches if sw.article_id in raw_images]
        if not available_swatches:
            available_swatches = prod.swatches[:1]
        swatch_records: list[dict[str, Any]] = []
        for idx, sw in enumerate(available_swatches, start=1):
            img_bytes = raw_images.get(sw.article_id, fallback_bytes)
            image_key, tier_files = _render_3_tiers_padded(img_bytes, prod.slug, idx)
            for s_key, l_path in tier_files:
                if s_key not in uploaded:
                    to_upload.append((s_key, l_path))
            swatch_records.append(
                {
                    "article_id": sw.article_id,
                    "color_en": sw.color_en,
                    "color_vi": sw.color_vi,
                    "tx_share": sw.tx_share,
                    "is_primary": len(swatch_records) == 0,
                    "image_key": image_key,
                    "image_role": "studio_primary" if len(swatch_records) == 0 else "color_swatch",
                    "sort_order": len(swatch_records),
                }
            )
        prod_dict["swatches"] = swatch_records
        prod_dict["image_key"] = swatch_records[0]["image_key"]
        records.append(prod_dict)

    LOGGER.info(
        "Rendered %d products (%d swatches, %d webp files pending upload)",
        len(records),
        sum(len(r["swatches"]) for r in records),
        len(to_upload),
    )

    if to_upload:
        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = [pool.submit(_upload_one, env, sk, lp) for sk, lp in to_upload]
            done = 0
            for fut in as_completed(futs):
                uploaded.add(fut.result())
                done += 1
                if done % 200 == 0 or done == len(to_upload):
                    LOGGER.info("Uploaded %d/%d webp files", done, len(to_upload))
        uploaded_cache.write_text(json.dumps(sorted(uploaded)), encoding="utf-8")

    catalog_cache.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    return records, sampled_tx_path
