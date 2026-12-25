"""FastAPI router for KOMA STUDIO Analytics & BI endpoints."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import date
from typing import Annotated

import asyncpg
from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response, StreamingResponse
from koma_contracts import ErrorEnvelope, UserRole

from app.core.deps import CurrentUser, get_db_pool, require_admin_secret, require_roles
from app.core.rate_limit import create_rate_limiter
from app.modules.analytics_bi.schemas import (
    ForecastResponse,
    FunnelResponse,
    MerchandisingResponse,
    ModulePingResponse,
    OverviewResponse,
    SecurityHealthResponse,
    VocQcSummaryResponse,
)
from app.modules.analytics_bi.service import (
    build_po_xlsx,
    build_transfers_xlsx,
    get_forecast_analytics,
    get_funnel_analytics,
    get_merchandising_analytics,
    get_overview_analytics,
    get_ping_payload,
    get_security_health_analytics,
    get_voc_qc_summary,
    stream_po_csv,
    stream_transfers_csv,
)

router = APIRouter(prefix="/analytics", tags=["analytics_bi"])

_analytics_read_rate_limit = create_rate_limiter(
    key_prefix="analytics_read", max_requests=60, window_seconds=60
)
_analytics_export_rate_limit = create_rate_limiter(
    key_prefix="analytics_export", max_requests=15, window_seconds=60
)
_require_bi_access = require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER)


def _resolve_warehouse_scope(user: CurrentUser, warehouse_code: str | None) -> str | None:
    if user.role == UserRole.STORE_MANAGER and user.warehouse_code:
        return user.warehouse_code
    return warehouse_code


@router.get(
    "/ping",
    operation_id="analytics_bi_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("analytics_bi")


@router.get(
    "/overview",
    dependencies=[Depends(_analytics_read_rate_limit)],
    operation_id="analytics_overview",
    response_model=OverviewResponse,
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def analytics_overview(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    user: Annotated[CurrentUser, Depends(_require_bi_access)],
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
    channel: Annotated[str | None, Query(max_length=32)] = None,
    warehouse_code: Annotated[str | None, Query(max_length=32)] = None,
) -> OverviewResponse:
    return await get_overview_analytics(
        pool,
        start_date=start_date,
        end_date=end_date,
        channel=channel,
        warehouse_code=_resolve_warehouse_scope(user, warehouse_code),
    )


@router.get(
    "/funnel",
    dependencies=[Depends(_analytics_read_rate_limit), Depends(_require_bi_access)],
    operation_id="analytics_funnel",
    response_model=FunnelResponse,
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def analytics_funnel(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
    utm_source: Annotated[str | None, Query(max_length=64)] = None,
) -> FunnelResponse:
    return await get_funnel_analytics(
        pool,
        start_date=start_date,
        end_date=end_date,
        utm_source=utm_source,
    )


@router.get(
    "/forecast",
    dependencies=[Depends(_analytics_read_rate_limit)],
    operation_id="analytics_forecast",
    response_model=ForecastResponse,
    responses={
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def analytics_forecast(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    user: Annotated[CurrentUser, Depends(_require_bi_access)],
    warehouse_code: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 15,
) -> ForecastResponse:
    return await get_forecast_analytics(
        pool,
        warehouse_code=_resolve_warehouse_scope(user, warehouse_code),
        limit=limit,
    )


@router.get(
    "/security-health",
    dependencies=[Depends(_analytics_read_rate_limit), Depends(_require_bi_access)],
    operation_id="analytics_security_health",
    response_model=SecurityHealthResponse,
    responses={
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def analytics_security_health(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> SecurityHealthResponse:
    return await get_security_health_analytics(pool, limit=limit)


@router.get(
    "/voc-qc",
    dependencies=[Depends(_analytics_read_rate_limit), Depends(_require_bi_access)],
    operation_id="analytics_voc_qc",
    response_model=VocQcSummaryResponse,
    responses={
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def analytics_voc_qc(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    limit: Annotated[int, Query(ge=1, le=50)] = 15,
) -> VocQcSummaryResponse:
    return await get_voc_qc_summary(pool, limit=limit)


@router.get(
    "/merchandising",
    dependencies=[Depends(_analytics_read_rate_limit)],
    operation_id="analytics_merchandising",
    response_model=MerchandisingResponse,
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def analytics_merchandising(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    user: Annotated[CurrentUser, Depends(_require_bi_access)],
    warehouse_code: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 15,
    cursor: Annotated[str | None, Query(max_length=256)] = None,
) -> MerchandisingResponse:
    return await get_merchandising_analytics(
        pool,
        warehouse_code=_resolve_warehouse_scope(user, warehouse_code),
        limit=limit,
        cursor=cursor,
    )


@router.get(
    "/export/po.csv",
    operation_id="analytics_export_po_csv",
    dependencies=[Depends(require_admin_secret), Depends(_analytics_export_rate_limit)],
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def export_po_csv(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    warehouse_code: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
    bom: Annotated[bool, Query()] = True,
) -> StreamingResponse:
    # Validate inputs eagerly before opening the streaming response
    stream = stream_po_csv(pool, warehouse_code=warehouse_code, limit=limit, include_bom=bom)
    chunks = [chunk async for chunk in stream]

    async def _replay() -> AsyncIterator[bytes]:
        for chunk in chunks:
            yield chunk

    return StreamingResponse(
        _replay(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="koma-po-recommendations.csv"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.get(
    "/export/transfers.csv",
    operation_id="analytics_export_transfers_csv",
    dependencies=[Depends(require_admin_secret), Depends(_analytics_export_rate_limit)],
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def export_transfers_csv(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    warehouse_code: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
    bom: Annotated[bool, Query()] = True,
) -> StreamingResponse:
    stream = stream_transfers_csv(
        pool, warehouse_code=warehouse_code, limit=limit, include_bom=bom
    )
    chunks = [chunk async for chunk in stream]

    async def _replay() -> AsyncIterator[bytes]:
        for chunk in chunks:
            yield chunk

    return StreamingResponse(
        _replay(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="koma-branch-transfers.csv"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.get(
    "/export/po.xlsx",
    operation_id="analytics_export_po_xlsx",
    dependencies=[Depends(require_admin_secret), Depends(_analytics_export_rate_limit)],
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def export_po_xlsx(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    warehouse_code: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
) -> Response:
    payload = await build_po_xlsx(pool, warehouse_code=warehouse_code, limit=limit)
    return Response(
        content=payload,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="koma-de-xuat-nhap-hang.xlsx"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.get(
    "/export/transfers.xlsx",
    operation_id="analytics_export_transfers_xlsx",
    dependencies=[Depends(require_admin_secret), Depends(_analytics_export_rate_limit)],
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def export_transfers_xlsx(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    warehouse_code: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
) -> Response:
    payload = await build_transfers_xlsx(pool, warehouse_code=warehouse_code, limit=limit)
    return Response(
        content=payload,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="koma-phieu-dieu-chuyen.xlsx"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )
