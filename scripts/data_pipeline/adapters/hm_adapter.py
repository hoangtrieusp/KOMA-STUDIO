import json
import logging
import math
import random
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import polars as pl

from scripts.data_pipeline.adapters.base import CatalogAdapter, CatalogProduct, ColorSwatch
from scripts.data_pipeline.config import (
    DATA_SEED,
    HM_ARTICLES_URL,
    HM_BASELINE_FIXTURE_PATH,
    HM_IMAGE_URL_TEMPLATE,
    HM_TRANSACTIONS_URL,
    INTERIM_DIR,
    LICENSE_TIER_DEFAULT,
    RAW_DIR,
    SOURCE_ADAPTER_DEFAULT,
    TARGET_REAL_ORDERS,
)

LOGGER = logging.getLogger("koma.data_pipeline.hm_adapter")

HM_CATEGORIES: list[tuple[str, str, int, int, int, str]] = [
    ("ao-thun", "Áo Thun", 50, 199_000, 499_000, "apparel"),
    ("ao-so-mi", "Áo Sơ Mi", 35, 329_000, 749_000, "apparel"),
    ("ao-khoac", "Áo Khoác Nhẹ", 30, 549_000, 1_390_000, "apparel"),
    ("quan-dai", "Quần Dài & Jeans", 40, 399_000, 990_000, "apparel"),
    ("quan-short", "Quần Short", 30, 249_000, 599_000, "apparel"),
    ("vay-dam", "Đầm & Váy", 45, 399_000, 1_290_000, "apparel"),
    ("do-the-thao", "Đồ Thể Thao & Active", 35, 299_000, 849_000, "apparel"),
    ("phu-kien", "Phụ Kiện & Túi", 35, 199_000, 899_000, "one"),
]

ALLOWED_INDEX_GROUPS = {"Ladieswear", "Menswear", "Divided", "Sport"}

EXCLUDED_CLIMATE_RE = re.compile(
    r"\b(?:coat|parka|puffer|down\s+jacket|wool|cashmere|fleece|thermal|snow|ski|"
    r"padded\s+jacket|winter|fur|shearling|bra|brief|boxer|trunk|panties|panty|"
    r"lingerie|underwear|socks?|tights|stockings?|swimwear|bikini|swimsuit|trunks?|"
    r"pyjama|pajama|nightwear|nightdress|robe|bathrobe|slipper|maternity|nursing)\b",
    re.IGNORECASE,
)

MATERIAL_PATTERNS: list[tuple[str, str]] = [
    (r"\borganic\s+cotton\b", "Cotton hữu cơ"),
    (r"\bcotton\b", "Cotton"),
    (r"\blinen\b", "Linen (Vải lanh)"),
    (r"\bviscose\b", "Viscose"),
    (r"\bpolyester\b", "Polyester"),
    (r"\bdenim\b", "Denim"),
    (r"\blyocell\b|\btencel\b", "Tencel / Lyocell"),
    (r"\bmodal\b", "Modal"),
    (r"\bchiffon\b", "Voan (Chiffon)"),
    (r"\bsatin\b", "Lụa Satin"),
    (r"\bsilk\b", "Lụa tơ tằm"),
    (r"\bpolyamide\b|\bnylon\b", "Nylon / Polyamide"),
    (r"\belastane\b|\bspandex\b", "Elastane co giãn"),
    (r"\bjersey\b", "Thun Jersey"),
    (r"\bpoplin\b", "Cotton Poplin"),
    (r"\btwill\b", "Vải Twill"),
    (r"\bcanvas\b", "Vải Canvas"),
    (r"\bleather\b|\bsuede\b", "Da tổng hợp"),
    (r"\bpolyurethane\b|\bpu\b", "Da PU tổng hợp"),
    (r"\bmesh\b", "Vải lưới thoáng khí"),
    (r"\bribbed\b", "Thun gân"),
    (r"\bmetal\b|\balloy\b|\bbrass\b|\bsteel\b|\bzinc\b", "Hợp kim kim loại"),
    (r"\bplastic\b|\bacetate\b|\bacrylic\b|\bresin\b", "Nhựa Acetate / Acrylic"),
    (r"\bstraw\b|\brattan\b", "Cói tự nhiên"),
    (r"\bglass\b|\bcrystal\b|\bpearl\b|\bbead\b", "Đá / Pha lê trang trí"),
    (r"\belastic\b|\brubber\b", "Dây thun đàn hồi"),
]

