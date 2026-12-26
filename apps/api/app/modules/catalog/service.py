"""Business logic for the catalog module."""

import math
import re
import time

import asyncpg
from koma_contracts import ErrorCode

from app.core.deps import raise_api_error
from app.modules.catalog import repo
from app.modules.catalog.schemas import (
    BranchAvailabilityItem,
    CategoryOut,
    ImageOut,
    ModulePingResponse,
    ProductDetail,
    ProductListResponse,
    ProductStoreAvailabilityResponse,
    ProductSummary,
    SizeGuideOut,
    SizeGuideRow,
    StockStatus,
    StoreListResponse,
    StoreLocationItem,
    StoreVariantStock,
    VariantLookup,
    VariantOut,
)

_EAN13_RE = re.compile(r"[0-9]{13}")
# Warehouses table has no BOPIS flag; per ADR-07 only HCM-TD supports click & collect.
_BOPIS_CODES = frozenset({"HCM-TD"})
_STORE_PHONES: dict[str, str] = {
    "HCM-Q1": "028 3822 6868",
    "HCM-TD": "028 3722 8686",
    "HN-CG": "024 3795 6868",
    "HUB-HCM": "1900 6868",
}
_STORE_CITIES: dict[str, str] = {
    "HCM-Q1": "TP. Hồ Chí Minh",
    "HCM-TD": "TP. Hồ Chí Minh",
    "HN-CG": "Hà Nội",
    "HUB-HCM": "TP. Hồ Chí Minh",
}
_STORE_DISPLAY_NAMES: dict[str, str] = {
    "HCM-Q1": "Chi nhánh Quận 1",
    "HCM-TD": "Chi nhánh Thủ Đức",
    "HN-CG": "Chi nhánh Cầu Giấy",
    "HUB-HCM": "Kho tổng Thủ Đức (Hub)",
    "HCM-Q1-QUARANTINE": "Kho cách ly lỗi Quận 1",
    "HCM-TD-QUARANTINE": "Kho cách ly lỗi Thủ Đức",
}


def format_store_display_name(code: str, raw_name: str) -> str:
    """Return canonical Vietnamese display name with diacritics for known warehouse codes."""
    return _STORE_DISPLAY_NAMES.get(code.strip().upper(), raw_name)
_DEFAULT_RETURN_POLICY = (
    "Đổi cỡ hoặc hoàn trả miễn phí trong 14 ngày với sản phẩm còn nguyên tem mác; "
    "miễn phí giao hàng cho đơn từ 500.000 ₫."
)
_LOW_STOCK_THRESHOLD = 4
_EARTH_RADIUS_KM = 6371.0088
_CATALOG_LIST_TTL_SEC = 60.0
_CATALOG_LIST_MAX_ENTRIES = 64
_CATALOG_LIST_CACHE: dict[tuple[object, ...], tuple[float, ProductListResponse]] = {}


def clear_catalog_cache() -> None:
    """Clear in-process catalog list cache (used by tests or admin catalog writes)."""
    _CATALOG_LIST_CACHE.clear()


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


def is_valid_ean13(code: str) -> bool:
    """EAN-13 format + Mod-10 check digit."""
    if not _EAN13_RE.fullmatch(code):
        return False
    digits = [int(ch) for ch in code]
    total = sum(d * (3 if i % 2 else 1) for i, d in enumerate(digits[:12]))
    return (10 - total % 10) % 10 == digits[12]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dlmb = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * _EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def _split_csv_filter(raw: str | None, *, lower: bool = False) -> list[str] | None:
    if not raw:
        return None
    items: list[str] = []
    seen: set[str] = set()
    for part in raw.split(","):
        cleaned = part.strip()
        if not cleaned:
            continue
        val = cleaned.lower() if lower else cleaned
        if val not in seen:
            seen.add(val)
            items.append(val)
    return items or None


