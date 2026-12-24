from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query
from koma_contracts import ErrorEnvelope, UserRole

from app.core.deps import CurrentUser, get_db_pool, require_roles
from app.modules.admin_ops.schemas import (
    AffiliateCreateRequest,
    AffiliateCreateResponse,
    AnomalyAlertListResponse,
    AnomalyTriageRequest,
    AnomalyTriageResponse,
    AuditEventListResponse,
    ModulePingResponse,
    QcAlertListResponse,
    VoucherCreateRequest,
    VoucherCreateResponse,
)
from app.modules.admin_ops.service import (
    create_affiliate,
    create_voucher,
    get_ping_payload,
    list_anomaly_alerts,
    list_audit_events,
    list_qc_alerts,
    triage_anomaly_alert,
)

router = APIRouter(prefix="/admin", tags=["admin_ops"])

_admin_only = require_roles(UserRole.SUPER_ADMIN)
# Managers are limited to their own branch inside the service.
_managers = require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER)


@router.get(
    "/ping",
    operation_id="admin_ops_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("admin_ops")


@router.get(
    "/anomaly-alerts",
    operation_id="admin_anomaly_alerts_list",
    response_model=AnomalyAlertListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def anomaly_alerts_endpoint(
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    status: Annotated[str | None, Query(pattern="^(OPEN|CONFIRMED|FALSE_POSITIVE)$")] = None,
    severity: Annotated[str | None, Query(pattern="^(LOW|MEDIUM|HIGH|CRITICAL)$")] = None,
    warehouse_id: Annotated[UUID | None, Query()] = None,
) -> AnomalyAlertListResponse:
    return await list_anomaly_alerts(
        pool,
        user=user,
        page=page,
        page_size=page_size,
        status=status,
        severity=severity,
        warehouse_id=warehouse_id,
    )


@router.patch(
    "/anomaly-alerts/{alert_id}/triage",
    operation_id="admin_anomaly_alert_triage",
    response_model=AnomalyTriageResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def anomaly_triage_endpoint(
    alert_id: UUID,
    payload: AnomalyTriageRequest,
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AnomalyTriageResponse:
    return await triage_anomaly_alert(pool, user=user, alert_id=alert_id, payload=payload)


@router.get(
    "/qc-alerts",
    operation_id="admin_qc_alerts_list",
    response_model=QcAlertListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def qc_alerts_endpoint(
    _user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    level: Annotated[str | None, Query(pattern="^(MEDIUM|HIGH)$")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> QcAlertListResponse:
    return await list_qc_alerts(pool, level=level, limit=limit)


@router.get(
    "/audit-events",
    operation_id="admin_audit_events_list",
    response_model=AuditEventListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def audit_events_endpoint(
    _user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    action: Annotated[str | None, Query(max_length=120, pattern="^[A-Za-z0-9_.-]+$")] = None,
) -> AuditEventListResponse:
    return await list_audit_events(pool, page=page, page_size=page_size, action=action)


@router.post(
    "/vouchers",
    operation_id="admin_voucher_create",
    response_model=VoucherCreateResponse,
    status_code=201,
    responses={
        400: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def create_voucher_endpoint(
    payload: VoucherCreateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> VoucherCreateResponse:
    return await create_voucher(pool, user=user, payload=payload)


@router.post(
    "/affiliates",
    operation_id="admin_affiliate_create",
    response_model=AffiliateCreateResponse,
    status_code=201,
    responses={
        403: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def create_affiliate_endpoint(
    payload: AffiliateCreateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AffiliateCreateResponse:
    return await create_affiliate(pool, user=user, payload=payload)