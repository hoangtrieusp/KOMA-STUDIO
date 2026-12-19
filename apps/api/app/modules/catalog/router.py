from typing import Annotated

import asyncpg
from fastapi import APIRouter, Depends, Query
from koma_contracts import ErrorEnvelope

from app.core.deps import get_db_pool
from app.core.rate_limit import create_rate_limiter
from app.modules.catalog.schemas import ModulePingResponse, StoreListResponse
from app.modules.catalog.service import get_ping_payload, list_physical_stores

router = APIRouter(prefix="/catalog", tags=["catalog"])

_stores_rate_limit = create_rate_limiter(
    key_prefix="catalog_stores",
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
    return get_ping_payload("catalog")


@router.get(
    "/stores",
    operation_id="catalog_list_stores",
    response_model=StoreListResponse,
    dependencies=[Depends(_stores_rate_limit)],
    responses={429: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def list_stores(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    lat: Annotated[float | None, Query(ge=-90.0, le=90.0)] = None,
    lng: Annotated[float | None, Query(ge=-180.0, le=180.0)] = None,
) -> StoreListResponse:
    return await list_physical_stores(pool, lat=lat, lng=lng)