def _stock_status(qty: int) -> StockStatus:
    if qty <= 0:
        return "OUT_OF_STOCK"
    if qty <= _LOW_STOCK_THRESHOLD:
        return "LOW_STOCK"
    return "IN_STOCK"


def _build_size_guide(category_name: str, category_slug: str) -> SizeGuideOut:
    combined = f"{category_name} {category_slug}".lower()
    if any(
        k in combined for k in ("phu-kien", "phụ kiện", "tui", "túi", "khan", "khăn", "mu", "mũ")
    ):
        return SizeGuideOut(
            category_group="accessories",
            rows=[SizeGuideRow(size="FREE", height_cm="Phù hợp mọi vóc dáng")],
            note="Phụ kiện KOMA STUDIO thiết kế chuẩn Freesize, dễ điều chỉnh theo vóc dáng.",
        )
    if any(k in combined for k in ("quan", "quần", "vay", "váy", "chan-vay")):
        bottoms = [
            ("XS", "60 – 64", "84 – 88", "94 – 96"),
            ("S", "64 – 68", "88 – 92", "96 – 98"),
            ("M", "68 – 73", "92 – 97", "98 – 100"),
            ("L", "73 – 79", "97 – 103", "100 – 102"),
            ("XL", "79 – 85", "103 – 109", "102 – 104"),
            ("XXL", "85 – 92", "109 – 115", "104 – 106"),
        ]
        return SizeGuideOut(
            category_group="bottoms",
            rows=[
                SizeGuideRow(size=sz, waist_cm=w, hip_cm=h, length_cm=ln)
                for sz, w, h, ln in bottoms
            ],
            note=(
                "Sai số đo thực tế ±1–2 cm tùy chất liệu vải; "
                "phân vân giữa 2 cỡ nên chọn cỡ lớn hơn."
            ),
        )
    tops = [
        ("XS", "152 – 158", "42 – 48", "78 – 82", "60 – 64"),
        ("S", "156 – 163", "47 – 53", "82 – 86", "64 – 68"),
        ("M", "161 – 168", "53 – 60", "86 – 91", "68 – 73"),
        ("L", "166 – 174", "60 – 68", "91 – 97", "73 – 79"),
        ("XL", "172 – 180", "68 – 76", "97 – 103", "79 – 85"),
        ("XXL", "176 – 185", "76 – 85", "103 – 109", "85 – 92"),
    ]
    return SizeGuideOut(
        category_group="tops",
        rows=[
            SizeGuideRow(size=sz, height_cm=ht, weight_kg=wt, chest_cm=ch, waist_cm=wa)
            for sz, ht, wt, ch, wa in tops
        ],
        note="Sai số đo thực tế ±1–2 cm; dáng oversize có thể chọn lùi 1 cỡ nếu thích mặc gọn.",
    )


def _matches_city_filter(code: str, city_name: str | None, address: str | None, query: str) -> bool:
    q = query.strip().lower()
    if not q:
        return True
    haystack = f"{code} {city_name or ''} {address or ''}".lower()
    if q in ("hcm", "tp.hcm", "tphcm", "ho chi minh", "hồ chí minh"):
        return code.startswith("HCM") or "hồ chí minh" in haystack or "hcm" in haystack
    if q in ("hn", "ha noi", "hà nội", "hanoi"):
        return code.startswith("HN") or "hà nội" in haystack
    return q in haystack


