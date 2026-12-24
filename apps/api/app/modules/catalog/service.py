"""Business logic for the catalog module."""

import math
import re

import asyncpg
from koma_contracts import ErrorCode

from app.core.deps import raise_api_error
from app.modules.catalog import repo
from app.modules.catalog.schemas import (
    CategoryOut,
    ImageOut,
    ModulePingResponse,
    ProductDetail,
    ProductListResponse,
    ProductSummary,
    StoreListResponse,
    StoreLocationItem,
    VariantLookup,
    VariantOut,
)

_EAN13_RE = re.compile(r"[0-9]{13}")
# Warehouses table has no BOPIS flag; per ADR-07 only HCM-TD supports click & collect.
_BOPIS_CODES = frozenset({"HCM-TD"})
_EARTH_RADIUS_KM = 6371.0088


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

    async with pool.acquire() as conn:
        rows = await repo.list_products(
            conn,
            q=q,
            category=category,
            color=color,
            size=size,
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
    return ProductListResponse(items=items, total=total, page=page, page_size=page_size)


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
    pool: asyncpg.Pool, lat: float | None, lng: float | None
) -> StoreListResponse:
    """Physical stores/hub; distance + nearest-first sort only when both lat and lng are given."""
    async with pool.acquire() as conn:
        rows = await repo.list_stores(conn)

    has_origin = lat is not None and lng is not None
    stores: list[StoreLocationItem] = []
    for r in rows:
        store_lat = float(r["latitude"]) if r["latitude"] is not None else None
        store_lng = float(r["longitude"]) if r["longitude"] is not None else None
        distance: float | None = None
        if lat is not None and lng is not None and store_lat is not None and store_lng is not None:
            distance = round(haversine_km(lat, lng, store_lat, store_lng), 2)
        stores.append(
            StoreLocationItem(
                id=r.get("id") if isinstance(r, dict) else r["id"],
                code=r["code"],
                name=r["name"],
                is_hub=r["is_hub"],
                supports_bopis=r["code"] in _BOPIS_CODES,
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