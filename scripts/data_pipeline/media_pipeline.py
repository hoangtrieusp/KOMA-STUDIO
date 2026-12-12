import hashlib
import io
import json
import logging
import random
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import httpx
import polars as pl
from PIL import Image, ImageOps

from scripts.data_pipeline.config import (
    DATA_SEED,
    IMAGES_WEBP_DIR,
    INTERIM_DIR,
    RAW_DIR,
    TARGET_PRODUCTS,
    VIFASHION_PARQUET_URL,
    PipelineEnv,
)

LOGGER = logging.getLogger("koma.data_pipeline.media")

CATEGORIES: list[tuple[str, str, tuple[str, ...], int, int, int]] = [
    (
        "ao-thun",
        "Áo Thun",
        ("t-shirt", "t-shirts", "tshirt", "tshirts", "tee", "tees", "polo", "polos"),
        18,
        220_000,
        490_000,
    ),
    (
        "ao-so-mi",
        "Áo Sơ Mi",
        ("shirt", "shirts", "blouse", "blouses"),
        16,
        350_000,
        690_000,
    ),
    (
        "ao-khoac",
        "Áo Khoác",
        (
            "jacket",
            "jackets",
            "coat",
            "coats",
            "blazer",
            "blazers",
            "sweater",
            "sweaters",
            "hoodie",
            "hoodies",
            "sweatshirt",
            "sweatshirts",
            "cardigan",
            "cardigans",
        ),
        14,
        590_000,
        1_450_000,
    ),
    (
        "quan-dai",
        "Quần Dài & Jeans",
        (
            "jeans",
            "trouser",
            "trousers",
            "pant",
            "pants",
            "chino",
            "chinos",
            "legging",
            "leggings",
            "short",
            "shorts",
            "capri",
            "capris",
        ),
        18,
        390_000,
        890_000,
    ),
    (
        "vay-dam",
        "Váy & Đầm",
        ("dress", "dresses", "skirt", "skirts", "jumpsuit", "jumpsuits"),
        14,
        450_000,
        1_250_000,
    ),
    (
        "giay-dep",
        "Giày Dép",
        (
            "shoe",
            "shoes",
            "sneaker",
            "sneakers",
            "sandal",
            "sandals",
            "heel",
            "heels",
            "boot",
            "boots",
            "loafer",
            "loafers",
            "flat",
            "flats",
            "pump",
            "pumps",
            "wedge",
            "wedges",
        ),
        14,
        490_000,
        1_690_000,
    ),
    (
        "tui-xach",
        "Túi Xách & Balo",
        (
            "handbag",
            "handbags",
            "backpack",
            "backpacks",
            "clutch",
            "clutches",
            "wallet",
            "wallets",
            "duffel",
            "tote",
            "bag",
            "bags",
        ),
        10,
        390_000,
        1_290_000,
    ),
    (
        "phu-kien",
        "Phụ Kiện Thời Trang",
        (
            "watch",
            "watches",
            "sunglass",
            "sunglasses",
            "belt",
            "belts",
            "cap",
            "caps",
            "hat",
            "hats",
            "scarf",
            "scarves",
            "tie",
            "ties",
            "sock",
            "socks",
            "stole",
            "stoles",
        ),
        10,
        150_000,
        790_000,
    ),
]

EXCLUDED_RE = re.compile(
    r"\b(?:"
    r"bra|bras|brief|briefs|boxer|boxers|trunk|trunks|panties|panty|lingerie|innerwear|"
    r"underwear|camisole|nightdress|nightsuit|nightwear|loungewear|pyjama|pajama|deo|deos|"
    r"deodorant|perfume|fragrance|cologne|lipstick|lip|nail|mascara|eyeliner|kajal|"
    r"foundation|concealer|lotion|cream|shampoo|soap|moisturizer|sunscreen|cosmetic|"
    r"saree|sari|kurta|kurti|kurtas|kurtis|salwar|dupatta|lehenga|churidar|patiala|"
    r"sherwani|dhoti|kids|kid|boy|boys|girl|girls|infant|infants|toddler|baby|junior|"
    r"towel|bedsheet|pillow|cushion|curtain|bathrobe|swimwear|bikini|flip-flop|flip\s+flops"
    r")\b",
    re.IGNORECASE,
)

CLASSIFY_ORDER: tuple[str, ...] = (
    "phu-kien",
    "tui-xach",
    "giay-dep",
    "vay-dam",
    "ao-khoac",
    "quan-dai",
    "ao-thun",
    "ao-so-mi",
)

CATEGORY_PATTERNS: dict[str, re.Pattern[str]] = {
    slug: re.compile(
        r"\b(?:" + "|".join(re.escape(k) for k in keywords) + r")\b",
        re.IGNORECASE,
    )
    for slug, _name, keywords, _quota, _lo, _hi in CATEGORIES
}

TIERS: dict[str, tuple[int, int]] = {
    "sm": (384, 512),
    "md": (768, 1024),
    "lg": (1200, 1600),
}


def _slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return cleaned[:48] or "item"


def _classify_category(desc_en: str) -> str | None:
    if not desc_en or EXCLUDED_RE.search(desc_en):
        return None
    for slug in CLASSIFY_ORDER:
        if CATEGORY_PATTERNS[slug].search(desc_en):
            return slug
    return None


