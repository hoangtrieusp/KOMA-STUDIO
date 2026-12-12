import logging
import re
from pathlib import Path
from typing import Any

import httpx
import polars as pl

from scripts.data_pipeline.config import FASHION_REVIEWS_VN_URL, RAW_DIR

LOGGER = logging.getLogger("koma.data_pipeline.reviews")

PII_RE = re.compile(
    r"(?:\b(?:\+?84|0)[\s.-]?\d{2,3}[\s.-]?\d{3}[\s.-]?\d{3,4}\b|"
    r"\b0\d{11}\b|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|https?://|zalo|fb\.com)",
    re.IGNORECASE,
)
SPAM_RE = re.compile(
    r"(?:nhận\s+xu|lấy\s+xu|kiếm\s+xu|mang\s+tính\s+chất\s+nhận\s+xu|hình\s+ảnh\s+chỉ\s+mang\s+tính\s+chất|"
    r"video\s+chỉ\s+mang\s+tính\s+chất|shopee|lazada|tiki|sendo|tiktok|amazon|shein|temu|"
    r"\bups\b|\busps\b|walmart|dây\s+giữ\s+kính|mặt\s+nạ|(.)\1{5,})",
    re.IGNORECASE,
)
STRONG_NEG_RE = re.compile(
    r"(?:thất\s+vọng|quá\s+tệ|lừa\s+đảo|đừng\s+mua|không\s+nên\s+mua|rách|bị\s+lỗi)",
    re.IGNORECASE,
)
NEGATED_DISAPPOINT_RE = re.compile(r"không\s+thất\s+vọng", re.IGNORECASE)
STAR_LEAK_RE = re.compile(
    r"(?:\b(?:[1-5]|10)\s*sao\b|\b(?:[1-5]|10)\s*[*★⭐🌟]+|\b[1-5]\s*/\s*5\b|\b10\s*/\s*10\b|"
    r"[★⭐🌟]+|\b(?:mười|năm|bốn|ba|hai|một)\s+sao\b)",
    re.IGNORECASE,
)
COMPETITOR_BRAND_RE = re.compile(
    r"\b(?:coolmate|elise|nike|adidas|uniqlo|zara|canifa|yody|routine|ivymoda)\b",
    re.IGNORECASE,
)

CAT_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("vay_dam", re.compile(r"\b(?:váy|đầm|chân\s+váy|dress|skirt)\b", re.IGNORECASE)),
    (
        "quan",
        re.compile(r"\b(?:quần|jean|jeans|short|shorts|legging|jogger|kaki)\b", re.IGNORECASE),
    ),
    (
        "phu_kien",
        re.compile(
            r"\b(?:túi|kính|mũ|nón|thắt\s+lưng|vớ|tất|khăn|kẹp\s+tóc|dây\s+buộc)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "ao",
        re.compile(r"\b(?:áo|thun|sơ\s+mi|khoác|hoodie|sweater|cardigan|blazer)\b", re.IGNORECASE),
    ),
)
ASPECT_COLS = ("Chất liệu", "Kiểu dáng", "Kích cỡ", "Giá cả", "Dịch vụ")


def download_fashion_reviews_csv() -> Path:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    target = RAW_DIR / "fashion_reviews_vn.csv"
    if target.exists() and target.stat().st_size > 1_000_000:
        return target
    tmp_path = target.with_suffix(".csv.tmp")
    with httpx.Client(timeout=180.0, follow_redirects=True) as client:
        resp = client.get(FASHION_REVIEWS_VN_URL)
        resp.raise_for_status()
        tmp_path.write_bytes(resp.content)
    tmp_path.replace(target)
    LOGGER.info("Downloaded FashionReviews.csv (%.1f MB)", target.stat().st_size / 1_048_576)
    return target


def _safe_aspect_int(val: Any) -> int:
    if val is None:
        return 0
    try:
        v = int(float(val))
        return v if v in (0, 1, 2, 3) else 0
    except (ValueError, TypeError):
        return 0


def _derive_rating(aspects: list[int]) -> int | None:
    nonzero = [a for a in aspects if a > 0]
    if not nonzero:
        return None
    pos = sum(1 for a in nonzero if a == 3)
    neu = sum(1 for a in nonzero if a == 2)
    neg = sum(1 for a in nonzero if a == 1)
    score = (pos * 5 + neu * 3.5 + neg * 1.5) / len(nonzero)
    if neg >= 2 and pos == 0:
        return 1
    if neg >= 1 and pos == 0:
        return 2
    if score >= 4.4:
        return 5
    if score >= 3.6:
        return 4
    if score >= 2.6:
        return 3
    return 2


def _classify_review_group(text: str) -> str:
    matched = [group for group, pat in CAT_PATTERNS if pat.search(text)]
    if len(matched) == 1:
        return matched[0]
    return "generic"


def product_category_to_review_group(category_slug: str) -> str:
    if category_slug in ("ao-thun", "ao-so-mi", "ao-khoac", "do-the-thao"):
        return "ao"
    if category_slug in ("quan-dai", "quan-short"):
        return "quan"
    if category_slug == "vay-dam":
        return "vay_dam"
    if category_slug == "phu-kien":
        return "phu_kien"
    return "generic"


def sanitize_review_text(raw_text: str) -> str:
    cleaned = STAR_LEAK_RE.sub("", raw_text)
    cleaned = COMPETITOR_BRAND_RE.sub("KOMA", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" ,.-")
    return cleaned


def load_clean_vn_reviews(max_pool: int = 40_000) -> dict[str, dict[int, list[str]]]:
    path = download_fashion_reviews_csv()
    df = pl.read_csv(path, ignore_errors=True)
    groups = ("ao", "quan", "vay_dam", "phu_kien", "generic")
    buckets: dict[str, dict[int, list[str]]] = {
        g: {1: [], 2: [], 3: [], 4: [], 5: []} for g in groups
    }
    seen: set[str] = set()
    total_loaded = 0

    text_col = "Nội dung review"
    for row in df.iter_rows(named=True):
        raw_text = str(row.get(text_col) or "").strip()
        text = sanitize_review_text(raw_text)
        if len(text) < 18 or len(text) > 360:
            continue
        if PII_RE.search(text) or SPAM_RE.search(text):
            continue
        norm = text.lower()
        if norm in seen:
            continue
        aspects = [_safe_aspect_int(row.get(col)) for col in ASPECT_COLS]
        rating = _derive_rating(aspects)
        if rating is None:
            continue
        if rating >= 4 and STRONG_NEG_RE.search(text) and not NEGATED_DISAPPOINT_RE.search(text):
            continue
        seen.add(norm)
        group = _classify_review_group(text)
        buckets[group][rating].append(text)
        total_loaded += 1
        if total_loaded >= max_pool:
            break

    LOGGER.info(
        "Loaded clean category-aware VN reviews pool: %s",
        {g: sum(len(v) for v in rmap.values()) for g, rmap in buckets.items()},
    )
    return buckets
