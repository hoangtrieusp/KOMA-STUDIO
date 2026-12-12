import hashlib
import hmac
import json
import logging
import random
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any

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

from scripts.data_pipeline.config import (
    DATA_SEED,
    GOLDEN_FIXTURE_PATH,
    PROCESSED_DIR,
    TARGET_VARIANTS,
    WINDOW_DAYS,
    WINDOW_END_DATE,
    WINDOW_START_DATE,
    PipelineEnv,
    hamilton_allocate,
    make_ean13_vn,
    sha256_hex,
    uuidv7_deterministic,
)
from scripts.data_pipeline.media_pipeline import CATEGORIES

LOGGER = logging.getLogger("koma.data_pipeline.causal")

COLORS = ("Đen", "Trắng", "Be", "Xanh Navy", "Xám", "Nâu")
SIZES_APPAREL = ("S", "M", "L", "XL")
SIZES_SHOES = ("38", "39", "40", "41", "42")
SIZES_ONE = ("FREE",)
COMPLEMENTARY_GROUPS: dict[str, tuple[str, ...]] = {
    "ao-thun": ("quan-dai", "giay-dep", "phu-kien", "tui-xach"),
    "ao-so-mi": ("quan-dai", "vay-dam", "giay-dep", "tui-xach"),
    "ao-khoac": ("ao-thun", "quan-dai", "giay-dep"),
    "quan-dai": ("ao-thun", "ao-so-mi", "giay-dep", "phu-kien"),
    "vay-dam": ("giay-dep", "tui-xach", "phu-kien"),
    "giay-dep": ("ao-thun", "quan-dai", "phu-kien"),
    "tui-xach": ("vay-dam", "ao-so-mi", "phu-kien"),
    "phu-kien": ("ao-thun", "quan-dai", "tui-xach"),
}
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
VN_PREFIXES = (
    "090",
    "091",
    "093",
    "094",
    "096",
    "097",
    "098",
    "032",
    "035",
    "038",
    "070",
    "083",
    "086",
)
REVIEW_GOOD = (
    "Vải mềm mịn, form chuẩn đẹp đúng như hình.",
    "Giao hàng nhanh, đóng gói cẩn thận, mặc rất tôn dáng.",
    "Chất lượng vượt mong đợi so với tầm giá, sẽ ủng hộ tiếp.",
    "Đường may chắc chắn, màu sắc trung thực.",
)
REVIEW_MID = (
    "Hàng ổn trong tầm giá, giao hơi chậm 1 ngày.",
    "Form hơi rộng nhẹ nhưng chất vải thoáng mát.",
)
REVIEW_LOW = (
    "Màu thực tế hơi lệch nhẹ so với ảnh chụp.",
    "Size hơi nhỏ hơn bảng đo, cần đổi lên 1 size.",
)


def _ip_subnet_hmac(subnet: str, key: str) -> str:
    return hmac.new(key.encode("utf-8"), subnet.encode("utf-8"), hashlib.sha256).hexdigest()


def _write_table(name: str, rows: list[dict[str, Any]]) -> None:
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    path = PROCESSED_DIR / f"{name}.parquet"
    pl.DataFrame(rows, infer_schema_length=None).write_parquet(path)