async def list_products(
    pool: asyncpg.Pool,
    *,
    q: str | None,
    category: str | None,
    color: str | None,
    size: str | None,
    min_price_vnd: int | None,
    max_price_vnd: int | None,
    sort: str,
    page: int,
    page_size: int,
) -> ProductListResponse:
    if (
        min_price_vnd is not None
        and max_price_vnd is not None
        and min_price_vnd > max_price_vnd
    ):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "min_price_vnd must be <= max_price_vnd")

    categories = _split_csv_filter(category)
    colors = _split_csv_filter(color, lower=True)
    sizes = _split_csv_filter(size, lower=True)

    cache_key: tuple[object, ...] = (
        (q or "").strip().lower(),
        tuple(categories) if categories else (),
        tuple(colors) if colors else (),
        tuple(sizes) if sizes else (),
        min_price_vnd,
        max_price_vnd,
        sort,
        page,
        page_size,
    )
    now = time.monotonic()
    cached = _CATALOG_LIST_CACHE.get(cache_key)
    if cached is not None and cached[0] > now:
        return cached[1]

    async with pool.acquire() as conn:
        rows = await repo.list_products(
            conn,
            q=q,
            categories=categories,
            colors=colors,
            sizes=sizes,
            min_price_vnd=min_price_vnd,
            max_price_vnd=max_price_vnd,
            sort=sort,
            limit=page_size,
            offset=(page - 1) * page_size,
        )
    items = [
        ProductSummary(
            id=r["id"],
            slug=r["slug"],
            name=r["name"],
            category_slug=r["category_slug"],
            category_name=r["category_name"],
            image_key=r["image_key"],
            list_price_from_vnd=int(r["min_list"]),
            price_from_vnd=int(r["min_sale"]),
            colors=list(r["colors"]),
            sizes=list(r["sizes"]),
        )
        for r in rows
    ]
    total = int(rows[0]["total"]) if rows else 0
    result = ProductListResponse(items=items, total=total, page=page, page_size=page_size)
    if len(_CATALOG_LIST_CACHE) >= _CATALOG_LIST_MAX_ENTRIES:
        _CATALOG_LIST_CACHE.clear()
    _CATALOG_LIST_CACHE[cache_key] = (now + _CATALOG_LIST_TTL_SEC, result)
    return result


async def get_product(pool: asyncpg.Pool, slug: str) -> ProductDetail:
    async with pool.acquire() as conn:
        product = await repo.get_product_by_slug(conn, slug)
        if product is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Product not found")
        images = await repo.get_product_images(conn, product["id"])
        variants = await repo.get_product_variants(conn, product["id"])
    return ProductDetail(
        id=product["id"],
        slug=product["slug"],
        spu_code=product["spu_code"],
        name=product["name"],
        description=product["description"],
        category_slug=product["category_slug"],
        category_name=product["category_name"],
        images=[ImageOut(image_key=i["image_key"], is_primary=i["is_primary"]) for i in images],
        variants=[
            VariantOut(
                id=v["id"],
                sku=v["sku"],
                ean13=v["ean13"],
                color=v["color"],
                size=v["size"],
                list_price_vnd=int(v["list_price"]),
                sale_price_vnd=int(v["sale_price"]),
                available=int(v["available"]),
            )
            for v in variants
        ],
        size_guide=_build_size_guide(str(product["category_name"]), str(product["category_slug"])),
        return_policy=_DEFAULT_RETURN_POLICY,
    )


async def get_product_store_availability(
    pool: asyncpg.Pool, slug: str
) -> ProductStoreAvailabilityResponse:
    async with pool.acquire() as conn:
        product = await repo.get_product_by_slug(conn, slug)
        if product is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Product not found")
        rows = await repo.get_product_store_availability(conn, product["id"])

    grouped: dict[str, BranchAvailabilityItem] = {}
    for r in rows:
        code = str(r["warehouse_code"])
        entry = grouped.get(code)
        if entry is None:
            entry = BranchAvailabilityItem(
                warehouse_id=r["warehouse_id"],
                code=code,
                name=format_store_display_name(code, str(r["warehouse_name"])),
                city=_STORE_CITIES.get(code),
                address=str(r["address"]) if r["address"] is not None else None,
                phone=_STORE_PHONES.get(code),
                opening_hours=(
                    str(r["opening_hours"]) if r["opening_hours"] is not None else None
                ),
                supports_bopis=code in _BOPIS_CODES,
                total_available=0,
                stock_status="OUT_OF_STOCK",
                variants=[],
            )
            grouped[code] = entry
        qty = int(r["available_qty"])
        entry.variants.append(
            StoreVariantStock(
                variant_id=r["variant_id"],
                sku=str(r["sku"]),
                color=str(r["color"]),
                size=str(r["size"]),
                available_qty=qty,
                stock_status=_stock_status(qty),
            )
        )

    branches: list[BranchAvailabilityItem] = []
    for entry in grouped.values():
        total_avail = sum(v.available_qty for v in entry.variants)
        branches.append(
            entry.model_copy(
                update={
                    "total_available": total_avail,
                    "stock_status": _stock_status(total_avail),
                }
            )
        )

    return ProductStoreAvailabilityResponse(
        product_id=product["id"],
        slug=str(product["slug"]),
        branches=branches,
    )