COLOR_VI_MAP: dict[str, str] = {
    "Black": "Đen",
    "White": "Trắng",
    "Beige": "Be",
    "Blue": "Xanh Navy",
    "Grey": "Xám",
    "Pink": "Hồng Pastel",
    "Green": "Xanh Rêu",
    "Red": "Đỏ Đô",
    "Brown": "Nâu",
    "Khaki green": "Xanh Khaki",
    "Yellow": "Vàng Kem",
    "Orange": "Cam Đất",
    "Mole": "Nâu Xám",
    "Lilac Purple": "Tím Oải Hương",
    "Turquoise": "Xanh Ngọc",
    "Metal": "Bạc Ánh Kim",
    "Yellowish Green": "Xanh Olive",
    "Bluish Green": "Xanh Cổ Vịt",
}

TYPE_VI_MAP: dict[str, str] = {
    "T-shirt": "Áo Thun",
    "Top": "Áo Kiểu",
    "Vest top": "Áo Ba Lỗ",
    "Polo shirt": "Áo Polo",
    "Shirt": "Áo Sơ Mi",
    "Blouse": "Áo Sơ Mi Kiểu",
    "Jacket": "Áo Khoác Nhẹ",
    "Blazer": "Áo Blazer",
    "Cardigan": "Áo Khoác Cardigan",
    "Hoodie": "Áo Hoodie Nhẹ",
    "Sweater": "Áo Dài Tay",
    "Trousers": "Quần Dài",
    "Jeans": "Quần Jeans",
    "Leggings/Tights": "Quần Legging Thể Thao",
    "Shorts": "Quần Short",
    "Dress": "Đầm",
    "Skirt": "Chân Váy",
    "Jumpsuit/Playsuit": "Jumpsuit",
    "Bag": "Túi Xách",
    "Belt": "Thắt Lưng",
    "Cap/peaked": "Mũ Lưỡi Trai",
    "Hat/beanie": "Mũ Thời Trang",
    "Sunglasses": "Kính Mát",
    "Scarf": "Khăn Choàng Nhẹ",
    "Earring": "Khuyên Tai",
    "Necklace": "Dây Chuyền",
    "Hair clip": "Kẹp Tóc",
    "Hair string": "Dây Buộc Tóc",
    "Hair/alice band": "Băng Đô Cài Tóc",
    "Hair ties": "Dây Buộc Tóc",
    "Bracelet": "Vòng Tay",
    "Ring": "Nhẫn Thời Trang",
    "Wallet": "Ví Cầm Tay",
    "Watch": "Đồng Hồ Thời Trang",
    "Gloves": "Găng Tay",
    "Other accessories": "Phụ Kiện Thời Trang",
    "Jewellery set": "Bộ Trang Sức",
    "Umbrella": "Ô Dù Thời Trang",
    "Backpack": "Balo Thời Trang",
    "Tote": "Túi Tote",
    "Shoulder bag": "Túi Đeo Vai",
    "Cross-body bag": "Túi Đeo Chéo",
    "Bumbag": "Túi Bao Tử",
    "Pouch": "Ví Túi Nhỏ",
}

_ACCESSORY_TYPES = frozenset(
    {
        "Bag",
        "Belt",
        "Cap/peaked",
        "Hat/beanie",
        "Sunglasses",
        "Scarf",
        "Earring",
        "Necklace",
        "Hair clip",
        "Hair string",
        "Hair/alice band",
        "Hair ties",
        "Bracelet",
        "Ring",
        "Wallet",
        "Watch",
        "Gloves",
        "Other accessories",
        "Jewellery set",
        "Umbrella",
        "Backpack",
        "Tote",
        "Shoulder bag",
        "Cross-body bag",
        "Bumbag",
        "Pouch",
    }
)