def generate_all_tables(
    env: PipelineEnv,
    catalog_media: list[dict[str, Any]],
    warehouse_ids: dict[str, str],
) -> dict[str, int]:
    rng = random.Random(DATA_SEED)
    base_dt = datetime(
        WINDOW_START_DATE.year, WINDOW_START_DATE.month, WINDOW_START_DATE.day, 1, 0, tzinfo=UTC
    )
    end_dt = datetime(
        WINDOW_END_DATE.year, WINDOW_END_DATE.month, WINDOW_END_DATE.day, 16, 0, tzinfo=UTC
    )

    cat_price_map: dict[str, tuple[int, int]] = {c[0]: (c[4], c[5]) for c in CATEGORIES}
    categories_rows: list[dict[str, Any]] = []
    cat_id_by_slug: dict[str, str] = {}
    for slug, name, _kw, _q, _lo, _hi in CATEGORIES:
        cid = uuidv7_deterministic(base_dt, rng)
        cat_id_by_slug[slug] = cid
        categories_rows.append(
            {"id": cid, "slug": slug, "name": name, "parent_id": None, "created_at": base_dt}
        )

    products_rows: list[dict[str, Any]] = []
    variants_rows: list[dict[str, Any]] = []
    images_rows: list[dict[str, Any]] = []
    variants_by_cat: dict[str, list[dict[str, Any]]] = defaultdict(list)
    product_cat_by_id: dict[str, str] = {}

    variant_counts = [3] * len(catalog_media)
    extra = TARGET_VARIANTS - sum(variant_counts)
    for i in range(1, extra + 1):
        variant_counts[i] = 4

    ean_seq = 1
    for idx, item in enumerate(catalog_media):
        pid = uuidv7_deterministic(base_dt + timedelta(minutes=idx), rng)
        c_slug = item["category_slug"]
        product_cat_by_id[pid] = c_slug
        products_rows.append(
            {
                "id": pid,
                "category_id": cat_id_by_slug[c_slug],
                "spu_code": item["spu_code"],
                "slug": item["slug"],
                "name": item["name"],
                "description": item["description"],
                "embedding_model_version": "siglip-v0",
                "is_active": True,
                "created_at": base_dt + timedelta(minutes=idx),
            }
        )
        images_rows.append(
            {
                "id": uuidv7_deterministic(base_dt + timedelta(minutes=idx), rng),
                "product_id": pid,
                "image_key": item["image_key"],
                "sort_order": 0,
                "is_primary": True,
            }
        )

        lo, hi = cat_price_map[c_slug]
        base_sale = 15_000 if item["is_demo_15k"] else (rng.randrange(lo, hi + 1, 10_000))
        base_list = (
            25_000 if item["is_demo_15k"] else base_sale + rng.choice((0, 50_000, 100_000, 150_000))
        )
        base_cost = (
            7_000
            if item["is_demo_15k"]
            else int((base_sale * rng.uniform(0.38, 0.52)) // 1000 * 1000)
        )

        size_pool = (
            SIZES_SHOES
            if c_slug == "giay-dep"
            else (SIZES_ONE if c_slug in ("tui-xach", "phu-kien") else SIZES_APPAREL)
        )
        n_vars = variant_counts[idx]
        picked_colors = rng.sample(COLORS, k=min(len(COLORS), 2))
        combos = [(c, s) for c in picked_colors for s in size_pool]
        if len(combos) < n_vars:
            combos = [(c, s) for c in COLORS for s in size_pool]
        for v_i, (color, size) in enumerate(combos[:n_vars], start=1):
            vid = uuidv7_deterministic(base_dt + timedelta(minutes=idx, seconds=v_i), rng)
            v_row = {
                "id": vid,
                "product_id": pid,
                "sku": f"{item['spu_code']}-{v_i:02d}",
                "ean13": make_ean13_vn(ean_seq),
                "color": color,
                "size": size,
                "list_price": base_list,
                "sale_price": base_sale,
                "unit_cost": base_cost,
                "vat_rate": 0.08,
                "is_active": True,
                "created_at": base_dt + timedelta(minutes=idx, seconds=v_i),
            }
            ean_seq += 1
            variants_rows.append(v_row)
            variants_by_cat[c_slug].append(v_row)

    users_rows: list[dict[str, Any]] = []
    consent_rows: list[dict[str, Any]] = []
    staff_by_branch: dict[str, list[str]] = defaultdict(list)
    staff_specs = [
        ("admin@koma.studio", UserRole.SUPER_ADMIN.value, None, "Quản Trị KOMA"),
        ("mgr.q1@koma.studio", UserRole.STORE_MANAGER.value, "HCM-Q1", "Trần Minh Quản Lý Q1"),
        ("mgr.td@koma.studio", UserRole.STORE_MANAGER.value, "HCM-TD", "Lê Thảo Quản Lý TĐ"),
        ("mgr.hn@koma.studio", UserRole.STORE_MANAGER.value, "HN-CG", "Phạm Hải Quản Lý HN"),
        ("pos1.q1@koma.studio", UserRole.POS_STAFF.value, "HCM-Q1", "Nguyễn An POS Q1"),
        ("pos2.q1@koma.studio", UserRole.POS_STAFF.value, "HCM-Q1", "Hoàng Bình POS Q1"),
        ("pos1.td@koma.studio", UserRole.POS_STAFF.value, "HCM-TD", "Vũ Châu POS TĐ"),
        ("pos2.td@koma.studio", UserRole.POS_STAFF.value, "HCM-TD", "Đặng Dũng POS TĐ"),
        ("pos1.hn@koma.studio", UserRole.POS_STAFF.value, "HN-CG", "Bùi Hà POS HN"),
        ("pos2.hn@koma.studio", UserRole.POS_STAFF.value, "HN-CG", "Phan Linh POS HN"),
    ]
    pw_placeholder = sha256_hex("koma-phase1-seed-password")
    phone_counter = 100_000
    for s_idx, (email, role, wh_code, full_name) in enumerate(staff_specs):
        uid = uuidv7_deterministic(base_dt + timedelta(seconds=s_idx), rng)
        raw_phone = f"090{phone_counter + s_idx:07d}"
        users_rows.append(
            {
                "id": uid,
                "email": email,
                "phone_hmac": compute_phone_hmac(raw_phone, env.pii_hmac_key),
                "password_hash": pw_placeholder,
                "full_name": full_name,
                "role": role,
                "branch_id": warehouse_ids[wh_code] if wh_code else None,
                "is_anonymized": False,
                "anonymized_at": None,
                "created_at": base_dt,
            }
        )
        if role == UserRole.POS_STAFF.value and wh_code:
            staff_by_branch[wh_code].append(uid)

    flagged_pos_staff_id = staff_by_branch["HCM-Q1"][1]
    customer_ids: list[str] = []
    customer_style: dict[str, str] = {}
    cat_slugs = [c[0] for c in CATEGORIES]
    for c_i in range(1, 1501):
        c_dt = base_dt + timedelta(hours=rng.randint(0, 240))
        uid = uuidv7_deterministic(c_dt, rng)
        prefix = VN_PREFIXES[c_i % len(VN_PREFIXES)]
        raw_phone = f"{prefix}{200_000 + c_i:07d}"
        full_name = f"{rng.choice(VN_FIRST)} {rng.choice(VN_MID)} {rng.choice(VN_LAST)}"
        users_rows.append(
            {
                "id": uid,
                "email": f"khach{c_i:04d}@koma-demo.vn",
                "phone_hmac": compute_phone_hmac(raw_phone, env.pii_hmac_key),
                "password_hash": pw_placeholder,
                "full_name": full_name,
                "role": UserRole.CUSTOMER.value,
                "branch_id": None,
                "is_anonymized": False,
                "anonymized_at": None,
                "created_at": c_dt,
            }
        )
        customer_ids.append(uid)
        customer_style[uid] = rng.choice(cat_slugs)
        subnet = f"14.{rng.randint(160, 240)}.{rng.randint(1, 250)}.0/24"
        consent_rows.append(
            {
                "id": uuidv7_deterministic(c_dt, rng),
                "user_id": uid,
                "purpose": "ORDER_FULFILLMENT_AND_ANALYTICS",
                "granted": True,
                "ip_hmac": _ip_subnet_hmac(subnet, env.ip_hmac_key),
                "created_at": c_dt,
            }
        )

    vouchers_rows = [
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "code": "KOMA10",
            "discount_type": "PERCENT",
            "discount_value": 10,
            "min_order_vnd": 300_000,
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=30),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "code": "KOMA50K",
            "discount_type": "FIXED",
            "discount_value": 50_000,
            "min_order_vnd": 500_000,
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=30),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "code": "KOMA100K",
            "discount_type": "FIXED",
            "discount_value": 100_000,
            "min_order_vnd": 1_000_000,
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=30),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "code": "DOUBLE11",
            "discount_type": "PERCENT",
            "discount_value": 15,
            "min_order_vnd": 400_000,
            "start_at": base_dt,
            "end_at": end_dt,
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "code": "FREESHIP",
            "discount_type": "FIXED",
            "discount_value": 30_000,
            "min_order_vnd": 250_000,
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=30),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "code": "VIP20",
            "discount_type": "PERCENT",
            "discount_value": 20,
            "min_order_vnd": 1_200_000,
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=30),
            "is_active": True,
        },
    ]

    cms_banners_rows = [
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "title": "Bộ Sưu Tập Thu Đông KOMA 2026",
            "image_key": catalog_media[2]["image_key"],
            "target_url": "/catalog/ao-khoac",
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=60),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "title": "Mua Online Nhận Tại Cửa Hàng (BOPIS)",
            "image_key": catalog_media[1]["image_key"],
            "target_url": "/catalog/ao-so-mi",
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=60),
            "is_active": True,
        },
        {
            "id": uuidv7_deterministic(base_dt, rng),
            "title": "Tìm Kiếm Thời Trang Bằng Hình Ảnh AI",
            "image_key": catalog_media[4]["image_key"],
            "target_url": "/visual-search",
            "start_at": base_dt,
            "end_at": end_dt + timedelta(days=60),
            "is_active": True,
        },
    ]

    branch_whs = ("HCM-Q1", "HCM-TD", "HN-CG")
    ledger_rows: list[dict[str, Any]] = []
    stock_on_hand: dict[tuple[str, str], int] = defaultdict(int)
    stock_reserved: dict[tuple[str, str], int] = defaultdict(int)

    def _add_ledger(
        vid: str,
        wh_code: str,
        d_hand: int,
        d_res: int,
        reason: str,
        ref_id: str | None,
        dt: datetime,
    ) -> None:
        wh_id = warehouse_ids[wh_code]
        ledger_rows.append(
            {
                "id": uuidv7_deterministic(dt, rng),
                "variant_id": vid,
                "warehouse_id": wh_id,
                "delta_on_hand": d_hand,
                "delta_reserved": d_res,
                "reason": reason,
                "ref_id": ref_id,
                "created_at": dt,
            }
        )
        stock_on_hand[(vid, wh_id)] += d_hand
        stock_reserved[(vid, wh_id)] += d_res

    for v in variants_rows:
        vid = v["id"]
        _add_ledger(vid, "HUB-HCM", 400, 0, "OPENING_STOCK", None, base_dt)
        for b_code in branch_whs:
            _add_ledger(
                vid, b_code, 180, 0, "OPENING_TRANSFER_IN", None, base_dt + timedelta(minutes=5)
            )

    transfers_rows: list[dict[str, Any]] = []
    discrepancies_rows: list[dict[str, Any]] = []
    anomaly_labels: list[dict[str, Any]] = []
    admin_uid = users_rows[0]["id"]
    for t_i in range(36):
        t_dt = base_dt + timedelta(days=rng.randint(3, WINDOW_DAYS - 5), hours=9)
        dst = branch_whs[t_i % len(branch_whs)]
        tid = uuidv7_deterministic(t_dt, rng)
        transfers_rows.append(
            {
                "id": tid,
                "from_warehouse_id": warehouse_ids["HUB-HCM"],
                "to_warehouse_id": warehouse_ids[dst],
                "status": "RECEIVED",
                "created_by": admin_uid,
                "created_at": t_dt,
            }
        )
        sample_v = rng.choice(variants_rows)
        _add_ledger(sample_v["id"], "HUB-HCM", -10, 0, "TRANSFER_OUT", tid, t_dt)
        _add_ledger(sample_v["id"], dst, 10, 0, "TRANSFER_IN", tid, t_dt + timedelta(hours=6))
        if t_i < 6:
            disc_id = uuidv7_deterministic(t_dt + timedelta(hours=7), rng)
            discrepancies_rows.append(
                {
                    "id": disc_id,
                    "transfer_id": tid,
                    "variant_id": sample_v["id"],
                    "qty_diff": -rng.randint(2, 5),
                    "note": "Thiếu kiểm đếm khi nhập kho chi nhánh",
                    "created_at": t_dt + timedelta(hours=7),
                }
            )
            anomaly_labels.append(
                {
                    "entity_type": "transfer_discrepancy",
                    "entity_id": disc_id,
                    "anomaly_type": "STOCK_DISCREPANCY",
                    "is_injected_anomaly": True,
                }
            )

    demo_oversell_variant = variants_rows[3]
    demo_bopis_variant = variants_rows[4]
    cold_start_product_ids = {p["id"] for p in products_rows[-8:]}

    orders_rows: list[dict[str, Any]] = []
    order_items_rows: list[dict[str, Any]] = []
    payment_attempts_rows: list[dict[str, Any]] = []
    payment_ledger_rows: list[dict[str, Any]] = []
    returns_rows: list[dict[str, Any]] = []
    reviews_rows: list[dict[str, Any]] = []
    events_rows: list[dict[str, Any]] = []
    audit_rows: list[dict[str, Any]] = []

    double_days = {(7, 7), (8, 8), (9, 9), (10, 10), (11, 11), (12, 11)}
    repeat_refunders = set(customer_ids[:12])
    order_seq = 1
    payos_seq = 2026000001
    prev_audit_hash = "0" * 64

    for day_offset in range(WINDOW_DAYS):
        cur_date = WINDOW_START_DATE + timedelta(days=day_offset)
        mult = 1.0
        if cur_date.weekday() >= 5:
            mult *= 1.32
        if (cur_date.month, cur_date.day) in double_days:
            mult *= 2.15
        if day_offset >= 150:
            mult *= 1.15
        n_orders = max(45, int(84 * mult * rng.uniform(0.88, 1.12)))

        for _ in range(n_orders):
            o_dt = datetime(
                cur_date.year,
                cur_date.month,
                cur_date.day,
                rng.randint(8, 22),
                rng.randint(0, 59),
                rng.randint(0, 59),
                tzinfo=UTC,
            )
            oid = uuidv7_deterministic(o_dt, rng)
            uid = rng.choice(customer_ids)
            ch_roll = rng.random()
            if ch_roll < 0.38:
                channel = OrderChannel.WEB.value
                fulfillment = (
                    FulfillmentMethod.BOPIS.value
                    if rng.random() < 0.22
                    else FulfillmentMethod.DELIVERY.value
                )
                wh_code = (
                    rng.choice(branch_whs)
                    if fulfillment == FulfillmentMethod.BOPIS.value
                    else "HUB-HCM"
                )
                cashier_id = None
            elif ch_roll < 0.62:
                channel = OrderChannel.POS.value
                fulfillment = FulfillmentMethod.POS_TAKEAWAY.value
                wh_code = rng.choice(branch_whs)
                cashier_id = rng.choice(staff_by_branch[wh_code])
            elif ch_roll < 0.84:
                channel = OrderChannel.SHOPEE.value
                fulfillment = FulfillmentMethod.DELIVERY.value
                wh_code = "HUB-HCM"
                cashier_id = None
            else:
                channel = OrderChannel.TIKTOK.value
                fulfillment = FulfillmentMethod.DELIVERY.value
                wh_code = "HUB-HCM"
                cashier_id = None

            pref_cat = customer_style[uid]
            primary_v = rng.choice(variants_by_cat[pref_cat])
            chosen_vars = [primary_v]
            if rng.random() < 0.42:
                extra_n = rng.choices((1, 2, 3), weights=(0.65, 0.25, 0.10))[0]
                comp_cats = COMPLEMENTARY_GROUPS[pref_cat]
                seen_vids = {primary_v["id"]}
                for _k in range(extra_n):
                    cand_cat = rng.choice(comp_cats)
                    cand = rng.choice(variants_by_cat[cand_cat])
                    if cand["id"] not in seen_vids:
                        seen_vids.add(cand["id"])
                        chosen_vars.append(cand)

            is_pos_discount_anomaly = (
                channel == OrderChannel.POS.value
                and cashier_id == flagged_pos_staff_id
                and rng.random() < 0.08
            )
            is_spike_anomaly = channel == OrderChannel.WEB.value and rng.random() < 0.004

            line_qtys: list[int] = []
            line_subtotals: list[int] = []
            for v in chosen_vars:
                qty = (
                    rng.randint(6, 10)
                    if is_spike_anomaly
                    else rng.choices((1, 2), weights=(0.86, 0.14))[0]
                )
                line_qtys.append(qty)
                line_subtotals.append(qty * int(v["sale_price"]))

            subtotal_vnd = sum(line_subtotals)
            if is_pos_discount_anomaly:
                discount_amount = int(round(subtotal_vnd * rng.uniform(0.35, 0.50)))
            elif rng.random() < 0.35 and subtotal_vnd >= 300_000:
                discount_amount = min(int(round(subtotal_vnd * 0.10)), 150_000)
            else:
                discount_amount = 0

            shipping_fee_vnd = (
                0
                if fulfillment
                in (FulfillmentMethod.POS_TAKEAWAY.value, FulfillmentMethod.BOPIS.value)
                or subtotal_vnd >= 500_000
                else 30_000
            )
            total_vnd = subtotal_vnd - discount_amount + shipping_fee_vnd

            if channel in (OrderChannel.SHOPEE.value, OrderChannel.TIKTOK.value):
                fee_rate = rng.uniform(0.20, 0.25)
                platform_fee_vnd = int(round(total_vnd * fee_rate))
                platform_tax_vnd = (total_vnd * 15 + 500) // 1000
            else:
                platform_fee_vnd = 0
                platform_tax_vnd = 0

            status_roll = rng.random()
            is_refunder = uid in repeat_refunders
            if status_roll < 0.05:
                status = OrderStatus.CANCELLED.value
                pay_status = OrderPaymentStatus.UNPAID.value
            elif (is_refunder and status_roll < 0.45) or status_roll < 0.092:
                status = OrderStatus.RETURNED.value
                pay_status = OrderPaymentStatus.REFUNDED.value
            elif day_offset >= WINDOW_DAYS - 2 and channel != OrderChannel.POS.value:
                status = OrderStatus.SHIPPING.value
                pay_status = OrderPaymentStatus.PAID.value
            else:
                status = OrderStatus.COMPLETED.value
                pay_status = OrderPaymentStatus.PAID.value

            subnet = f"113.{rng.randint(160, 190)}.{rng.randint(1, 250)}.0/24"
            ip_hmac = _ip_subnet_hmac(subnet, env.ip_hmac_key)
            order_code = f"KOMA-{cur_date.strftime('%y%m%d')}-{order_seq:05d}"
            order_seq += 1

            orders_rows.append(
                {
                    "id": oid,
                    "order_code": order_code,
                    "user_id": uid,
                    "channel": channel,
                    "fulfillment_method": fulfillment,
                    "warehouse_id": warehouse_ids[wh_code],
                    "cashier_id": cashier_id,
                    "status": status,
                    "payment_status": pay_status,
                    "subtotal_vnd": subtotal_vnd,
                    "discount_amount": discount_amount,
                    "shipping_fee_vnd": shipping_fee_vnd,
                    "platform_fee_vnd": platform_fee_vnd,
                    "platform_tax_withheld_vnd": platform_tax_vnd,
                    "total_vnd": total_vnd,
                    "shipping_recipient": "Khách KOMA"
                    if fulfillment == FulfillmentMethod.DELIVERY.value
                    else None,
                    "shipping_address": "TP. Hồ Chí Minh"
                    if fulfillment == FulfillmentMethod.DELIVERY.value
                    else None,
                    "ip_hmac": ip_hmac,
                    "created_at": o_dt,
                }
            )

            allocs = hamilton_allocate(discount_amount, line_subtotals)
            for v, qty, sub, alloc in zip(
                chosen_vars, line_qtys, line_subtotals, allocs, strict=True
            ):
                net_line = max(0, sub - alloc)
                vat_amt = int(round(net_line * 0.08 / 1.08))
                order_items_rows.append(
                    {
                        "id": uuidv7_deterministic(o_dt, rng),
                        "order_id": oid,
                        "variant_id": v["id"],
                        "qty": qty,
                        "unit_price": int(v["sale_price"]),
                        "unit_cost": int(v["unit_cost"]),
                        "vat_rate": 0.08,
                        "vat_amount": vat_amt,
                        "voucher_discount_allocated": alloc,
                    }
                )
                if status != OrderStatus.CANCELLED.value:
                    wh_id = warehouse_ids[wh_code]
                    if stock_on_hand[(v["id"], wh_id)] < qty + 5:
                        _add_ledger(
                            v["id"],
                            wh_code,
                            120,
                            0,
                            "REPLENISH_IN",
                            None,
                            o_dt - timedelta(hours=2),
                        )
                    _add_ledger(v["id"], wh_code, -qty, 0, "ORDER_SALE", oid, o_dt)

            if pay_status in (OrderPaymentStatus.PAID.value, OrderPaymentStatus.REFUNDED.value):
                provider = (
                    "PAYOS"
                    if channel == OrderChannel.WEB.value
                    else ("CASH_POS" if channel == OrderChannel.POS.value else channel)
                )
                attempt_id = uuidv7_deterministic(o_dt + timedelta(seconds=15), rng)
                payos_code = payos_seq if provider == "PAYOS" else None
                if payos_code is not None:
                    payos_seq += 1
                payment_attempts_rows.append(
                    {
                        "id": attempt_id,
                        "order_id": oid,
                        "provider": provider,
                        "payos_order_code": payos_code,
                        "idempotency_key": f"idem-{order_code}",
                        "amount_vnd": total_vnd,
                        "status": PaymentAttemptStatus.REFUNDED.value
                        if pay_status == OrderPaymentStatus.REFUNDED.value
                        else PaymentAttemptStatus.SUCCEEDED.value,
                        "created_at": o_dt + timedelta(seconds=15),
                    }
                )
                payment_ledger_rows.append(
                    {
                        "id": uuidv7_deterministic(o_dt + timedelta(seconds=20), rng),
                        "order_id": oid,
                        "attempt_id": attempt_id,
                        "entry_type": "CAPTURE",
                        "signed_amount_vnd": total_vnd,
                        "created_at": o_dt + timedelta(seconds=20),
                    }
                )
                if platform_fee_vnd > 0:
                    payment_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(o_dt + timedelta(seconds=25), rng),
                            "order_id": oid,
                            "attempt_id": attempt_id,
                            "entry_type": "PLATFORM_FEE",
                            "signed_amount_vnd": -platform_fee_vnd,
                            "created_at": o_dt + timedelta(seconds=25),
                        }
                    )
                if platform_tax_vnd > 0:
                    payment_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(o_dt + timedelta(seconds=26), rng),
                            "order_id": oid,
                            "attempt_id": attempt_id,
                            "entry_type": "PLATFORM_TAX_WITHHELD",
                            "signed_amount_vnd": -platform_tax_vnd,
                            "created_at": o_dt + timedelta(seconds=26),
                        }
                    )

                if status == OrderStatus.RETURNED.value:
                    ret_dt = min(end_dt, o_dt + timedelta(days=rng.randint(1, 5)))
                    is_def = rng.random() < 0.35
                    ret_branch = wh_code if wh_code in branch_whs else rng.choice(branch_whs)
                    returns_rows.append(
                        {
                            "id": uuidv7_deterministic(ret_dt, rng),
                            "order_id": oid,
                            "processed_by": staff_by_branch[ret_branch][0],
                            "branch_warehouse_id": warehouse_ids[ret_branch],
                            "is_defective": is_def,
                            "refund_vnd": total_vnd,
                            "status": "REFUNDED",
                            "created_at": ret_dt,
                        }
                    )
                    payment_ledger_rows.append(
                        {
                            "id": uuidv7_deterministic(ret_dt, rng),
                            "order_id": oid,
                            "attempt_id": attempt_id,
                            "entry_type": "REFUND",
                            "signed_amount_vnd": -total_vnd,
                            "created_at": ret_dt,
                        }
                    )
                    restock_wh = f"{ret_branch}-QUARANTINE" if is_def else ret_branch
                    for v, qty in zip(chosen_vars, line_qtys, strict=True):
                        _add_ledger(v["id"], restock_wh, qty, 0, "RETURN_RESTOCK", oid, ret_dt)

            if is_pos_discount_anomaly:
                anomaly_labels.append(
                    {
                        "entity_type": "order",
                        "entity_id": oid,
                        "anomaly_type": "POS_DISCOUNT_ABUSE",
                        "is_injected_anomaly": True,
                    }
                )
            elif is_spike_anomaly:
                anomaly_labels.append(
                    {
                        "entity_type": "order",
                        "entity_id": oid,
                        "anomaly_type": "ORDER_VALUE_SPIKE",
                        "is_injected_anomaly": True,
                    }
                )
            elif is_refunder and status == OrderStatus.RETURNED.value:
                anomaly_labels.append(
                    {
                        "entity_type": "order",
                        "entity_id": oid,
                        "anomaly_type": "REPEAT_REFUNDER",
                        "is_injected_anomaly": True,
                    }
                )

            if status == OrderStatus.COMPLETED.value and rng.random() < 0.19:
                rev_v = chosen_vars[0]
                if rev_v["product_id"] not in cold_start_product_ids:
                    rev_dt = min(end_dt, o_dt + timedelta(days=rng.randint(1, 7)))
                    rating = rng.choices((5, 4, 3, 2, 1), weights=(0.56, 0.28, 0.10, 0.04, 0.02))[0]
                    comment = rng.choice(
                        REVIEW_GOOD if rating >= 4 else (REVIEW_MID if rating == 3 else REVIEW_LOW)
                    )
                    reviews_rows.append(
                        {
                            "id": uuidv7_deterministic(rev_dt, rng),
                            "product_id": rev_v["product_id"],
                            "user_id": uid,
                            "order_id": oid,
                            "rating": rating,
                            "comment": comment,
                            "verified_purchase": True,
                            "is_approved": True,
                            "created_at": rev_dt,
                        }
                    )

            if channel == OrderChannel.WEB.value or rng.random() < 0.35:
                sess = f"sess-{oid[:13]}"
                v0 = chosen_vars[0]["id"]
                events_rows.append(
                    {
                        "id": uuidv7_deterministic(o_dt - timedelta(minutes=12), rng),
                        "user_id": uid,
                        "session_id": sess,
                        "event_type": "view",
                        "source_surface": "storefront",
                        "rec_request_id": None,
                        "variant_id": v0,
                        "ip_hmac": ip_hmac,
                        "created_at": o_dt - timedelta(minutes=12),
                    }
                )
                events_rows.append(
                    {
                        "id": uuidv7_deterministic(o_dt - timedelta(minutes=6), rng),
                        "user_id": uid,
                        "session_id": sess,
                        "event_type": "add_to_cart",
                        "source_surface": "pdp",
                        "rec_request_id": None,
                        "variant_id": v0,
                        "ip_hmac": ip_hmac,
                        "created_at": o_dt - timedelta(minutes=6),
                    }
                )
                events_rows.append(
                    {
                        "id": uuidv7_deterministic(o_dt - timedelta(minutes=2), rng),
                        "user_id": uid,
                        "session_id": sess,
                        "event_type": "checkout",
                        "source_surface": "checkout",
                        "rec_request_id": None,
                        "variant_id": v0,
                        "ip_hmac": ip_hmac,
                        "created_at": o_dt - timedelta(minutes=2),
                    }
                )
                if status != OrderStatus.CANCELLED.value:
                    events_rows.append(
                        {
                            "id": uuidv7_deterministic(o_dt, rng),
                            "user_id": uid,
                            "session_id": sess,
                            "event_type": "purchase",
                            "source_surface": "checkout",
                            "rec_request_id": None,
                            "variant_id": v0,
                            "ip_hmac": ip_hmac,
                            "created_at": o_dt,
                        }
                    )

    for _b in range(32_000):
        b_day = WINDOW_START_DATE + timedelta(days=rng.randint(0, WINDOW_DAYS - 1))
        b_dt = datetime(
            b_day.year, b_day.month, b_day.day, rng.randint(7, 23), rng.randint(0, 59), tzinfo=UTC
        )
        uid = rng.choice(customer_ids)
        v_id = rng.choice(variants_by_cat[customer_style[uid]])["id"]
        events_rows.append(
            {
                "id": uuidv7_deterministic(b_dt, rng),
                "user_id": uid,
                "session_id": f"browse-{b_day.strftime('%y%m%d')}-{_b:05d}",
                "event_type": "view",
                "source_surface": rng.choice(("storefront", "search", "recsys")),
                "rec_request_id": None,
                "variant_id": v_id,
                "ip_hmac": _ip_subnet_hmac(
                    f"171.{rng.randint(224, 255)}.{rng.randint(1, 250)}.0/24", env.ip_hmac_key
                ),
                "created_at": b_dt,
            }
        )

    q1_id = warehouse_ids["HCM-Q1"]
    cur_q1 = stock_on_hand[(demo_oversell_variant["id"], q1_id)]
    if cur_q1 != 1:
        _add_ledger(
            demo_oversell_variant["id"],
            "HCM-Q1",
            1 - cur_q1,
            0,
            "DEMO_FIXTURE_ADJUST",
            None,
            end_dt,
        )

    td_id = warehouse_ids["HCM-TD"]
    cur_td = stock_on_hand[(demo_bopis_variant["id"], td_id)]
    if cur_td < 15:
        _add_ledger(
            demo_bopis_variant["id"], "HCM-TD", 20 - cur_td, 0, "DEMO_FIXTURE_ADJUST", None, end_dt
        )

    balances_rows: list[dict[str, Any]] = []
    for (vid, wh_id), on_hand in stock_on_hand.items():
        res = stock_reserved[(vid, wh_id)]
        balances_rows.append(
            {
                "variant_id": vid,
                "warehouse_id": wh_id,
                "on_hand": on_hand,
                "reserved": res,
                "updated_at": end_dt,
            }
        )

    carts_rows = [
        {
            "id": uuidv7_deterministic(end_dt - timedelta(hours=i), rng),
            "user_id": customer_ids[i],
            "session_token": f"cart-sess-{i:04d}",
            "items_json": json.dumps(
                [{"variant_id": variants_rows[i % len(variants_rows)]["id"], "qty": 1}]
            ),
            "updated_at": end_dt - timedelta(hours=i),
        }
        for i in range(40)
    ]

    reservations_rows = [
        {
            "id": uuidv7_deterministic(end_dt - timedelta(hours=i + 1), rng),
            "variant_id": variants_rows[(i + 10) % len(variants_rows)]["id"],
            "warehouse_id": warehouse_ids["HUB-HCM"],
            "order_id": None,
            "qty": 1,
            "status": "EXPIRED",
            "expires_at": end_dt - timedelta(minutes=30),
            "created_at": end_dt - timedelta(hours=i + 1),
        }
        for i in range(12)
    ]

    for a_i in range(200):
        a_dt = base_dt + timedelta(hours=a_i * 20)
        payload = {"seq": a_i, "source": "phase1_seed"}
        payload_str = json.dumps(payload, sort_keys=True)
        ev_hash = sha256_hex(f"{prev_audit_hash}|ADMIN_OP|{a_i}|{payload_str}")
        audit_rows.append(
            {
                "id": uuidv7_deterministic(a_dt, rng),
                "actor_id": admin_uid,
                "action": "ADMIN_OP",
                "entity_type": "system",
                "entity_id": None,
                "payload": payload_str,
                "prev_hash": prev_audit_hash,
                "event_hash": ev_hash,
                "created_at": a_dt,
            }
        )
        prev_audit_hash = ev_hash

    tables: dict[str, list[dict[str, Any]]] = {
        "categories": categories_rows,
        "products": products_rows,
        "product_variants": variants_rows,
        "product_images": images_rows,
        "users": users_rows,
        "consent_logs": consent_rows,
        "vouchers": vouchers_rows,
        "cms_banners": cms_banners_rows,
        "stock_transfers": transfers_rows,
        "transfer_discrepancies": discrepancies_rows,
        "orders": orders_rows,
        "order_items": order_items_rows,
        "payment_attempts": payment_attempts_rows,
        "payment_ledger": payment_ledger_rows,
        "returns_exchanges": returns_rows,
        "inventory_ledger": ledger_rows,
        "inventory_balances": balances_rows,
        "product_reviews": reviews_rows,
        "user_events": events_rows,
        "carts": carts_rows,
        "stock_reservations": reservations_rows,
        "audit_events": audit_rows,
    }
    for name, rows in tables.items():
        _write_table(name, rows)
    _write_table("anomaly_labels", anomaly_labels)

    GOLDEN_FIXTURE_PATH.parent.mkdir(parents=True, exist_ok=True)
    golden = {
        "seed": DATA_SEED,
        "window": [WINDOW_START_DATE.isoformat(), WINDOW_END_DATE.isoformat()],
        "demo_fixtures": {
            "demo_15k_spu": "KOMA-DEMO-15K",
            "oversell_variant_sku": demo_oversell_variant["sku"],
            "bopis_variant_sku": demo_bopis_variant["sku"],
            "cold_start_product_count": len(cold_start_product_ids),
        },
        "sample_products": [{k: str(v) for k, v in p.items()} for p in products_rows[:10]],
        "sample_orders": [{k: str(v) for k, v in o.items()} for o in orders_rows[:25]],
    }
    GOLDEN_FIXTURE_PATH.write_text(
        json.dumps(golden, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    counts = {k: len(v) for k, v in tables.items()}
    counts["anomaly_labels"] = len(anomaly_labels)
    LOGGER.info(
        "Generated %d tables (orders=%d, items=%d, events=%d)",
        len(tables),
        len(orders_rows),
        len(order_items_rows),
        len(events_rows),
    )
    return counts
