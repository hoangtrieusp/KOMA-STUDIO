import hashlib
import hmac
import json
import logging
import math
import random
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any

import numpy as np
import polars as pl
from koma_contracts.enums import (
    FulfillmentMethod,
    OrderChannel,
    OrderPaymentStatus,
    OrderStatus,
    PaymentAttemptStatus,
    UserRole,
)
from koma_contracts.pii import compute_phone_hmac

from scripts.data_pipeline.adapters.fashion_reviews import (
    load_clean_vn_reviews,
    product_category_to_review_group,
)
from scripts.data_pipeline.adapters.hm_adapter import HM_CATEGORIES
from scripts.data_pipeline.config import (
    DATA_SEED,
    GOLDEN_FIXTURE_PATH,
    PROCESSED_DIR,
    WINDOW_DAYS,
    WINDOW_END_DATE,
    WINDOW_START_DATE,
    PipelineEnv,
    hamilton_allocate,
    make_ean13_vn,
    sha256_hex,
    uuidv7_deterministic,
)

LOGGER = logging.getLogger("koma.data_pipeline.omnichannel")

SIZES_APPAREL = ("S", "M", "L", "XL")
SIZES_ONE = ("FREE",)
VN_FIRST = ("Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Đặng", "Bùi")
VN_MID = ("Văn", "Thị", "Minh", "Hoàng", "Ngọc", "Thanh", "Quốc", "Anh", "Gia", "Khánh")
VN_LAST = (
    "An",
    "Bình",
    "Châu",
    "Dũng",
    "Hà",
    "Hải",
    "Hương",
    "Khang",
    "Linh",
    "Nam",
    "Nhi",
    "Phúc",
    "Quân",
    "Thảo",
    "Trang",
    "Tú",
)
VN_PREFIXES = ("090", "091", "093", "094", "096", "097", "098", "032", "035", "038", "070", "083")
TET_2026 = date(2026, 2, 17)
DOUBLE_DAYS = {(7, 7), (8, 8), (9, 9), (10, 10), (11, 11), (12, 12)}
HOLIDAYS_VN = {(9, 2), (10, 20), (11, 20), (11, 27), (11, 28)}


def _ip_subnet_hmac(subnet: str, key: str) -> str:
    return hmac.new(key.encode("utf-8"), subnet.encode("utf-8"), hashlib.sha256).hexdigest()


def _write_table(name: str, rows: list[dict[str, Any]]) -> None:
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    path = PROCESSED_DIR / f"{name}.parquet"
    pl.DataFrame(rows, infer_schema_length=None).write_parquet(path)


def _vn_calendar_multiplier(d: date, cat_slug: str, is_hanoi: bool) -> float:
    mult = 1.0
    days_from_tet = (d - TET_2026).days
    if -30 <= days_from_tet <= -3:
        mult *= 1.48
    elif -2 <= days_from_tet <= 5:
        mult *= 0.35
    elif 6 <= days_from_tet <= 10:
        mult *= 0.78

    if (d.month, d.day) in DOUBLE_DAYS:
        mult *= 1.65
    elif (d.month, d.day) in HOLIDAYS_VN:
        mult *= 1.28

    if d.day >= 25 or d.day <= 5:
        mult *= 1.12
    if d.weekday() in (5, 6):
        mult *= 1.18

    if is_hanoi and d.month in (11, 12, 1, 2) and cat_slug == "ao-khoac":
        mult *= 1.38
    elif not is_hanoi and cat_slug in ("quan-short", "ao-thun"):
        mult *= 1.08

    # Sub-multiplicative damping (0.85 exponent when > 1)
    if mult > 1.0:
        mult = 1.0 + (mult - 1.0) ** 0.85
    return float(max(0.25, min(2.4, mult)))


