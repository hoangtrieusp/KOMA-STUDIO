import hashlib
import logging
import os
import random
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[2]
ARTIFACTS_DIR = ROOT / "local_artifacts"
RAW_DIR = ARTIFACTS_DIR / "raw"
INTERIM_DIR = ARTIFACTS_DIR / "interim"
PROCESSED_DIR = ARTIFACTS_DIR / "processed"
IMAGES_RAW_DIR = ARTIFACTS_DIR / "images_raw"
IMAGES_WEBP_DIR = ARTIFACTS_DIR / "images_webp"
REPORTS_DIR = ARTIFACTS_DIR / "reports"
GOLDEN_FIXTURE_PATH = ROOT / "tests" / "fixtures" / "data" / "golden_sample.json"
HM_BASELINE_FIXTURE_PATH = ROOT / "tests" / "fixtures" / "data" / "hm_real_baseline.json"

DATA_SEED = 42


def resolve_window_end_date() -> date:
    """Resolve data window end date (supports KOMA_DATA_WINDOW_END=today or YYYY-MM-DD)."""
    raw = (os.environ.get("KOMA_DATA_WINDOW_END") or "").strip().lower()
    if raw == "today":
        return datetime.now(UTC).date()
    if raw:
        try:
            return date.fromisoformat(raw)
        except ValueError:
            pass
    return date(2026, 12, 11)


WINDOW_END_DATE = resolve_window_end_date()
WINDOW_DAYS = 540
WINDOW_START_DATE = WINDOW_END_DATE - timedelta(days=WINDOW_DAYS - 1)
TARGET_PRODUCTS = 300
MIN_VARIANTS = 900
MAX_VARIANTS = 2000
TARGET_REAL_ORDERS = 50_000
STORAGE_BUCKET = "koma-products"
LICENSE_TIER_DEFAULT = "NC_DEMO"
SOURCE_ADAPTER_DEFAULT = "hm_hybrid_c2"

HM_HF_BASE = "https://huggingface.co/datasets/einrafh/hnm-fashion-recommendations-data/resolve/main"
HM_ARTICLES_URL = f"{HM_HF_BASE}/data/processed/articles.parquet"
HM_TRANSACTIONS_URL = f"{HM_HF_BASE}/data/processed/transactions_train.parquet"
HM_IMAGE_URL_TEMPLATE = f"{HM_HF_BASE}/data/raw/images/{{prefix}}/{{aid}}.jpg"
FASHION_REVIEWS_VN_URL = (
    "https://huggingface.co/datasets/vinhit220304/FashionReviews/resolve/main/FashionReviews.csv"
)


@dataclass(frozen=True)
class PipelineEnv:
    dsn_session: str
    supabase_url: str
    service_role_key: str
    storage_bucket: str
    pii_hmac_key: str
    ip_hmac_key: str


def setup_logging() -> logging.Logger:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    return logging.getLogger("koma.data_pipeline")


def load_env() -> PipelineEnv:
    vals = dotenv_values(ROOT / "scripts" / ".env")

    def _get(k: str, default: str = "") -> str:
        return (os.environ.get(k) or vals.get(k) or default).strip()

    dsn = _get("DATABASE_URL_SESSION")
    url = _get("SUPABASE_URL").rstrip("/")
    key = _get("SUPABASE_SERVICE_ROLE_KEY")
    pii = _get("PII_HMAC_KEY")
    ipk = _get("IP_HMAC_KEY")
    if not all([dsn, url, key, pii, ipk]):
        raise RuntimeError("Missing required Pre-Data variables in scripts/.env")
    return PipelineEnv(
        dsn_session=dsn,
        supabase_url=url,
        service_role_key=key,
        storage_bucket=_get("SUPABASE_STORAGE_BUCKET", STORAGE_BUCKET),
        pii_hmac_key=pii,
        ip_hmac_key=ipk,
    )


def uuidv7_deterministic(dt: datetime, rng: random.Random) -> str:
    ts_ms = int(dt.astimezone(UTC).timestamp() * 1000)
    rand_a = rng.getrandbits(12)
    rand_b = rng.getrandbits(62)
    value = (ts_ms << 80) | (0x7 << 76) | (rand_a << 64) | (0b10 << 62) | rand_b
    return str(uuid.UUID(int=value))


def make_ean13_vn(seq: int) -> str:
    if not (0 <= seq <= 99_999):
        raise ValueError(f"EAN-13 sequence out of range: {seq}")
    body = f"8938500{seq:05d}"
    total = sum(int(ch) * (1 if i % 2 == 0 else 3) for i, ch in enumerate(body))
    check = (10 - (total % 10)) % 10
    return f"{body}{check}"


def verify_ean13(code: str) -> bool:
    if len(code) != 13 or not code.isdigit() or not code.startswith("893"):
        return False
    total = sum(int(ch) * (1 if i % 2 == 0 else 3) for i, ch in enumerate(code[:12]))
    return (10 - (total % 10)) % 10 == int(code[12])


def hamilton_allocate(total: int, weights: list[int]) -> list[int]:
    if total <= 0 or not weights:
        return [0] * len(weights)
    w_sum = sum(weights)
    if w_sum <= 0:
        return [0] * len(weights)
    exact = [(total * w) / w_sum for w in weights]
    floors = [int(v) for v in exact]
    rem = total - sum(floors)
    order = sorted(range(len(weights)), key=lambda i: exact[i] - floors[i], reverse=True)
    for i in order[:rem]:
        floors[i] += 1
    return floors


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