def download_vifashion_parquet() -> Path:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    target = RAW_DIR / "vifashion_kagl.parquet"
    if target.exists() and target.stat().st_size > 1_000_000:
        LOGGER.info("Using cached parquet: %s", target.name)
        return target

    with httpx.Client(timeout=120.0, follow_redirects=True) as client:
        resp = client.get(VIFASHION_PARQUET_URL)
        resp.raise_for_status()
        urls = resp.json()
        parquet_url = urls[0]
        LOGGER.info("Downloading ViFashion kagl parquet")
        with client.stream("GET", parquet_url) as stream:
            stream.raise_for_status()
            tmp = target.with_suffix(".tmp")
            with tmp.open("wb") as fh:
                for chunk in stream.iter_bytes(chunk_size=1024 * 1024):
                    fh.write(chunk)
            tmp.replace(target)
    LOGGER.info("Saved %s (%.1f MB)", target.name, target.stat().st_size / 1_048_576)
    return target


def _render_3_tiers(raw_bytes: bytes, slug: str) -> tuple[str, list[tuple[str, Path]]]:
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    hash8 = hashlib.sha256(raw_bytes).hexdigest()[:8]
    base_key = f"products/{slug}/1-{hash8}"
    out_dir = IMAGES_WEBP_DIR / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    files: list[tuple[str, Path]] = []
    for tier, size in TIERS.items():
        fitted = ImageOps.fit(img, size, method=Image.Resampling.LANCZOS)
        local_path = out_dir / f"1-{hash8}-{tier}.webp"
        fitted.save(local_path, format="WEBP", quality=82, method=4)
        files.append((f"{base_key}-{tier}.webp", local_path))
    return base_key, files


def _upload_one(
    env: PipelineEnv,
    storage_key: str,
    local_path: Path,
) -> str:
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


def build_and_upload_catalog_media(env: PipelineEnv) -> list[dict[str, Any]]:
    INTERIM_DIR.mkdir(parents=True, exist_ok=True)
    catalog_cache = INTERIM_DIR / "selected_114_products.json"
    uploaded_cache = INTERIM_DIR / "uploaded_media.json"

    parquet_path = download_vifashion_parquet()
    df = pl.read_parquet(parquet_path)
    rng = random.Random(DATA_SEED)

    buckets: dict[str, list[int]] = {c[0]: [] for c in CATEGORIES}
    descs_en = df["description_en"].to_list()
    for idx, desc in enumerate(descs_en):
        cat = _classify_category(str(desc or ""))
        if cat is not None:
            buckets[cat].append(idx)

    selected_indices: list[tuple[str, int]] = []
    used: set[int] = set()
    for slug, _name, _kw, quota, _lo, _hi in CATEGORIES:
        pool = buckets[slug]
        if len(pool) < quota:
            raise RuntimeError(f"Category {slug} has only {len(pool)} clean items, need {quota}")
        rng.shuffle(pool)
        picked = [i for i in pool if i not in used][:quota]
        for i in picked:
            used.add(i)
            selected_indices.append((slug, i))

    selected_indices = selected_indices[:TARGET_PRODUCTS]
    uploaded: set[str] = (
        set(json.loads(uploaded_cache.read_text(encoding="utf-8")))
        if uploaded_cache.exists()
        else set()
    )

    records: list[dict[str, Any]] = []
    to_upload: list[tuple[str, Path]] = []

    for seq, (cat_slug, row_idx) in enumerate(selected_indices, start=1):
        row = df.row(row_idx, named=True)
        img_field = row["image"]
        raw_bytes = img_field["bytes"] if isinstance(img_field, dict) else bytes(img_field)
        desc_vi = str(
            row.get("description_vi") or row.get("description_en") or f"Sản phẩm KOMA {seq}"
        ).strip()
        desc_en = str(row.get("description_en") or desc_vi).strip()
        is_demo_15k = seq == 1
        spu_code = "KOMA-DEMO-15K" if is_demo_15k else f"KOMA-{seq:04d}"
        slug = "koma-demo-15k" if is_demo_15k else f"{cat_slug}-{_slugify(desc_en)}-{seq:03d}"
        name = "Áo Thun Basic KOMA Demo 15K" if is_demo_15k else desc_vi[:120]
        image_key, tier_files = _render_3_tiers(raw_bytes, slug)
        for s_key, l_path in tier_files:
            if s_key not in uploaded:
                to_upload.append((s_key, l_path))
        records.append(
            {
                "seq": seq,
                "category_slug": cat_slug,
                "spu_code": spu_code,
                "slug": slug,
                "name": name,
                "description": desc_vi,
                "image_key": image_key,
                "is_demo_15k": is_demo_15k,
            }
        )

    LOGGER.info("Rendered %d products (%d webp files pending upload)", len(records), len(to_upload))
    if to_upload:
        with ThreadPoolExecutor(max_workers=5) as pool:
            futs = [pool.submit(_upload_one, env, sk, lp) for sk, lp in to_upload]
            for fut in as_completed(futs):
                uploaded.add(fut.result())
        uploaded_cache.write_text(json.dumps(sorted(uploaded)), encoding="utf-8")
        LOGGER.info("Uploaded %d webp files to %s", len(to_upload), env.storage_bucket)

    catalog_cache.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    return records