async def list_categories(pool: asyncpg.Pool) -> list[CategoryOut]:
    async with pool.acquire() as conn:
        rows = await repo.list_categories(conn)
    return [
        CategoryOut(
            id=r["id"],
            slug=r["slug"],
            name=r["name"],
            parent_id=r["parent_id"],
            product_count=int(r["product_count"]),
        )
        for r in rows
    ]


async def lookup_variant(pool: asyncpg.Pool, ean13: str) -> VariantLookup:
    if not is_valid_ean13(ean13):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "ean13 must be a valid 13-digit EAN-13")
    async with pool.acquire() as conn:
        row = await repo.get_variant_by_ean(conn, ean13)
    if row is None:
        raise_api_error(404, ErrorCode.NOT_FOUND, "Variant not found")
    return VariantLookup(
        id=row["id"],
        sku=row["sku"],
        ean13=row["ean13"],
        color=row["color"],
        size=row["size"],
        list_price_vnd=int(row["list_price"]),
        sale_price_vnd=int(row["sale_price"]),
        product_id=row["product_id"],
        product_slug=row["product_slug"],
        product_name=row["product_name"],
        image_key=row["image_key"],
    )


async def list_stores(
    pool: asyncpg.Pool,
    lat: float | None,
    lng: float | None,
    *,
    include_hubs: bool = False,
    city: str | None = None,
    supports_bopis: bool | None = None,
) -> StoreListResponse:
    """Physical retail stores (hides internal HUB warehouses unless include_hubs=True)."""
    async with pool.acquire() as conn:
        rows = await repo.list_stores(conn)

    has_origin = lat is not None and lng is not None
    stores: list[StoreLocationItem] = []
    for r in rows:
        is_hub = bool(r["is_hub"])
        if is_hub and not include_hubs:
            continue
        code = str(r["code"])
        bopis = code in _BOPIS_CODES
        if supports_bopis is not None and bopis != supports_bopis:
            continue
        city_name = _STORE_CITIES.get(code)
        if city and not _matches_city_filter(code, city_name, r["address"], city):
            continue
        store_lat = float(r["latitude"]) if r["latitude"] is not None else None
        store_lng = float(r["longitude"]) if r["longitude"] is not None else None
        distance: float | None = None
        if lat is not None and lng is not None and store_lat is not None and store_lng is not None:
            distance = round(haversine_km(lat, lng, store_lat, store_lng), 2)
        stores.append(
            StoreLocationItem(
                id=r.get("id") if isinstance(r, dict) else r["id"],
                code=code,
                name=format_store_display_name(code, str(r["name"])),
                city=city_name,
                phone=_STORE_PHONES.get(code),
                is_hub=is_hub,
                supports_bopis=bopis,
                address=r["address"],
                latitude=store_lat,
                longitude=store_lng,
                opening_hours=r["opening_hours"],
                distance_km=distance,
            )
        )
    if has_origin:
        stores.sort(key=lambda s: (s.distance_km is None, s.distance_km or 0.0, s.code))
    return StoreListResponse(items=stores, total=len(stores))