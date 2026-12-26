from typing import Annotated

import asyncpg
from fastapi import APIRouter, Depends, Query, Response
from koma_contracts import ErrorEnvelope

from app.core.deps import get_db_pool
from app.core.rate_limit import create_rate_limiter
from app.modules.catalog import service
from app.modules.catalog.schemas import (
    CategoryOut,
    ModulePingResponse,
    ProductDetail,
    ProductListResponse,
    ProductSort,
    ProductStoreAvailabilityResponse,
    StoreListResponse,
    VariantLookup,
)

router = APIRouter(prefix="/catalog", tags=["catalog"])

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]

_stores_rate_limit = create_rate_limiter(
    key_prefix="catalog_stores",
    max_requests=120,
    window_seconds=60,
)
# Public search/detail endpoints run unaccent() scans; cap them on the 512 MB Render instance.
_browse_rate_limit = create_rate_limiter(
    key_prefix="catalog_browse",
    max_requests=120,
    window_seconds=60,
)


@router.get(
    "/ping",
    operation_id="catalog_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return service.get_ping_payload("catalog")


@router.get(
    "/products",
    operation_id="catalog_list_products",
    response_model=ProductListResponse,
    dependencies=[Depends(_browse_rate_limit)],
    responses={
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def list_products(
    response: Response,
    pool: Pool,
    q: Annotated[str | None, Query(max_length=100, description="Tên, mô tả hoặc mã SPU")] = None,
    category: Annotated[
        str | None,
        Query(
            max_length=200,
            description="Slug danh mục (hỗ trợ nhiều giá trị cách nhau bởi dấu phẩy)",
        ),
    ] = None,
    color: Annotated[
        str | None,
        Query(max_length=200, description="Màu sắc (hỗ trợ nhiều giá trị cách nhau bởi dấu phẩy)"),
    ] = None,
    size: Annotated[
        str | None,
        Query(max_length=100, description="Kích cỡ (hỗ trợ nhiều giá trị cách nhau bởi dấu phẩy)"),
    ] = None,
    min_price_vnd: Annotated[int | None, Query(ge=0)] = None,
    max_price_vnd: Annotated[int | None, Query(ge=0)] = None,
    sort: ProductSort = "newest",
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=60)] = 24,
) -> ProductListResponse:
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
    return await service.list_products(
        pool,
        q=q,
        category=category,
        color=color,
        size=size,
        min_price_vnd=min_price_vnd,
        max_price_vnd=max_price_vnd,
        sort=sort,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/products/{slug}",
    operation_id="catalog_get_product",
    response_model=ProductDetail,
    dependencies=[Depends(_browse_rate_limit)],
    responses={
        404: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def get_product(slug: str, response: Response, pool: Pool) -> ProductDetail:
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
    return await service.get_product(pool, slug)


@router.get(
    "/products/{slug}/store-availability",
    operation_id="catalog_get_product_store_availability",
    response_model=ProductStoreAvailabilityResponse,
    dependencies=[Depends(_browse_rate_limit)],
    responses={
        404: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def get_product_store_availability(slug: str, pool: Pool) -> ProductStoreAvailabilityResponse:
    return await service.get_product_store_availability(pool, slug)


@router.get(
    "/categories",
    operation_id="catalog_list_categories",
    response_model=list[CategoryOut],
    responses={503: {"model": ErrorEnvelope}},
)
async def list_categories(response: Response, pool: Pool) -> list[CategoryOut]:
    response.headers["Cache-Control"] = "public, max-age=300, stale-while-revalidate=600"
    return await service.list_categories(pool)


@router.get(
    "/variants/{ean13}",
    operation_id="catalog_lookup_variant",
    response_model=VariantLookup,
    dependencies=[Depends(_browse_rate_limit)],
    responses={
        404: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def lookup_variant(ean13: str, pool: Pool) -> VariantLookup:
    return await service.lookup_variant(pool, ean13)


@router.get(
    "/stores",
    operation_id="catalog_list_stores",
    response_model=StoreListResponse,
    dependencies=[Depends(_stores_rate_limit)],
    responses={429: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def list_stores(
    response: Response,
    pool: Pool,
    lat: Annotated[float | None, Query(ge=-90.0, le=90.0)] = None,
    lng: Annotated[float | None, Query(ge=-180.0, le=180.0)] = None,
    include_hubs: Annotated[
        bool,
        Query(description="Bao gồm kho tổng nội bộ (mặc định ẩn kho tổng HUB trên trang cửa hàng)"),
    ] = False,
    city: Annotated[str | None, Query(max_length=60)] = None,
    supports_bopis: Annotated[bool | None, Query()] = None,
) -> StoreListResponse:
    response.headers["Cache-Control"] = "public, max-age=300, stale-while-revalidate=600"
    return await service.list_stores(
        pool,
        lat,
        lng,
        include_hubs=include_hubs,
        city=city,
        supports_bopis=supports_bopis,
    )