PATTERN_VI_MAP: dict[str, str] = {
    "Solid": "Trơn Tối Giản",
    "Stripe": "Kẻ Sọc",
    "All over pattern": "Họa Tiết Toàn Thân",
    "Melange": "Dệt Melange",
    "Denim": "Denim Wash",
    "Check": "Kẻ Caro",
    "Placement print": "In Graphic",
    "Floral": "Họa Tiết Hoa",
    "Dot": "Chấm Bi",
    "Colour blocking": "Phối Màu",
    "Rib": "Gân Nổi",
}


def _slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return cleaned[:44] or "item"


def _round_vnd(val: float) -> int:
    return max(99_000, int(round(val / 1000.0)) * 1000)


def _extract_materials(detail_desc: str) -> list[str]:
    found: list[str] = []
    for pattern, vi_label in MATERIAL_PATTERNS:
        if re.search(pattern, detail_desc, re.IGNORECASE) and vi_label not in found:
            found.append(vi_label)
    return found[:4]


def _classify_hm_category(row: dict[str, Any]) -> str | None:
    if row.get("index_group_name") not in ALLOWED_INDEX_GROUPS:
        return None
    blob = " ".join(
        str(row.get(k) or "")
        for k in (
            "prod_name",
            "product_type_name",
            "product_group_name",
            "garment_group_name",
            "section_name",
            "detail_desc",
        )
    )
    if EXCLUDED_CLIMATE_RE.search(blob):
        return None

    ptype = str(row.get("product_type_name") or "").lower()
    pgroup = str(row.get("product_group_name") or "").lower()
    ggroup = str(row.get("garment_group_name") or "").lower()
    igroup = str(row.get("index_group_name") or "")

    if igroup == "Sport" or "sport" in ggroup:
        if any(
            k in ptype
            for k in ("t-shirt", "top", "shorts", "trousers", "legging", "jacket", "hoodie")
        ):
            return "do-the-thao"
        return None
    if pgroup == "accessories" or ptype in (
        "bag",
        "belt",
        "sunglasses",
        "cap/peaked",
        "hat/beanie",
        "scarf",
    ):
        return "phu-kien"
    if ptype in ("dress", "skirt", "jumpsuit/playsuit"):
        return "vay-dam"
    if ptype == "shorts":
        return "quan-short"
    if ptype in ("trousers", "jeans"):
        return "quan-dai"
    if ptype in ("jacket", "blazer", "cardigan", "hoodie"):
        return "ao-khoac"
    if ptype in ("shirt", "blouse"):
        return "ao-so-mi"
    if ptype in ("t-shirt", "top", "vest top", "polo shirt"):
        return "ao-thun"
    return None