def generate_option_c2_tables(
    env: PipelineEnv,
    catalog_media: list[dict[str, Any]],
    sampled_tx_path: str,
    warehouse_ids: dict[str, str],
) -> dict[str, int]:
    rng = random.Random(DATA_SEED)
    np_rng = np.random.default_rng(DATA_SEED)
    base_dt = datetime(
        WINDOW_START_DATE.year,
        WINDOW_START_DATE.month,
        WINDOW_START_DATE.day,
        8,
        0,
        tzinfo=UTC,
    )

    # 1. Categories (8 adult VN categories)
    categories_rows: list[dict[str, Any]] = []
    cat_id_by_slug: dict[str, str] = {}
    for slug, name, _quota, _lo, _hi, _sz in HM_CATEGORIES:
        cid = uuidv7_deterministic(base_dt, rng)
        cat_id_by_slug[slug] = cid
        categories_rows.append(
            {
                "id": cid,
                "slug": slug,
                "name": name,
                "parent_id": None,
                "created_at": base_dt.isoformat(),
            }
        )

    # 2. Products, Product Variants (~1,080–1,200), Product Images (swatch-linked)
    products_rows: list[dict[str, Any]] = []
    variants_rows: list[dict[str, Any]] = []
    images_rows: list[dict[str, Any]] = []
    prod_by_pcode: dict[str, dict[str, Any]] = {}
    variants_by_article: dict[str, list[dict[str, Any]]] = defaultdict(list)
    variants_by_pcode: dict[str, list[dict[str, Any]]] = defaultdict(list)
    all_variants: list[dict[str, Any]] = []
    ean_seq = 1

    for rec in catalog_media:
        pid = uuidv7_deterministic(base_dt + timedelta(minutes=rec["seq"]), rng)
        p_row = {
            "id": pid,
            "category_id": cat_id_by_slug[rec["category_slug"]],
            "spu_code": rec["spu_code"],
            "slug": rec["slug"],
            "name": rec["name_vi"],
            "description": rec["description_vi"],
            "embedding_model_version": "siglip-v0",
            "is_active": True,
            "license_tier": rec.get("license_tier", "NC_DEMO"),
            "source_adapter": rec.get("source_adapter", "hm_hybrid_c2"),
            "external_ref": rec["product_code"],
            "created_at": (base_dt + timedelta(minutes=rec["seq"])).isoformat(),
        }
        products_rows.append(p_row)
        prod_info = {
            **p_row,
            "category_slug": rec["category_slug"],
            "is_demo_15k": rec.get("is_demo_15k", False),
            "is_cold_start": rec.get("is_cold_start", False),
        }
        prod_by_pcode[rec["product_code"]] = prod_info

        swatches = rec["swatches"]
        sz_scheme = rec["size_scheme"]
        # Target ~1,050-1,250 variants total across 300 SP (~1-3 swatches x 1-2 sizes)
        for sw_idx, sw in enumerate(swatches):
            if rec.get("is_demo_15k"):
                sizes = ("M", "L") if sw_idx == 0 else ("M",)
            elif sz_scheme == "one":
                sizes = SIZES_ONE
            elif sw_idx == 0:
                sizes = ("S", "M", "L") if len(swatches) >= 2 else SIZES_APPAREL
            else:
                sizes = ("M", "L")

            first_vid_for_swatch: str | None = None
            for sz in sizes:
                vid = uuidv7_deterministic(
                    base_dt + timedelta(minutes=rec["seq"], seconds=ean_seq), rng
                )
                if first_vid_for_swatch is None:
                    first_vid_for_swatch = vid
                sku = f"{rec['spu_code']}-{sw_idx + 1}-{sz}"
                v_row = {
                    "id": vid,
                    "product_id": pid,
                    "sku": sku,
                    "ean13": make_ean13_vn(ean_seq),
                    "color": sw["color_vi"],
                    "size": sz,
                    "list_price": int(rec["list_price_vnd"]),
                    "sale_price": int(rec["sale_price_vnd"]),
                    "unit_cost": int(rec["unit_cost_vnd"]),
                    "vat_rate": 0.08,
                    "is_active": True,
                    "created_at": p_row["created_at"],
                }
                ean_seq += 1
                variants_rows.append(v_row)
                v_ext = {
                    **v_row,
                    "product_code": rec["product_code"],
                    "category_slug": rec["category_slug"],
                    "article_id": sw["article_id"],
                }
                variants_by_article[sw["article_id"]].append(v_ext)
                variants_by_pcode[rec["product_code"]].append(v_ext)
                all_variants.append(v_ext)

            images_rows.append(
                {
                    "id": uuidv7_deterministic(
                        base_dt + timedelta(seconds=len(images_rows) + 1), rng
                    ),
                    "product_id": pid,
                    "variant_id": first_vid_for_swatch,
                    "image_key": sw["image_key"],
                    "image_role": sw["image_role"],
                    "sort_order": sw["sort_order"],
                    "is_primary": sw["is_primary"],
                }
            )

    LOGGER.info(
        "Built catalog: %d products, %d variants, %d swatch images",
        len(products_rows),
        len(variants_rows),
        len(images_rows),
    )

    # 3. Users (Staff + Real H&M Customer Subgraph) & Consent Logs
    users_rows: list[dict[str, Any]] = []
    consent_rows: list[dict[str, Any]] = []
    dummy_pw = "!SEED_LOCKED_REQUIRE_RESET"
    branch_codes = ("HUB-HCM", "HCM-Q1", "HCM-TD", "HN-CG")
    staff_ids_by_branch: dict[str, list[str]] = defaultdict(list)

    admin_id = uuidv7_deterministic(base_dt, rng)
    users_rows.append(
        {
            "id": admin_id,
            "email": "admin@komastudio.vn",
            "phone_hmac": compute_phone_hmac("0901000001", env.pii_hmac_key),
            "password_hash": dummy_pw,
            "full_name": "Quản Trị Viên KOMA",
            "role": UserRole.SUPER_ADMIN.value,
            "branch_id": warehouse_ids["HUB-HCM"],
            "is_anonymized": False,
            "anonymized_at": None,
            "created_at": base_dt.isoformat(),
        }
    )
    corp_ip_h = _ip_subnet_hmac("10.10.0.0/24", env.ip_hmac_key)
    consent_rows.append(
        {
            "id": uuidv7_deterministic(base_dt + timedelta(seconds=1), rng),
            "user_id": admin_id,
            "purpose": "EMPLOYMENT_DATA_PROCESSING_PDPL_91_2025",
            "granted": True,
            "ip_hmac": corp_ip_h,
            "created_at": base_dt.isoformat(),
        }
    )
    for b_idx, bcode in enumerate(branch_codes):
        for s_idx in range(3):
            sid = uuidv7_deterministic(base_dt + timedelta(seconds=10 + b_idx * 10 + s_idx), rng)
            phone = f"0902{b_idx}{s_idx:05d}"
            users_rows.append(
                {
                    "id": sid,
                    "email": f"staff.{bcode.lower()}.{s_idx + 1}@komastudio.vn",
                    "phone_hmac": compute_phone_hmac(phone, env.pii_hmac_key),
                    "password_hash": dummy_pw,
                    "full_name": f"Nhân Viên {bcode} #{s_idx + 1}",
                    "role": (
                        UserRole.STORE_MANAGER.value if s_idx == 0 else UserRole.POS_STAFF.value
                    ),
                    "branch_id": warehouse_ids[bcode],
                    "is_anonymized": False,
                    "anonymized_at": None,
                    "created_at": base_dt.isoformat(),
                }
            )
            consent_rows.append(
                {
                    "id": uuidv7_deterministic(
                        base_dt + timedelta(seconds=11 + b_idx * 10 + s_idx), rng
                    ),
                    "user_id": sid,
                    "purpose": "EMPLOYMENT_DATA_PROCESSING_PDPL_91_2025",
                    "granted": True,
                    "ip_hmac": corp_ip_h,
                    "created_at": base_dt.isoformat(),
                }
            )
            staff_ids_by_branch[bcode].append(sid)

    # Load sampled real H&M transactions
    tx_df = pl.read_parquet(sampled_tx_path).sort(["t_dat", "customer_id", "article_id"])
    unique_hm_customers = tx_df["customer_id"].unique().sort().to_list()
    cust_uid_map: dict[str, str] = {}
    cust_home_branch: dict[str, str] = {}
    branch_weights = [0.38, 0.32, 0.30]
    retail_branches = ("HCM-Q1", "HCM-TD", "HN-CG")

    for c_idx, hm_cid in enumerate(unique_hm_customers):
        uid = uuidv7_deterministic(base_dt + timedelta(seconds=100 + c_idx), rng)
        cust_uid_map[hm_cid] = uid
        cust_home_branch[hm_cid] = rng.choices(retail_branches, weights=branch_weights, k=1)[0]
        full_name = f"{rng.choice(VN_FIRST)} {rng.choice(VN_MID)} {rng.choice(VN_LAST)}"
        phone = f"{VN_PREFIXES[c_idx % len(VN_PREFIXES)]}{1000000 + c_idx:07d}"
        ip_h = _ip_subnet_hmac(f"113.{(c_idx // 250) % 250}.{c_idx % 250}.0/24", env.ip_hmac_key)
        c_dt = base_dt + timedelta(hours=c_idx % 720)
        users_rows.append(
            {
                "id": uid,
                "email": f"khach.{c_idx + 1:05d}@koma-demo.vn",
                "phone_hmac": compute_phone_hmac(phone, env.pii_hmac_key),
                "password_hash": dummy_pw,
                "full_name": full_name,
                "role": UserRole.CUSTOMER.value,
                "branch_id": None,
                "is_anonymized": False,
                "anonymized_at": None,
                "created_at": c_dt.isoformat(),
            }
        )
        consent_rows.append(
            {
                "id": uuidv7_deterministic(c_dt + timedelta(seconds=1), rng),
                "user_id": uid,
                "purpose": "DATA_PROCESSING_PDPL_91_2025",
                "granted": True,
                "ip_hmac": ip_h,
                "created_at": c_dt.isoformat(),
            }
        )

    # 4. Vouchers & CMS Banners
    vouchers_rows = [
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "code": "KOMA10",
            "discount_type": "PERCENT",
            "discount_value": 10,
            "min_order_vnd": 400_000,
            "start_at": base_dt.isoformat(),
            "end_at": (base_dt + timedelta(days=600)).isoformat(),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt + timedelta(seconds=1), rng),
            "code": "KOMA50K",
            "discount_type": "FIXED",
            "discount_value": 50_000,
            "min_order_vnd": 350_000,
            "start_at": base_dt.isoformat(),
            "end_at": (base_dt + timedelta(days=600)).isoformat(),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt + timedelta(seconds=2), rng),
            "code": "MEGASALE15",
            "discount_type": "PERCENT",
            "discount_value": 15,
            "min_order_vnd": 600_000,
            "start_at": base_dt.isoformat(),
            "end_at": (base_dt + timedelta(days=600)).isoformat(),
            "is_active": True,
        },
    ]
    non_demo_media = [m for m in catalog_media if m["spu_code"] != "KOMA-DEMO-15K"]
    banner_specs = (
        ("Bộ Sưu Tập Hè Thu KOMA 2026", "ao-thun"),
        ("Siêu Sale 12.12 — Giảm Tới 25%", "vay-dam"),
        ("Activewear Thoáng Nhẹ", "do-the-thao"),
    )
    banners_rows = []
    for i, (title, preferred_slug) in enumerate(banner_specs):
        chosen_m = next(
            (m for m in non_demo_media if m["category_slug"] == preferred_slug),
            non_demo_media[i % len(non_demo_media)],
        )
        banners_rows.append(
            {
                "id": uuidv7_deterministic(base_dt + timedelta(seconds=i), rng),
                "title": title,
                "image_key": chosen_m["image_key"],
                "target_url": f"/category/{chosen_m['category_slug']}",
                "start_at": base_dt.isoformat(),
                "end_at": (base_dt + timedelta(days=600)).isoformat(),
                "is_active": True,
            }
        )

    # 5. Map H&M 540-day dates -> VN 540-day window (2025-06-20 .. 2026-12-11)
    hm_start = date(2019, 4, 1)
    hm_end = date(2020, 9, 22)
    hm_span = max(1, (hm_end - hm_start).days)

    baskets_df = (
        tx_df.group_by(["t_dat", "customer_id"], maintain_order=True)
        .agg(
            pl.col("article_id").alias("article_ids"),
            pl.col("product_code").alias("product_codes"),
            pl.col("category_slug").alias("cat_slugs"),
            pl.col("sales_channel_id").first().alias("hm_channel"),
        )
        .sort(["t_dat", "customer_id"])
    )

    # Group real baskets by mapped VN date with VN calendar stochastic modulation
    baskets_by_day: dict[date, list[dict[str, Any]]] = defaultdict(list)
    for row in baskets_df.iter_rows(named=True):
        hm_d = date.fromisoformat(str(row["t_dat"])[:10])
        rel = (hm_d - hm_start).days / hm_span
        day_offset = min(WINDOW_DAYS - 1, max(0, int(round(rel * (WINDOW_DAYS - 1)))))
        vn_d = WINDOW_START_DATE + timedelta(days=day_offset)
        is_hn = cust_home_branch[row["customer_id"]] == "HN-CG"
        mult = _vn_calendar_multiplier(vn_d, row["cat_slugs"][0], is_hn)

        # Binomial thinning (mult < 1) or mild stochastic replication on peak VN holidays
        if mult < 1.0:
            if rng.random() > mult:
                continue
            baskets_by_day[vn_d].append(row)
        else:
            baskets_by_day[vn_d].append(row)
            extra_prob = (mult - 1.0) * 0.22
            if rng.random() < extra_prob:
                baskets_by_day[vn_d].append(row)

    # 6. Stateful 4-Warehouse DES + Omnichannel Orders + Ledger + Funnel + Red-Team Anomalies
    inv_on_hand: dict[tuple[str, str], int] = {}
    inv_reserved: dict[tuple[str, str], int] = defaultdict(int)
    inv_ledger_rows: list[dict[str, Any]] = []
    transfers_rows: list[dict[str, Any]] = []
    discrepancies_rows: list[dict[str, Any]] = []

    hub_id = warehouse_ids["HUB-HCM"]
    q_wh_map = {
        "HUB-HCM": warehouse_ids.get("HUB-HCM-QUARANTINE", hub_id),
        "HCM-Q1": warehouse_ids.get("HCM-Q1-QUARANTINE", warehouse_ids["HCM-Q1"]),
        "HCM-TD": warehouse_ids.get("HCM-TD-QUARANTINE", warehouse_ids["HCM-TD"]),
        "HN-CG": warehouse_ids.get("HN-CG-QUARANTINE", warehouse_ids["HN-CG"]),
    }

    # Opening stock across HUB-HCM + 3 retail branches (realistic branch PAR levels)
    for v in all_variants:
        vid = v["id"]
        init_stocks = {
            "HUB-HCM": 160,
            "HCM-Q1": 18,
            "HCM-TD": 18,
            "HN-CG": 16,
        }
        for bcode, qty in init_stocks.items():
            wid = warehouse_ids[bcode]
            inv_on_hand[(vid, wid)] = qty
            inv_ledger_rows.append(
                {
                    "id": uuidv7_deterministic(base_dt, rng),
                    "variant_id": vid,
                    "warehouse_id": wid,
                    "delta_on_hand": qty,
                    "delta_reserved": 0,
                    "reason": "OPENING_STOCK",
                    "ref_id": None,
                    "created_at": base_dt.isoformat(),
                }
            )

    orders_rows: list[dict[str, Any]] = []
    order_items_rows: list[dict[str, Any]] = []
    payment_attempts_rows: list[dict[str, Any]] = []
    payment_ledger_rows: list[dict[str, Any]] = []
    returns_rows: list[dict[str, Any]] = []
    reservations_rows: list[dict[str, Any]] = []
    reviews_rows: list[dict[str, Any]] = []
    user_events_rows: list[dict[str, Any]] = []
    daily_funnel_rows: list[dict[str, Any]] = []
    audit_rows: list[dict[str, Any]] = []
    anomaly_gt_rows: list[dict[str, Any]] = []
    recsys_split_rows: list[dict[str, Any]] = []

    vn_reviews_pool = load_clean_vn_reviews()
    review_cursors: dict[tuple[str, int], int] = defaultdict(int)
    used_review_norms: set[str] = set()
    prev_audit_hash = "0" * 64

    def _append_audit(
        actor: str,
        action: str,
        entity_type: str,
        entity_id: str,
        payload: dict[str, Any],
        ts: datetime,
    ) -> None:
        nonlocal prev_audit_hash
        aid = uuidv7_deterministic(ts, rng)
        payload_str = json.dumps(payload, sort_keys=True, ensure_ascii=False)
        ev_hash = sha256_hex(
            f"{prev_audit_hash}|{actor}|{action}|{entity_type}|{entity_id}|{payload_str}"
        )
        audit_rows.append(
            {
                "id": aid,
                "actor_id": actor,
                "action": action,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "payload": payload_str,
                "prev_hash": prev_audit_hash,
                "event_hash": ev_hash,
                "created_at": ts.isoformat(),
            }
        )
        prev_audit_hash = ev_hash

    order_seq = 0
    payos_code = 100_000_000
    raw_event_cutoff = WINDOW_END_DATE - timedelta(days=58)
    split_val_day = int(WINDOW_DAYS * 0.70)
    split_test_day = int(WINDOW_DAYS * 0.85)
    split_val_start = WINDOW_START_DATE + timedelta(days=split_val_day)
    split_test_start = WINDOW_START_DATE + timedelta(days=split_test_day)
    split_day_bounds: dict[str, tuple[int, int]] = {
        "train": (0, split_val_day - 1),
        "val": (split_val_day, split_test_day - 1),
        "test": (split_test_day, WINDOW_DAYS - 1),
    }

    def _pace_allows(count: int, cap: int, d_idx: int, s_name: str) -> bool:
        if count >= cap:
            return False
        start_d, end_d = split_day_bounds[s_name]
        progress = (d_idx - start_d + 1) / max(1, end_d - start_d + 1)
        return count < min(cap, int(math.ceil(cap * progress)))

    # Red-Team anomaly target budgets (paced evenly across train/val/test to prevent front-loading)
    anomaly_by_split: dict[str, dict[str, int]] = {
        k: {"train": 0, "val": 0, "test": 0}
        for k in ("contextual_pos", "voucher_split", "cod_ring", "slow_drift")
    }
    anomaly_split_caps = {"train": 75, "val": 20, "test": 20}
    slow_drift_caps = {"train": 60, "val": 18, "test": 18}
    hard_neg_by_split = {"train": 0, "val": 0, "test": 0}
    hard_neg_caps = {"train": 130, "val": 40, "test": 40}

    # 6 coordinated COD refusal ring clusters sharing subnet IP + drop-off address
    cod_ring_list = unique_hm_customers[:260]
    cod_ring_users = set(cod_ring_list)
    cod_ring_cluster_ip = [
        _ip_subnet_hmac(f"113.99.{10 + c}.0/24", env.ip_hmac_key) for c in range(6)
    ]
    cod_ring_cluster_addr = [
        "Số 18 Cộng Hòa, Q. Tân Bình, TP.HCM",
        "Số 42 Quang Trung, Q. Gò Vấp, TP.HCM",
        "Số 95 Kha Vạn Cân, TP. Thủ Đức, TP.HCM",
        "Số 27 Nguyễn Thị Thập, Q.7, TP.HCM",
        "Số 68 Cầu Giấy, Q. Cầu Giấy, Hà Nội",
        "Số 112 Xuân Thủy, Q. Cầu Giấy, Hà Nội",
    ]
    cod_ring_cluster_of: dict[str, int] = {
        cid: idx % 6 for idx, cid in enumerate(cod_ring_list)
    }

    # 15 legitimate shared office/dormitory hubs (address + corporate NAT subnet)
    # so shared IP/address alone cannot shortcut cod_refusal_ring without refusal behavior
    shared_legit_hubs = [
        (
            f"Số {100 + h * 15} {st}, {'Hà Nội' if h >= 10 else 'TP.HCM'}",
            _ip_subnet_hmac(f"113.88.{20 + h}.0/24", env.ip_hmac_key),
        )
        for h, st in enumerate(
            (
                "Nguyễn Trãi, Q.1",
                "Lê Văn Sỹ, Q.3",
                "Điện Biên Phủ, Q. Bình Thạnh",
                "Võ Văn Ngân, TP. Thủ Đức",
                "Nguyễn Thị Thập, Q.7",
                "Phan Xích Long, Q. Phú Nhuận",
                "Trường Chinh, Q. Tân Bình",
                "Cách Mạng Tháng 8, Q.10",
                "Lê Văn Việt, TP. Thủ Đức",
                "Nguyễn Đình Chiểu, Q.3",
                "Trần Duy Hưng, Q. Cầu Giấy",
                "Xuân Thủy, Q. Cầu Giấy",
                "Nguyễn Chí Thanh, Q. Đống Đa",
                "Kim Mã, Q. Ba Đình",
                "Phố Huế, Q. Hai Bà Trưng",
            )
        )
    ]
    shared_legit_ip_map: dict[str, str] = {}

    # Realistic deterministic VN customer addresses & recipients (eliminates 2-string collapse)
    hcm_streets = (
        "Nguyễn Trãi, Q.1",
        "Lê Văn Sỹ, Q.3",
        "Nguyễn Đình Chiểu, Q.3",
        "Phan Xích Long, Q. Phú Nhuận",
        "Điện Biên Phủ, Q. Bình Thạnh",
        "Võ Văn Ngân, TP. Thủ Đức",
        "Lê Văn Việt, TP. Thủ Đức",
        "Nguyễn Thị Thập, Q.7",
        "Cách Mạng Tháng 8, Q.10",
        "Trường Chinh, Q. Tân Bình",
    )
    hn_streets = (
        "Trần Duy Hưng, Q. Cầu Giấy",
        "Xuân Thủy, Q. Cầu Giấy",
        "Nguyễn Chí Thanh, Q. Đống Đa",
        "Thái Hà, Q. Đống Đa",
        "Kim Mã, Q. Ba Đình",
        "Phố Huế, Q. Hai Bà Trưng",
    )
    vn_last_names = ("Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Võ", "Đặng", "Bùi", "Đỗ", "Hồ")
    vn_first_names = (
        "Minh Anh",
        "Gia Huy",
        "Thanh Thảo",
        "Quốc Bảo",
        "Ngọc Hân",
        "Tuấn Kiệt",
        "Phương Linh",
        "Khánh Vy",
        "Hoàng Nam",
        "Thu Hà",
    )
    cust_address_map: dict[str, str] = {}
    cust_recipient_map: dict[str, str] = {}
    for c_idx, cid in enumerate(unique_hm_customers):
        if cid not in cod_ring_users and c_idx % 20 == 0:
            hub_idx = (c_idx // 20) % len(shared_legit_hubs)
            hub_addr, hub_ip = shared_legit_hubs[hub_idx]
            cust_address_map[cid] = hub_addr
            shared_legit_ip_map[cid] = hub_ip
        else:
            house_no = 12 + (c_idx * 17) % 380
            if cust_home_branch[cid] == "HN-CG":
                st = hn_streets[c_idx % len(hn_streets)]
                cust_address_map[cid] = f"Số {house_no} {st}, Hà Nội"
            else:
                st = hcm_streets[c_idx % len(hcm_streets)]
                cust_address_map[cid] = f"Số {house_no} {st}, TP.HCM"
        cust_recipient_map[cid] = (
            f"{vn_last_names[c_idx % len(vn_last_names)]} "
            f"{vn_first_names[(c_idx // len(vn_last_names)) % len(vn_first_names)]}"
        )

    # 2 rogue cashiers for contextual POS discount behavioral signal
    rogue_cashiers = {
        staff_ids_by_branch["HCM-Q1"][0],
        staff_ids_by_branch["HN-CG"][0],
    }

    # Select high-velocity variants for slow-drift shrinkage so Hub->Branch transfers trigger
    top_articles = (
        tx_df.group_by("article_id")
        .len()
        .sort(["len", "article_id"], descending=[True, False])["article_id"]
        .to_list()
    )
    slow_drift_set: set[str] = set()
    for aid in top_articles:
        for v in variants_by_article.get(aid, []):
            slow_drift_set.add(v["id"])
            if len(slow_drift_set) >= 80:
                break
        if len(slow_drift_set) >= 80:
            break
    slow_drift_variants = sorted(slow_drift_set)

    channel_modes = (
        "WEB_DELIVERY",
        "POS",
        "WEB_BOPIS",
        "SHOPEE",
        "TIKTOK",
    )
    channel_weights = (0.25, 0.22, 0.08, 0.25, 0.20)

    for day_idx in range(WINDOW_DAYS):
        cur_date = WINDOW_START_DATE + timedelta(days=day_idx)
        day_split_name = (
            "train"
            if cur_date < split_val_start
            else ("val" if cur_date < split_test_start else "test")
        )
        day_baskets = baskets_by_day.get(cur_date, [])
        day_views = 0
        day_atc = 0
        day_checkout = 0
        day_purchase = 0

        # Periodic replenishment & Hub->Branch transfers every 7 days
        if day_idx > 0 and day_idx % 7 == 0:
            rep_dt = datetime(cur_date.year, cur_date.month, cur_date.day, 6, 30, tzinfo=UTC)
            for bcode in retail_branches:
                bwid = warehouse_ids[bcode]
                low_vars = [
                    v["id"] for v in all_variants if inv_on_hand.get((v["id"], bwid), 0) < 22
                ]
                if not low_vars:
                    continue
                low_vars.sort(key=lambda x: (0 if x in slow_drift_set else 1, x))
                tid = uuidv7_deterministic(rep_dt, rng)
                transfers_rows.append(
                    {
                        "id": tid,
                        "from_warehouse_id": hub_id,
                        "to_warehouse_id": bwid,
                        "status": "RECEIVED",
                        "created_by": admin_id,
                        "created_at": rep_dt.isoformat(),
                    }
                )
                for vid in low_vars[:90]:
                    need = 20
                    if inv_on_hand.get((vid, hub_id), 0) < need + 30:
                        po_qty = 140
                        inv_on_hand[(vid, hub_id)] = inv_on_hand.get((vid, hub_id), 0) + po_qty
                        inv_ledger_rows.append(
                            {
                                "id": uuidv7_deterministic(rep_dt, rng),
                                "variant_id": vid,
                                "warehouse_id": hub_id,
                                "delta_on_hand": po_qty,
                                "delta_reserved": 0,
                                "reason": "PURCHASE_ORDER_RECEIPT",
                                "ref_id": tid,
                                "created_at": rep_dt.isoformat(),
                            }
                        )
                    # Slow-drift shrinkage anomaly injection paced evenly across train/val/test
                    shrink = 0
                    benign_notes = (
                        "Kiểm đếm thiếu nhẹ khi nhập kho chi nhánh",
                        "Chênh lệch kiểm đếm định kỳ khi nhận kiện",
                        "Sai lệch biên bản giao nhận đã đối soát",
                    )
                    if (
                        vid in slow_drift_variants
                        and day_idx >= 14
                        and _pace_allows(
                            anomaly_by_split["slow_drift"][day_split_name],
                            slow_drift_caps[day_split_name],
                            day_idx,
                            day_split_name,
                        )
                        and rng.random() < 0.85
                    ):
                        shrink = rng.choice((1, 2))
                        anomaly_by_split["slow_drift"][day_split_name] += 1
                        disc_id = uuidv7_deterministic(rep_dt, rng)
                        discrepancies_rows.append(
                            {
                                "id": disc_id,
                                "transfer_id": tid,
                                "variant_id": vid,
                                "qty_diff": -shrink,
                                "note": rng.choice(benign_notes),
                                "created_at": rep_dt.isoformat(),
                            }
                        )
                        anomaly_gt_rows.append(
                            {
                                "id": uuidv7_deterministic(rep_dt, rng),
                                "entity_type": "transfer_discrepancy",
                                "entity_id": disc_id,
                                "anomaly_type": "slow_drift_shrinkage",
                                "is_anomaly": True,
                                "is_hard_negative": False,
                                "severity": "high",
                                "metadata": json.dumps(
                                    {
                                        "transfer_id": tid,
                                        "variant_id": vid,
                                        "shrink_qty": shrink,
                                    }
                                ),
                                "created_at": rep_dt.isoformat(),
                            }
                        )
                    elif vid not in slow_drift_set and rng.random() < 0.012:
                        # Benign ±1 counting variance on normal transfers so presence in
                        # transfer_discrepancies is not a trivial AUC=1.000 shortcut
                        benign_diff = rng.choice((-1, 1))
                        shrink = -benign_diff
                        discrepancies_rows.append(
                            {
                                "id": uuidv7_deterministic(rep_dt, rng),
                                "transfer_id": tid,
                                "variant_id": vid,
                                "qty_diff": benign_diff,
                                "note": rng.choice(benign_notes),
                                "created_at": rep_dt.isoformat(),
                            }
                        )

                    inv_on_hand[(vid, hub_id)] -= need
                    recv_qty = need - shrink
                    inv_on_hand[(vid, bwid)] = inv_on_hand.get((vid, bwid), 0) + recv_qty
                    inv_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(rep_dt, rng),
                            "variant_id": vid,
                            "warehouse_id": hub_id,
                            "delta_on_hand": -need,
                            "delta_reserved": 0,
                            "reason": "TRANSFER_OUT",
                            "ref_id": tid,
                            "created_at": rep_dt.isoformat(),
                        }
                    )
                    inv_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(rep_dt, rng),
                            "variant_id": vid,
                            "warehouse_id": bwid,
                            "delta_on_hand": recv_qty,
                            "delta_reserved": 0,
                            "reason": "TRANSFER_IN",
                            "ref_id": tid,
                            "created_at": rep_dt.isoformat(),
                        }
                    )

        for _b_idx, basket in enumerate(day_baskets):
            order_seq += 1
            hm_cid = basket["customer_id"]
            uid = cust_uid_map[hm_cid]
            home_bcode = cust_home_branch[hm_cid]
            ts = datetime(
                cur_date.year,
                cur_date.month,
                cur_date.day,
                rng.randint(8, 22),
                rng.randint(0, 59),
                rng.randint(0, 59),
                tzinfo=UTC,
            )

            mode = rng.choices(channel_modes, weights=channel_weights, k=1)[0]
            if mode == "POS":
                channel = OrderChannel.POS.value
                fulfillment = FulfillmentMethod.POS_TAKEAWAY.value
                wh_code = home_bcode
                cashier_id = rng.choice(staff_ids_by_branch[wh_code])
            elif mode == "WEB_BOPIS":
                channel = OrderChannel.WEB.value
                fulfillment = FulfillmentMethod.BOPIS.value
                wh_code = home_bcode
                cashier_id = rng.choice(staff_ids_by_branch[wh_code])
            elif mode == "SHOPEE":
                channel = OrderChannel.SHOPEE.value
                fulfillment = FulfillmentMethod.DELIVERY.value
                wh_code = "HUB-HCM"
                cashier_id = None
            elif mode == "TIKTOK":
                channel = OrderChannel.TIKTOK.value
                fulfillment = FulfillmentMethod.DELIVERY.value
                wh_code = "HUB-HCM"
                cashier_id = None
            else:
                channel = OrderChannel.WEB.value
                fulfillment = FulfillmentMethod.DELIVERY.value
                wh_code = "HUB-HCM"
                cashier_id = None

            wid = warehouse_ids[wh_code]

            # Resolve real H&M articles in basket to KOMA variants
            aids_in_basket = basket["article_ids"]
            qty_by_vid: dict[str, tuple[dict[str, Any], int]] = {}
            for aid in aids_in_basket:
                v_list = variants_by_article.get(aid)
                if not v_list:
                    continue
                chosen_v = rng.choice(v_list)
                vid = chosen_v["id"]
                if vid in qty_by_vid:
                    prev_v, prev_q = qty_by_vid[vid]
                    qty_by_vid[vid] = (prev_v, min(4, prev_q + 1))
                else:
                    qty_by_vid[vid] = (chosen_v, 1)

            if not qty_by_vid:
                continue

            # Ensure stock availability (auto-restock HUB before sale for 0 negative stock)
            for vid, (_v, q) in qty_by_vid.items():
                avail = inv_on_hand.get((vid, wid), 0) - inv_reserved.get((vid, wid), 0)
                if avail < q + 2:
                    topup = 40
                    inv_on_hand[(vid, wid)] = inv_on_hand.get((vid, wid), 0) + topup
                    inv_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(ts - timedelta(minutes=5), rng),
                            "variant_id": vid,
                            "warehouse_id": wid,
                            "delta_on_hand": topup,
                            "delta_reserved": 0,
                            "reason": "AUTO_REPLENISH",
                            "ref_id": None,
                            "created_at": (ts - timedelta(minutes=5)).isoformat(),
                        }
                    )

            oid = uuidv7_deterministic(ts, rng)
            items_list = list(qty_by_vid.values())
            subtotal = sum(int(v["sale_price"]) * q for v, q in items_list)

            # Temporal RecSys evaluation split (zero leakage)
            if cur_date < split_val_start:
                split_name = "train"
            elif cur_date < split_test_start:
                split_name = "val"
            else:
                split_name = "test"

            # Discount / Red-Team anomaly / Hard Negative logic
            is_mega_day = (cur_date.month, cur_date.day) in DOUBLE_DAYS
            discount_vnd = 0
            anomaly_type: str | None = None
            is_hard_neg = False

            if (
                channel == OrderChannel.POS.value
                and cashier_id in rogue_cashiers
                and _pace_allows(
                    anomaly_by_split["contextual_pos"][split_name],
                    anomaly_split_caps[split_name],
                    day_idx,
                    split_name,
                )
                and subtotal >= 450_000
                and rng.random() < 0.08
            ):
                discount_vnd = int(round(subtotal * rng.uniform(0.10, 0.14) / 1000.0)) * 1000
                anomaly_type = "contextual_pos_discount"
                anomaly_by_split["contextual_pos"][split_name] += 1
            elif (
                channel == OrderChannel.WEB.value
                and fulfillment == FulfillmentMethod.DELIVERY.value
                and _pace_allows(
                    anomaly_by_split["voucher_split"][split_name],
                    anomaly_split_caps[split_name],
                    day_idx,
                    split_name,
                )
                and 350_000 <= subtotal <= 550_000
                and rng.random() < 0.06
            ):
                discount_vnd = 50_000
                anomaly_type = "voucher_splitting_race"
                anomaly_by_split["voucher_split"][split_name] += 1
            elif is_mega_day and subtotal >= 600_000:
                discount_vnd = int(round(subtotal * 0.15 / 1000.0)) * 1000
                if (
                    _pace_allows(
                        hard_neg_by_split[split_name],
                        hard_neg_caps[split_name],
                        day_idx,
                        split_name,
                    )
                    and rng.random() < 0.18
                ):
                    is_hard_neg = True
                    hard_neg_by_split[split_name] += 1
            elif (
                subtotal >= 1_800_000
                and _pace_allows(
                    hard_neg_by_split[split_name],
                    hard_neg_caps[split_name],
                    day_idx,
                    split_name,
                )
                and rng.random() < 0.35
            ):
                discount_vnd = int(round(subtotal * 0.10 / 1000.0)) * 1000
                is_hard_neg = True
                hard_neg_by_split[split_name] += 1
            elif channel == OrderChannel.POS.value and subtotal >= 450_000 and rng.random() < 0.16:
                # Legitimate VIP/member POS discount overlapping contextual_pos band
                discount_vnd = int(round(subtotal * rng.uniform(0.08, 0.12) / 1000.0)) * 1000
            elif (
                channel == OrderChannel.WEB.value
                and 350_000 <= subtotal <= 550_000
                and rng.random() < 0.16
            ):
                # Legitimate KOMA50K web voucher overlapping voucher_split band
                discount_vnd = 50_000
            elif subtotal >= 450_000 and rng.random() < 0.25:
                discount_vnd = (
                    50_000 if rng.random() < 0.5 else int(round(subtotal * 0.10 / 1000.0)) * 1000
                )

            discount_vnd = min(discount_vnd, subtotal)
            line_weights = [int(v["sale_price"]) * q for v, q in items_list]
            alloc_discounts = hamilton_allocate(discount_vnd, line_weights)

            shipping_vnd = (
                0
                if (
                    channel == OrderChannel.POS.value
                    or fulfillment == FulfillmentMethod.BOPIS.value
                    or subtotal >= 500_000
                )
                else 30_000
            )
            total_vnd = subtotal - discount_vnd + shipping_vnd

            # Marketplace fees (late-2026 20-25%) + separate 1.5% tax (NĐ 117/2025 on merch net)
            merch_net = subtotal - discount_vnd
            if channel == OrderChannel.SHOPEE.value:
                platform_fee = int(round(total_vnd * rng.uniform(0.20, 0.23)))
                platform_tax = (merch_net * 15 + 500) // 1000
            elif channel == OrderChannel.TIKTOK.value:
                platform_fee = int(round(total_vnd * rng.uniform(0.22, 0.25)))
                platform_tax = (merch_net * 15 + 500) // 1000
            else:
                platform_fee = 0
                platform_tax = 0

            # Order lifecycle status (COD refusal ring, BOPIS no-show, returns 4.8%)
            is_cod_ring_hit = (
                hm_cid in cod_ring_users
                and anomaly_type is None
                and channel == OrderChannel.WEB.value
                and fulfillment == FulfillmentMethod.DELIVERY.value
                and _pace_allows(
                    anomaly_by_split["cod_ring"][split_name],
                    anomaly_split_caps[split_name],
                    day_idx,
                    split_name,
                )
                and rng.random() < 0.55
            )
            is_legit_web_cancel = (
                not is_cod_ring_hit
                and anomaly_type is None
                and channel == OrderChannel.WEB.value
                and fulfillment == FulfillmentMethod.DELIVERY.value
                and rng.random() < 0.012
            )
            is_bopis_noshow = (
                not is_cod_ring_hit
                and not is_legit_web_cancel
                and anomaly_type is None
                and fulfillment == FulfillmentMethod.BOPIS.value
                and rng.random() < 0.10
            )
            if is_cod_ring_hit:
                status = OrderStatus.CANCELLED.value
                pay_status = OrderPaymentStatus.UNPAID.value
                anomaly_type = "cod_refusal_ring"
                anomaly_by_split["cod_ring"][split_name] += 1
            elif is_legit_web_cancel:
                status = OrderStatus.CANCELLED.value
                pay_status = OrderPaymentStatus.UNPAID.value
            elif is_bopis_noshow:
                status = OrderStatus.CANCELLED.value
                pay_status = OrderPaymentStatus.REFUNDED.value
            else:
                status = OrderStatus.COMPLETED.value
                pay_status = OrderPaymentStatus.PAID.value

            if is_cod_ring_hit:
                ring_cid = cod_ring_cluster_of[hm_cid]
                ip_h = cod_ring_cluster_ip[ring_cid]
                ship_addr: str | None = cod_ring_cluster_addr[ring_cid]
                ship_recip: str | None = cust_recipient_map[hm_cid]
            elif channel != OrderChannel.POS.value:
                ip_h = shared_legit_ip_map.get(
                    hm_cid,
                    _ip_subnet_hmac(
                        f"113.{order_seq % 200}.{(order_seq // 200) % 200}.0/24",
                        env.ip_hmac_key,
                    ),
                )
                ship_addr = cust_address_map[hm_cid]
                ship_recip = cust_recipient_map[hm_cid]
            else:
                ip_h = _ip_subnet_hmac(
                    f"113.{order_seq % 200}.{(order_seq // 200) % 200}.0/24", env.ip_hmac_key
                )
                ship_addr = None
                ship_recip = None

            orders_rows.append(
                {
                    "id": oid,
                    "order_code": f"KM{cur_date.strftime('%y%m%d')}{order_seq:06d}",
                    "user_id": uid,
                    "channel": channel,
                    "fulfillment_method": fulfillment,
                    "warehouse_id": wid,
                    "cashier_id": cashier_id,
                    "status": status,
                    "payment_status": pay_status,
                    "subtotal_vnd": subtotal,
                    "discount_amount": discount_vnd,
                    "shipping_fee_vnd": shipping_vnd,
                    "platform_fee_vnd": platform_fee,
                    "platform_tax_withheld_vnd": platform_tax,
                    "total_vnd": total_vnd,
                    "shipping_recipient": ship_recip,
                    "shipping_address": ship_addr,
                    "ip_hmac": ip_h,
                    "created_at": ts.isoformat(),
                }
            )

            recsys_split_rows.append(
                {
                    "order_id": oid,
                    "user_id": uid,
                    "split": split_name,
                    "event_ts": ts.isoformat(),
                }
            )

            # Record Red-Team anomaly or hard negative in isolated ml_eval table
            if anomaly_type is not None:
                anomaly_gt_rows.append(
                    {
                        "id": uuidv7_deterministic(ts, rng),
                        "entity_type": "order",
                        "entity_id": oid,
                        "anomaly_type": anomaly_type,
                        "is_anomaly": True,
                        "is_hard_negative": False,
                        "severity": "high"
                        if anomaly_type in ("cod_refusal_ring", "contextual_pos_discount")
                        else "medium",
                        "metadata": json.dumps(
                            {
                                "channel": channel,
                                "subtotal_vnd": subtotal,
                                "discount_vnd": discount_vnd,
                            }
                        ),
                        "created_at": ts.isoformat(),
                    }
                )
            elif is_hard_neg:
                anomaly_gt_rows.append(
                    {
                        "id": uuidv7_deterministic(ts, rng),
                        "entity_type": "order",
                        "entity_id": oid,
                        "anomaly_type": "hard_negative_legit_spike",
                        "is_anomaly": False,
                        "is_hard_negative": True,
                        "severity": "low",
                        "metadata": json.dumps({"channel": channel, "subtotal_vnd": subtotal}),
                        "created_at": ts.isoformat(),
                    }
                )

            # Order items & inventory ledger deduction
            for (v, q), alloc_d in zip(items_list, alloc_discounts, strict=True):
                vid = v["id"]
                line_net = max(0, int(v["sale_price"]) * q - alloc_d)
                vat_amt = int(round(line_net * 0.08 / 1.08))
                order_items_rows.append(
                    {
                        "id": uuidv7_deterministic(ts, rng),
                        "order_id": oid,
                        "variant_id": vid,
                        "qty": q,
                        "unit_price": int(v["sale_price"]),
                        "unit_cost": int(v["unit_cost"]),
                        "vat_rate": 0.08,
                        "vat_amount": vat_amt,
                        "voucher_discount_allocated": alloc_d,
                    }
                )
                if status == OrderStatus.COMPLETED.value:
                    inv_on_hand[(vid, wid)] -= q
                    inv_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(ts, rng),
                            "variant_id": vid,
                            "warehouse_id": wid,
                            "delta_on_hand": -q,
                            "delta_reserved": 0,
                            "reason": "ORDER_FULFILLED",
                            "ref_id": oid,
                            "created_at": ts.isoformat(),
                        }
                    )

            # Payment attempt & double-entry payment ledger
            payos_code += 1
            att_id = uuidv7_deterministic(ts + timedelta(seconds=2), rng)
            if is_cod_ring_hit or is_legit_web_cancel:
                provider = "COD"
            elif channel == OrderChannel.POS.value:
                provider = "CASH_POS"
            elif channel == OrderChannel.SHOPEE.value:
                provider = "SHOPEE_ESCROW"
            elif channel == OrderChannel.TIKTOK.value:
                provider = "TIKTOK_ESCROW"
            elif (
                channel == OrderChannel.WEB.value
                and fulfillment == FulfillmentMethod.DELIVERY.value
                and rng.random() < 0.40
            ):
                # ~40% successful COD on normal VN web delivery orders (fixes is_cod leakage)
                provider = "COD"
            else:
                provider = "PAYOS"
            att_status = (
                PaymentAttemptStatus.SUCCEEDED.value
                if (status == OrderStatus.COMPLETED.value or is_bopis_noshow)
                else PaymentAttemptStatus.FAILED.value
            )
            payment_attempts_rows.append(
                {
                    "id": att_id,
                    "order_id": oid,
                    "provider": provider,
                    "payos_order_code": payos_code if provider == "PAYOS" else None,
                    "idempotency_key": f"idem-{oid}",
                    "amount_vnd": total_vnd,
                    "status": att_status,
                    "created_at": ts.isoformat(),
                }
            )
            if is_bopis_noshow:
                bopis_ref_dt = min(
                    ts + timedelta(hours=48),
                    datetime(
                        WINDOW_END_DATE.year,
                        WINDOW_END_DATE.month,
                        WINDOW_END_DATE.day,
                        23,
                        0,
                        tzinfo=UTC,
                    ),
                )
                payment_ledger_rows.append(
                    {
                        "id": uuidv7_deterministic(ts + timedelta(seconds=3), rng),
                        "order_id": oid,
                        "attempt_id": att_id,
                        "entry_type": "CAPTURE",
                        "signed_amount_vnd": total_vnd,
                        "created_at": ts.isoformat(),
                    }
                )
                payment_ledger_rows.append(
                    {
                        "id": uuidv7_deterministic(bopis_ref_dt, rng),
                        "order_id": oid,
                        "attempt_id": att_id,
                        "entry_type": "REFUND",
                        "signed_amount_vnd": -total_vnd,
                        "created_at": bopis_ref_dt.isoformat(),
                    }
                )
            elif status == OrderStatus.COMPLETED.value:
                payment_ledger_rows.append(
                    {
                        "id": uuidv7_deterministic(ts + timedelta(seconds=3), rng),
                        "order_id": oid,
                        "attempt_id": att_id,
                        "entry_type": "CAPTURE",
                        "signed_amount_vnd": total_vnd,
                        "created_at": ts.isoformat(),
                    }
                )
                day_purchase += 1

                # Returns / Exchanges (4.8%, 25% cross-branch into QUARANTINE)
                is_full_return = False
                if rng.random() < 0.048:
                    ret_dt = min(
                        ts + timedelta(days=rng.randint(1, 7)),
                        datetime(
                            WINDOW_END_DATE.year,
                            WINDOW_END_DATE.month,
                            WINDOW_END_DATE.day,
                            23,
                            0,
                            tzinfo=UTC,
                        ),
                    )
                    is_defective = rng.random() < 0.35
                    ret_bcode = rng.choice(retail_branches) if rng.random() < 0.25 else home_bcode
                    ret_wh = q_wh_map[ret_bcode] if is_defective else warehouse_ids[ret_bcode]
                    ret_v, ret_q = items_list[0]
                    refund_vnd = max(
                        0, min(total_vnd, int(ret_v["sale_price"]) * ret_q - alloc_discounts[0])
                    )
                    rid = uuidv7_deterministic(ret_dt, rng)
                    returns_rows.append(
                        {
                            "id": rid,
                            "order_id": oid,
                            "processed_by": rng.choice(staff_ids_by_branch[ret_bcode]),
                            "branch_warehouse_id": ret_wh,
                            "is_defective": is_defective,
                            "refund_vnd": refund_vnd,
                            "status": "APPROVED",
                            "created_at": ret_dt.isoformat(),
                        }
                    )
                    payment_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(ret_dt + timedelta(seconds=1), rng),
                            "order_id": oid,
                            "attempt_id": att_id,
                            "entry_type": "REFUND",
                            "signed_amount_vnd": -refund_vnd,
                            "created_at": ret_dt.isoformat(),
                        }
                    )
                    inv_on_hand[(ret_v["id"], ret_wh)] = (
                        inv_on_hand.get((ret_v["id"], ret_wh), 0) + ret_q
                    )
                    inv_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(ret_dt + timedelta(seconds=2), rng),
                            "variant_id": ret_v["id"],
                            "warehouse_id": ret_wh,
                            "delta_on_hand": ret_q,
                            "delta_reserved": 0,
                            "reason": "RETURN_DEFECTIVE" if is_defective else "RETURN_RESTOCK",
                            "ref_id": rid,
                            "created_at": ret_dt.isoformat(),
                        }
                    )
                    if len(items_list) == 1:
                        is_full_return = True
                        orders_rows[-1]["status"] = OrderStatus.RETURNED.value
                        orders_rows[-1]["payment_status"] = OrderPaymentStatus.REFUNDED.value
                    else:
                        orders_rows[-1]["payment_status"] = (
                            OrderPaymentStatus.PARTIALLY_REFUNDED.value
                        )

                # Real VN Product Reviews (Apache-2.0 FashionReviews, zero duplicate text)
                first_v = items_list[0][0]
                p_info = prod_by_pcode[first_v["product_code"]]
                if not is_full_return and not p_info["is_cold_start"] and rng.random() < 0.14:
                    rating = rng.choices(
                        (5, 4, 3, 2, 1), weights=(0.56, 0.24, 0.10, 0.06, 0.04), k=1
                    )[0]
                    rev_group = product_category_to_review_group(p_info["category_slug"])
                    chosen_comment: str | None = None
                    for cand_group in (rev_group, "generic"):
                        cand_pool = vn_reviews_pool.get(cand_group, {}).get(rating) or []
                        ckey = (cand_group, rating)
                        while review_cursors[ckey] < len(cand_pool):
                            cand_text = cand_pool[review_cursors[ckey]]
                            review_cursors[ckey] += 1
                            norm_text = cand_text.lower()
                            if norm_text not in used_review_norms:
                                used_review_norms.add(norm_text)
                                chosen_comment = cand_text
                                break
                        if chosen_comment is not None:
                            break
                    if chosen_comment is not None:
                        rev_dt = min(
                            ts + timedelta(days=rng.randint(1, 10)),
                            datetime(
                                WINDOW_END_DATE.year,
                                WINDOW_END_DATE.month,
                                WINDOW_END_DATE.day,
                                23,
                                30,
                                tzinfo=UTC,
                            ),
                        )
                        reviews_rows.append(
                            {
                                "id": uuidv7_deterministic(rev_dt, rng),
                                "product_id": first_v["product_id"],
                                "user_id": uid,
                                "order_id": oid,
                                "rating": rating,
                                "comment": chosen_comment,
                                "verified_purchase": True,
                                "is_approved": True,
                                "created_at": rev_dt.isoformat(),
                            }
                        )

                # Emit rapid 2nd split-cart burst order (15-75s later) for voucher_splitting_race
                if anomaly_type == "voucher_splitting_race":
                    burst_v, _burst_orig_q = items_list[0]
                    burst_vid = burst_v["id"]
                    burst_unit_price = int(burst_v["sale_price"])
                    burst_qty = max(1, int(math.ceil(335_000 / max(1, burst_unit_price))))
                    burst_ts = ts + timedelta(seconds=rng.randint(15, 75))
                    burst_avail = inv_on_hand.get((burst_vid, wid), 0) - inv_reserved.get(
                        (burst_vid, wid), 0
                    )
                    if burst_avail < burst_qty + 2:
                        replenish_qty = max(20, burst_qty + 10)
                        inv_on_hand[(burst_vid, wid)] = (
                            inv_on_hand.get((burst_vid, wid), 0) + replenish_qty
                        )
                        inv_ledger_rows.append(
                            {
                                "id": uuidv7_deterministic(burst_ts - timedelta(seconds=10), rng),
                                "variant_id": burst_vid,
                                "warehouse_id": wid,
                                "delta_on_hand": replenish_qty,
                                "delta_reserved": 0,
                                "reason": "AUTO_REPLENISH",
                                "ref_id": None,
                                "created_at": (burst_ts - timedelta(seconds=10)).isoformat(),
                            }
                        )
                    order_seq += 1
                    payos_code += 1
                    burst_oid = uuidv7_deterministic(burst_ts, rng)
                    burst_sub = burst_unit_price * burst_qty
                    burst_disc = min(50_000, burst_sub)
                    burst_ship = 0 if burst_sub >= 500_000 else 30_000
                    burst_total = burst_sub - burst_disc + burst_ship
                    burst_line_net = max(0, burst_sub - burst_disc)
                    burst_vat = int(round(burst_line_net * 0.08 / 1.08))
                    orders_rows.append(
                        {
                            "id": burst_oid,
                            "order_code": f"KM{cur_date.strftime('%y%m%d')}{order_seq:06d}",
                            "user_id": uid,
                            "channel": channel,
                            "fulfillment_method": fulfillment,
                            "warehouse_id": wid,
                            "cashier_id": None,
                            "status": OrderStatus.COMPLETED.value,
                            "payment_status": OrderPaymentStatus.PAID.value,
                            "subtotal_vnd": burst_sub,
                            "discount_amount": burst_disc,
                            "shipping_fee_vnd": burst_ship,
                            "platform_fee_vnd": 0,
                            "platform_tax_withheld_vnd": 0,
                            "total_vnd": burst_total,
                            "shipping_recipient": ship_recip,
                            "shipping_address": ship_addr,
                            "ip_hmac": ip_h,
                            "created_at": burst_ts.isoformat(),
                        }
                    )
                    recsys_split_rows.append(
                        {
                            "order_id": burst_oid,
                            "user_id": uid,
                            "split": split_name,
                            "event_ts": burst_ts.isoformat(),
                        }
                    )
                    anomaly_gt_rows.append(
                        {
                            "id": uuidv7_deterministic(burst_ts, rng),
                            "entity_type": "order",
                            "entity_id": burst_oid,
                            "anomaly_type": "voucher_splitting_race",
                            "is_anomaly": True,
                            "is_hard_negative": False,
                            "severity": "medium",
                            "metadata": json.dumps(
                                {
                                    "channel": channel,
                                    "subtotal_vnd": burst_sub,
                                    "discount_vnd": burst_disc,
                                    "burst_parent_order_id": oid,
                                }
                            ),
                            "created_at": burst_ts.isoformat(),
                        }
                    )
                    order_items_rows.append(
                        {
                            "id": uuidv7_deterministic(burst_ts, rng),
                            "order_id": burst_oid,
                            "variant_id": burst_vid,
                            "qty": burst_qty,
                            "unit_price": burst_unit_price,
                            "unit_cost": int(burst_v["unit_cost"]),
                            "vat_rate": 0.08,
                            "vat_amount": burst_vat,
                            "voucher_discount_allocated": burst_disc,
                        }
                    )
                    inv_on_hand[(burst_vid, wid)] -= burst_qty
                    inv_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(burst_ts, rng),
                            "variant_id": burst_vid,
                            "warehouse_id": wid,
                            "delta_on_hand": -burst_qty,
                            "delta_reserved": 0,
                            "reason": "ORDER_FULFILLED",
                            "ref_id": burst_oid,
                            "created_at": burst_ts.isoformat(),
                        }
                    )
                    burst_att_id = uuidv7_deterministic(burst_ts + timedelta(seconds=2), rng)
                    payment_attempts_rows.append(
                        {
                            "id": burst_att_id,
                            "order_id": burst_oid,
                            "provider": "PAYOS",
                            "payos_order_code": payos_code,
                            "idempotency_key": f"idem-{burst_oid}",
                            "amount_vnd": burst_total,
                            "status": PaymentAttemptStatus.SUCCEEDED.value,
                            "created_at": burst_ts.isoformat(),
                        }
                    )
                    payment_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(burst_ts + timedelta(seconds=3), rng),
                            "order_id": burst_oid,
                            "attempt_id": burst_att_id,
                            "entry_type": "CAPTURE",
                            "signed_amount_vnd": burst_total,
                            "created_at": burst_ts.isoformat(),
                        }
                    )
                    day_purchase += 1

            # Real H&M purchase event (event_source = 'real_hm' -> safe for RecSys)
            if cur_date >= raw_event_cutoff:
                sess = f"hm-{hm_cid[:10]}-{cur_date.isoformat()}"
                for v, _q in items_list[:2]:
                    user_events_rows.append(
                        {
                            "id": uuidv7_deterministic(ts, rng),
                            "user_id": uid,
                            "session_id": sess,
                            "event_type": "PURCHASE"
                            if status == OrderStatus.COMPLETED.value
                            else "CHECKOUT",
                            "source_surface": channel.lower(),
                            "rec_request_id": None,
                            "variant_id": v["id"],
                            "ip_hmac": ip_h,
                            "event_source": "real_hm",
                            "created_at": ts.isoformat(),
                        }
                    )

            # Periodic audit hash-chain entries (~1,200 anchored governance events)
            if order_seq % 45 == 0:
                _append_audit(
                    cashier_id or admin_id,
                    "ORDER_SETTLED",
                    "order",
                    oid,
                    {"channel": channel, "total_vnd": total_vnd, "status": status},
                    ts,
                )

        # Synthetic BI Funnel (hard-tagged synthetic_funnel, isolated from v_recsys_events)
        n_synth_views = max(20, int(day_purchase * rng.uniform(14.0, 20.0)))
        n_synth_atc = max(5, int(n_synth_views * rng.uniform(0.14, 0.22)))
        n_synth_chk = max(day_purchase, int(n_synth_atc * rng.uniform(0.32, 0.45)))
        day_views += n_synth_views
        day_atc += n_synth_atc
        day_checkout += n_synth_chk

        daily_funnel_rows.append(
            {
                "event_date": cur_date.isoformat(),
                "source_surface": "storefront",
                "event_source": "synthetic_funnel",
                "views_cnt": day_views,
                "atc_cnt": day_atc,
                "checkout_cnt": day_checkout,
                "purchase_cnt": day_purchase,
                "updated_at": datetime(
                    cur_date.year, cur_date.month, cur_date.day, 23, 55, tzinfo=UTC
                ).isoformat(),
            }
        )
        # Emit compact synthetic_funnel sample in last 30 days for live BI dashboard
        if cur_date >= WINDOW_END_DATE - timedelta(days=30):
            ev_dt = datetime(cur_date.year, cur_date.month, cur_date.day, 14, 0, tzinfo=UTC)
            for s_i in range(min(45, max(10, day_purchase))):
                v_rand = all_variants[int(np_rng.integers(0, len(all_variants)))]
                ev_type = "VIEW_PRODUCT" if s_i % 3 != 0 else "ADD_TO_CART"
                user_events_rows.append(
                    {
                        "id": uuidv7_deterministic(ev_dt + timedelta(seconds=s_i), rng),
                        "user_id": None,
                        "session_id": f"bi-{cur_date.isoformat()}-{s_i}",
                        "event_type": ev_type,
                        "source_surface": "storefront",
                        "rec_request_id": None,
                        "variant_id": v_rand["id"],
                        "ip_hmac": _ip_subnet_hmac(f"14.161.{s_i % 250}.0/24", env.ip_hmac_key),
                        "event_source": "synthetic_funnel",
                        "created_at": (ev_dt + timedelta(seconds=s_i)).isoformat(),
                    }
                )

    # 7. Demo Fixtures: HCM-Q1 available=1 (POS lock test), HCM-TD available>=10
    end_dt = datetime(
        WINDOW_END_DATE.year, WINDOW_END_DATE.month, WINDOW_END_DATE.day, 23, 59, tzinfo=UTC
    )
    demo_v = all_variants[0]
    q1_id = warehouse_ids["HCM-Q1"]
    cur_q1 = inv_on_hand.get((demo_v["id"], q1_id), 0)
    if cur_q1 != 1:
        diff = 1 - cur_q1
        inv_on_hand[(demo_v["id"], q1_id)] = 1
        inv_ledger_rows.append(
            {
                "id": uuidv7_deterministic(end_dt, rng),
                "variant_id": demo_v["id"],
                "warehouse_id": q1_id,
                "delta_on_hand": diff,
                "delta_reserved": 0,
                "reason": "DEMO_FIXTURE_CALIBRATION",
                "ref_id": None,
                "created_at": end_dt.isoformat(),
            }
        )

    td_id = warehouse_ids["HCM-TD"]
    cur_td = inv_on_hand.get((demo_v["id"], td_id), 0)
    if cur_td < 15:
        add_td = 15 - cur_td
        inv_on_hand[(demo_v["id"], td_id)] = 15
        inv_ledger_rows.append(
            {
                "id": uuidv7_deterministic(end_dt, rng),
                "variant_id": demo_v["id"],
                "warehouse_id": td_id,
                "delta_on_hand": add_td,
                "delta_reserved": 0,
                "reason": "DEMO_FIXTURE_BOPIS",
                "ref_id": None,
                "created_at": end_dt.isoformat(),
            }
        )

    # Build final inventory_balances strictly reconciled to inventory_ledger
    inv_balances_rows: list[dict[str, Any]] = []
    for (vid, wid), oh in inv_on_hand.items():
        if oh < 0:
            raise RuntimeError(f"Negative inventory detected: {vid} @ {wid} = {oh}")
        inv_balances_rows.append(
            {
                "variant_id": vid,
                "warehouse_id": wid,
                "on_hand": oh,
                "reserved": 0,
                "updated_at": end_dt.isoformat(),
            }
        )

    # Sample active carts & 1 active reservation
    carts_rows = [
        {
            "id": uuidv7_deterministic(end_dt, rng),
            "user_id": cust_uid_map[unique_hm_customers[i]],
            "session_token": f"cart-sess-{i}",
            "items_json": json.dumps(
                [{"variant_id": all_variants[i % len(all_variants)]["id"], "qty": 1}]
            ),
            "updated_at": end_dt.isoformat(),
        }
        for i in range(25)
    ]
    reservations_rows.append(
        {
            "id": uuidv7_deterministic(end_dt, rng),
            "variant_id": all_variants[1]["id"],
            "warehouse_id": td_id,
            "order_id": None,
            "qty": 1,
            "status": "RELEASED",
            "expires_at": (end_dt + timedelta(minutes=15)).isoformat(),
            "created_at": end_dt.isoformat(),
        }
    )

    # Finalize audit hash chain strictly in chronological (created_at, id) order
    audit_rows.sort(key=lambda r: (r["created_at"], r["id"]))
    chain_prev = "0" * 64
    for row in audit_rows:
        row["prev_hash"] = chain_prev
        row["event_hash"] = sha256_hex(
            f"{chain_prev}|{row['actor_id']}|{row['action']}|"
            f"{row['entity_type']}|{row['entity_id']}|{row['payload']}"
        )
        chain_prev = row["event_hash"]

    # Write all processed Parquet tables
    table_map: dict[str, list[dict[str, Any]]] = {
        "categories": categories_rows,
        "products": products_rows,
        "product_variants": variants_rows,
        "product_images": images_rows,
        "users": users_rows,
        "consent_logs": consent_rows,
        "vouchers": vouchers_rows,
        "cms_banners": banners_rows,
        "stock_transfers": transfers_rows,
        "transfer_discrepancies": discrepancies_rows,
        "orders": orders_rows,
        "order_items": order_items_rows,
        "payment_attempts": payment_attempts_rows,
        "payment_ledger": payment_ledger_rows,
        "returns_exchanges": returns_rows,
        "inventory_ledger": inv_ledger_rows,
        "inventory_balances": inv_balances_rows,
        "product_reviews": reviews_rows,
        "user_events": user_events_rows,
        "daily_funnel_agg": daily_funnel_rows,
        "carts": carts_rows,
        "stock_reservations": reservations_rows,
        "audit_events": audit_rows,
        "ml_eval_anomaly_ground_truth": anomaly_gt_rows,
        "ml_eval_recsys_eval_splits": recsys_split_rows,
    }
    counts: dict[str, int] = {}
    for tname, rows in table_map.items():
        _write_table(tname, rows)
        counts[tname] = len(rows)

    # Update golden_sample.json fixture for contract tests
    GOLDEN_FIXTURE_PATH.parent.mkdir(parents=True, exist_ok=True)
    GOLDEN_FIXTURE_PATH.write_text(
        json.dumps(
            {
                "dataset_version": "option-c2-smart-hybrid",
                "window_days": WINDOW_DAYS,
                "window_start": WINDOW_START_DATE.isoformat(),
                "window_end": WINDOW_END_DATE.isoformat(),
                "products_count": len(products_rows),
                "variants_count": len(variants_rows),
                "orders_count": len(orders_rows),
                "reviews_count": len(reviews_rows),
                "anomalies_count": sum(1 for r in anomaly_gt_rows if r["is_anomaly"]),
                "hard_negatives_count": sum(1 for r in anomaly_gt_rows if r["is_hard_negative"]),
                "demo_spu": "KOMA-DEMO-15K",
                "sample_product": products_rows[0],
                "sample_variant": variants_rows[0],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    LOGGER.info(
        "Generated Option C2 tables: orders=%d, items=%d, reviews=%d, anomalies=%d, hard_neg=%d",
        counts["orders"],
        counts["order_items"],
        counts["product_reviews"],
        sum(1 for r in anomaly_gt_rows if r["is_anomaly"]),
        sum(1 for r in anomaly_gt_rows if r["is_hard_negative"]),
    )
    return counts