def _localize_strict(
    prod_name: str,
    ptype: str,
    pattern: str,
    color_en: str,
    index_group: str,
    detail_desc: str,
    category_slug: str = "",
) -> tuple[str, str, list[str], str]:
    materials = _extract_materials(detail_desc)
    is_accessory = (
        category_slug == "phu-kien"
        or ptype in _ACCESSORY_TYPES
        or "hair" in ptype.lower()
        or "bag" in ptype.lower()
    )
    default_type_vi = "Phụ Kiện Thời Trang" if is_accessory else "Trang Phục Thời Trang"
    type_vi = TYPE_VI_MAP.get(ptype, default_type_vi)
    pat_vi = PATTERN_VI_MAP.get(pattern, "Thiết Kế Hiện Đại")
    col_vi = COLOR_VI_MAP.get(color_en, "Trung Tính")
    gender_vi = (
        "Nữ"
        if ptype in ("Dress", "Skirt", "Jumpsuit/Playsuit")
        else (
            "Nam"
            if index_group == "Menswear"
            else ("Nữ" if index_group == "Ladieswear" else "Unisex")
        )
    )
    clean_code = re.sub(r"\b(?:DIV|LP|RW|HW|LW)\b", "", prod_name)
    clean_code = re.sub(r"[^A-Za-z0-9 ]+", "", clean_code)
    clean_code = re.sub(r"\s+", " ", clean_code).strip()[:28]
    name_vi = f"{type_vi} {gender_vi} KOMA {clean_code} ({pat_vi})"

    if materials:
        mat_phrase = f"Chất liệu: {', '.join(materials)}."
    elif is_accessory:
        mat_phrase = "Thiết kế phụ kiện tối giản, hoàn thiện tinh gọn dễ phối hằng ngày."
    else:
        mat_phrase = "Thiết kế hướng đến sự thoáng nhẹ, phù hợp thời tiết nhiệt đới Việt Nam."
    fit_hints: list[str] = []
    low_desc = detail_desc.lower()
    if "relaxed" in low_desc or "oversized" in low_desc or "loose" in low_desc:
        fit_hints.append("phom rộng thoải mái")
    elif "slim" in low_desc or "fitted" in low_desc:
        fit_hints.append("phom ôm gọn tôn dáng")
    elif "regular" in low_desc:
        fit_hints.append("phom tiêu chuẩn dễ phối")
    if "pocket" in low_desc:
        fit_hints.append("có túi tiện lợi")
    if "zip" in low_desc or "button" in low_desc:
        fit_hints.append("chi tiết khóa/cúc tinh gọn")

    fit_str = f" Đặc điểm nổi bật: {', '.join(fit_hints)}." if fit_hints else ""
    desc_vi = (
        f"{type_vi} {gender_vi} phong cách {pat_vi.lower()}, tông màu chủ đạo {col_vi}. "
        f"{mat_phrase}{fit_str}"
    )
    source_span = (detail_desc or prod_name)[:240]
    return name_vi[:120], desc_vi, materials, source_span


def _download_if_missing(url: str, dest: Path) -> Path:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 1_000_000:
        return dest
    tmp = dest.with_suffix(".tmp")
    with httpx.Client(timeout=600.0, follow_redirects=True) as client:
        with client.stream("GET", url) as resp:
            resp.raise_for_status()
            with tmp.open("wb") as fh:
                for chunk in resp.iter_bytes(4 * 1024 * 1024):
                    fh.write(chunk)
    tmp.replace(dest)
    return dest


def _gini(values: np.ndarray) -> float:
    arr = np.sort(np.asarray(values, dtype=np.float64))
    arr = arr[arr >= 0]
    if arr.size == 0 or arr.sum() == 0:
        return 0.0
    n = arr.size
    idx = np.arange(1, n + 1, dtype=np.float64)
    return float((2.0 * np.sum(idx * arr) / (n * np.sum(arr))) - (n + 1.0) / n)


class HMHybridAdapter(CatalogAdapter):
    adapter_name = SOURCE_ADAPTER_DEFAULT
    license_tier = LICENSE_TIER_DEFAULT

    def extract_catalog_and_transactions(self) -> tuple[list[CatalogProduct], str]:
        INTERIM_DIR.mkdir(parents=True, exist_ok=True)
        articles_path = _download_if_missing(HM_ARTICLES_URL, RAW_DIR / "hm_articles.parquet")
        tx_path = _download_if_missing(HM_TRANSACTIONS_URL, RAW_DIR / "hm_transactions.parquet")

        articles_df = pl.read_parquet(articles_path).with_columns(
            pl.col("article_id").cast(pl.String).str.zfill(10),
            pl.col("product_code").cast(pl.String),
        )

        # 1. Climate & VN category filtering
        cat_rows: list[tuple[str, str, str]] = []
        article_meta: dict[str, dict[str, Any]] = {}
        for row in articles_df.iter_rows(named=True):
            cat = _classify_hm_category(row)
            if cat is not None:
                aid = row["article_id"]
                pcode = row["product_code"]
                cat_rows.append((aid, pcode, cat))
                article_meta[aid] = row

        eligible_df = pl.DataFrame(
            cat_rows,
            schema={"article_id": pl.String, "product_code": pl.String, "category_slug": pl.String},
            orient="row",
        )
        LOGGER.info("Eligible climate-filtered H&M articles: %d", len(eligible_df))

        # 2. Scan last 540 days of H&M real transactions (2019-04-01 -> 2020-09-22)
        tx_filtered = (
            pl.scan_parquet(tx_path)
            .filter(pl.col("t_dat") >= "2019-04-01")
            .with_columns(pl.col("article_id").cast(pl.String).str.zfill(10))
            .join(eligible_df.lazy(), on="article_id", how="inner")
            .collect()
        )
        LOGGER.info("Filtered 540d H&M transactions: %d rows", len(tx_filtered))

        # 3. Rank product_codes by real transaction volume & multi-item basket density
        pcode_stats = (
            tx_filtered.group_by(["product_code", "category_slug"])
            .agg(
                pl.len().alias("tx_cnt"),
                pl.col("customer_id").n_unique().alias("cust_cnt"),
                pl.col("price").mean().alias("mean_price"),
            )
            .filter(pl.col("tx_cnt") >= 40)
        )

        rng = random.Random(DATA_SEED)
        selected_pcodes: list[tuple[str, str, float]] = []
        for slug, _name, quota, _lo, _hi, _sz in HM_CATEGORIES:
            sub = pcode_stats.filter(pl.col("category_slug") == slug).sort(
                ["tx_cnt", "product_code"], descending=[True, False]
            )
            n_sub = len(sub)
            if n_sub < quota:
                raise RuntimeError(f"Category {slug} has only {n_sub} product_codes, need {quota}")
            n_head = max(1, int(round(quota * 0.20)))
            n_mid = max(1, int(round(quota * 0.50)))
            n_tail = quota - n_head - n_mid

            head_pool = sub.slice(0, min(n_sub, n_head * 2)).to_dicts()
            mid_start = min(n_sub - 1, n_head * 2)
            mid_len = max(n_mid, min(n_sub - mid_start, n_mid * 4))
            mid_pool = sub.slice(mid_start, mid_len).to_dicts()
            tail_start = min(n_sub - 1, mid_start + mid_len)
            tail_len = max(n_tail, min(n_sub - tail_start, n_tail * 5))
            tail_pool = sub.slice(tail_start, tail_len).to_dicts()

            rng.shuffle(head_pool)
            rng.shuffle(mid_pool)
            rng.shuffle(tail_pool)
            picked = head_pool[:n_head] + mid_pool[:n_mid] + tail_pool[:n_tail]
            if len(picked) < quota:
                used_set = {p["product_code"] for p in picked}
                extra = [p for p in sub.to_dicts() if p["product_code"] not in used_set]
                picked.extend(extra[: quota - len(picked)])

            for item in picked[:quota]:
                selected_pcodes.append(
                    (slug, item["product_code"], float(item["mean_price"] or 0.03))
                )

        pcode_set = {pc for _, pc, _ in selected_pcodes}
        tx_sub = tx_filtered.filter(pl.col("product_code").is_in(list(pcode_set)))

        # 4. Deduplicate real color swatches per product_code (keep 1-3 colors >=10% share)
        aid_counts = (
            tx_sub.group_by(["product_code", "article_id"])
            .agg(pl.len().alias("cnt"))
            .sort(["product_code", "cnt", "article_id"], descending=[False, True, False])
        )
        pcode_aids: dict[str, list[tuple[str, int]]] = defaultdict(list)
        for r in aid_counts.iter_rows(named=True):
            pcode_aids[r["product_code"]].append((r["article_id"], int(r["cnt"])))

        # Within-category price quantiles for realistic VND mapping
        cat_prices: dict[str, list[float]] = defaultdict(list)
        for slug, _pc, mp in selected_pcodes:
            cat_prices[slug].append(mp)
        cat_bounds = {slug: (lo, hi, sz) for slug, _n, _q, lo, hi, sz in HM_CATEGORIES}

        catalog: list[CatalogProduct] = []
        valid_article_ids: set[str] = set()
        # Reserve 8 cold-start products across categories (last 1 per category)
        cold_start_seqs = {50, 85, 115, 155, 185, 230, 265, 300}

        for seq, (slug, pcode, mean_price) in enumerate(selected_pcodes, start=1):
            aids = pcode_aids.get(pcode, [])
            if not aids:
                continue
            total_cnt = sum(c for _, c in aids)
            swatches: list[ColorSwatch] = []
            seen_colors: set[str] = set()
            for aid, cnt in aids:
                meta = article_meta.get(aid)
                if not meta:
                    continue
                col_en = str(meta.get("perceived_colour_master_name") or "Black")
                if col_en in seen_colors:
                    continue
                share = cnt / max(1, total_cnt)
                if len(swatches) >= 1 and share < 0.10:
                    continue
                seen_colors.add(col_en)
                col_vi = COLOR_VI_MAP.get(col_en, "Đen")
                swatches.append(
                    ColorSwatch(
                        article_id=aid,
                        color_en=col_en,
                        color_vi=col_vi,
                        image_url=HM_IMAGE_URL_TEMPLATE.format(prefix=aid[:3], aid=aid),
                        tx_share=round(share, 4),
                        is_primary=len(swatches) == 0,
                    )
                )
                valid_article_ids.add(aid)
                if len(swatches) >= 3:
                    break

            if not swatches:
                continue
            primary_meta = article_meta[swatches[0].article_id]
            name_vi, desc_vi, materials, source_span = _localize_strict(
                str(primary_meta.get("prod_name") or f"Item {seq}"),
                str(primary_meta.get("product_type_name") or ""),
                str(primary_meta.get("graphical_appearance_name") or "Solid"),
                swatches[0].color_en,
                str(primary_meta.get("index_group_name") or "Ladieswear"),
                str(primary_meta.get("detail_desc") or ""),
                category_slug=slug,
            )

            lo_vnd, hi_vnd, sz_scheme = cat_bounds[slug]
            prices_sorted = sorted(cat_prices[slug])
            rank_pct = (
                prices_sorted.index(mean_price) / max(1, len(prices_sorted) - 1)
                if len(prices_sorted) > 1
                else 0.5
            )
            is_demo_15k = seq == 1
            if is_demo_15k:
                list_vnd = 25_000
                sale_vnd = 15_000
                cost_vnd = 8_000
                spu_code = "KOMA-DEMO-15K"
                prod_slug = "koma-demo-15k"
                name_vi = "Áo Thun Basic KOMA Demo 15K"
            else:
                list_vnd = _round_vnd(lo_vnd + rank_pct * (hi_vnd - lo_vnd))
                sale_mult = rng.choice([1.0, 1.0, 0.95, 0.90, 0.85])
                sale_vnd = _round_vnd(list_vnd * sale_mult)
                cost_vnd = _round_vnd(sale_vnd * rng.uniform(0.45, 0.55))
                spu_code = f"KOMA-{seq:04d}"
                prod_slug = (
                    f"{slug}-{_slugify(str(primary_meta.get('prod_name') or pcode))}-{seq:03d}"
                )

            catalog.append(
                CatalogProduct(
                    seq=seq,
                    external_ref=pcode,
                    product_code=pcode,
                    category_slug=slug,
                    spu_code=spu_code,
                    slug=prod_slug,
                    name_vi=name_vi,
                    description_vi=desc_vi,
                    extracted_materials=materials,
                    source_span_en=source_span,
                    hm_mean_price=mean_price,
                    list_price_vnd=list_vnd,
                    sale_price_vnd=sale_vnd,
                    unit_cost_vnd=cost_vnd,
                    size_scheme=(
                        "shoes"
                        if sz_scheme == "shoes"
                        else ("one" if sz_scheme == "one" else "apparel")
                    ),
                    swatches=swatches,
                    license_tier=self.license_tier,
                    source_adapter=self.adapter_name,
                    is_demo_15k=is_demo_15k,
                    is_cold_start=(seq in cold_start_seqs),
                )
            )

        # 5. Iterative (k_u=4, k_i=15)-core extraction on selected articles
        tx_core = tx_sub.filter(pl.col("article_id").is_in(list(valid_article_ids)))
        for _ in range(5):
            u_ok = (
                tx_core.group_by("customer_id")
                .len()
                .filter(pl.col("len") >= 4)
                .select("customer_id")
            )
            tx_core = tx_core.join(u_ok, on="customer_id", how="inner")
            i_ok = (
                tx_core.group_by("product_code")
                .len()
                .filter(pl.col("len") >= 15)
                .select("product_code")
            )
            tx_core = tx_core.join(i_ok, on="product_code", how="inner")

        # 6. User-level 10-decile stratified sampling to hit ~TARGET_REAL_ORDERS baskets
        baskets_per_user = (
            tx_core.select(["customer_id", "t_dat"])
            .unique()
            .group_by("customer_id")
            .len()
            .rename({"len": "n_baskets"})
            .sort(["n_baskets", "customer_id"])
        )
        total_baskets = int(baskets_per_user["n_baskets"].sum())
        sample_ratio = min(1.0, TARGET_REAL_ORDERS / max(1, total_baskets))
        n_users = len(baskets_per_user)
        user_rows = baskets_per_user.to_dicts()
        selected_users: list[str] = []
        decile_size = max(1, math.ceil(n_users / 10))
        for d in range(10):
            chunk = user_rows[d * decile_size : (d + 1) * decile_size]
            rng.shuffle(chunk)
            k = max(1, int(round(len(chunk) * sample_ratio)))
            selected_users.extend(r["customer_id"] for r in chunk[:k])

        tx_sampled = tx_core.filter(pl.col("customer_id").is_in(selected_users)).sort(
            ["t_dat", "customer_id", "article_id"]
        )
        sampled_path = INTERIM_DIR / "hm_sampled_transactions.parquet"
        tx_sampled.write_parquet(sampled_path)

        # 7. Export H&M Real Baseline Metrics for Statistical Fidelity Gates
        baskets_df = (
            tx_sampled.group_by(["customer_id", "t_dat"])
            .agg(
                pl.len().alias("basket_size"),
                pl.col("product_code").unique().alias("pcodes"),
            )
            .sort(["customer_id", "t_dat"])
        )
        basket_sizes = baskets_df["basket_size"].to_list()
        pcode_vols = tx_sampled.group_by("product_code").len()["len"].to_numpy()
        pair_counts: Counter[tuple[str, str]] = Counter()
        for pcs in baskets_df["pcodes"].to_list():
            if len(pcs) >= 2:
                spcs = sorted(pcs)[:10]
                for i in range(len(spcs)):
                    for j in range(i + 1, len(spcs)):
                        pair_counts[(spcs[i], spcs[j])] += 1

        daily_counts = tx_sampled.group_by("t_dat").len()["len"].to_numpy().astype(np.float64)
        top_pairs_sorted = sorted(
            pair_counts.items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1])
        )[:120]
        baseline = {
            "n_products": len(catalog),
            "n_swatches": sum(len(p.swatches) for p in catalog),
            "n_users": len(selected_users),
            "n_baskets": len(baskets_df),
            "n_line_items": len(tx_sampled),
            "multi_item_pct": round(
                100.0 * sum(1 for b in basket_sizes if b >= 2) / max(1, len(basket_sizes)), 2
            ),
            "zipf_gini": round(_gini(pcode_vols), 4),
            "basket_size_sample": basket_sizes[:25_000],
            "top_cooccur_pairs": [
                {"pair": f"{a}|{b}", "count": int(c)} for (a, b), c in top_pairs_sorted
            ],
            "daily_mean": round(float(np.mean(daily_counts)), 2) if daily_counts.size else 0.0,
            "daily_fano": round(float(np.var(daily_counts) / max(1e-6, np.mean(daily_counts))), 3)
            if daily_counts.size
            else 0.0,
        }
        HM_BASELINE_FIXTURE_PATH.parent.mkdir(parents=True, exist_ok=True)
        HM_BASELINE_FIXTURE_PATH.write_text(
            json.dumps(baseline, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        LOGGER.info(
            "Extracted H&M C2 subgraph: %d SP, %d swatches, %d users, %d baskets "
            "(multi=%.1f%%, gini=%.3f)",
            baseline["n_products"],
            baseline["n_swatches"],
            baseline["n_users"],
            baseline["n_baskets"],
            baseline["multi_item_pct"],
            baseline["zipf_gini"],
        )
        return catalog, str(sampled_path)
