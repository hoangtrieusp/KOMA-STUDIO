"""Business logic service for admin operations (M4/M5 alerts, audit chain, vouchers)."""

from __future__ import annotations

import hashlib
import json
import math
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.deps import CurrentUser, enforce_branch_scope, raise_api_error
from app.modules.admin_ops import repo
from app.modules.admin_ops.schemas import (
    AdminAnomalyAlertItem,
    AffiliateCreateRequest,
    AffiliateCreateResponse,
    AnomalyAlertListResponse,
    AnomalyTriageRequest,
    AnomalyTriageResponse,
    AuditEventItem,
    AuditEventListResponse,
    ModulePingResponse,
    QcAlertItem,
    QcAlertListResponse,
    VoucherCreateRequest,
    VoucherCreateResponse,
)

MAX_PAGE_SIZE = 100
GENESIS_HASH = "0" * 64


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


def canonical_audit_payload(payload: dict[str, Any]) -> str:
    """Canonical JSON matching the SQL hash-chain format (sorted keys, UTF-8)."""
    return json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(", ", ": "))


def compute_audit_event_hash(
    *,
    prev_hash: str,
    actor_id: UUID | None,
    action: str,
    entity_type: str,
    entity_id: UUID | None,
    payload_json: str,
) -> str:
    canonical = "|".join(
        (
            prev_hash,
            str(actor_id) if actor_id else "",
            action,
            entity_type,
            str(entity_id) if entity_id else "",
            payload_json,
        )
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


async def append_audit_event(
    conn: asyncpg.Connection,
    *,
    actor_id: UUID | None,
    action: str,
    entity_type: str,
    entity_id: UUID | None,
    payload: dict[str, Any],
) -> str:
    """Append one event to the immutable hash chain (serialized by advisory lock)."""
    await conn.execute("SELECT pg_advisory_xact_lock(hashtext('public.audit_events_chain'))")
    last = await conn.fetchrow(
        """
        SELECT event_hash FROM public.audit_events
        ORDER BY created_at DESC, id DESC LIMIT 1
        """
    )
    prev_hash = last["event_hash"] if last else GENESIS_HASH
    payload_json = canonical_audit_payload(payload)
    event_hash = compute_audit_event_hash(
        prev_hash=prev_hash,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        payload_json=payload_json,
    )
    await conn.execute(
        """
        INSERT INTO public.audit_events (
            actor_id, action, entity_type, entity_id, payload, prev_hash, event_hash
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
        """,
        actor_id,
        action,
        entity_type,
        entity_id,
        payload_json,
        prev_hash,
        event_hash,
    )
    return event_hash


def _json_object(value: object) -> dict[str, Any]:
    """asyncpg returns jsonb as text because the pool registers no codec."""
    if isinstance(value, str):
        value = json.loads(value)
    return dict(value) if isinstance(value, dict) else {}


def _manager_branch(user: CurrentUser) -> UUID:
    if user.branch_id is None:
        raise_api_error(403, ErrorCode.FORBIDDEN_BRANCH_SCOPE, "Tài khoản chưa gán chi nhánh.")
    return user.branch_id


async def list_anomaly_alerts(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    page: int,
    page_size: int,
    status: str | None,
    severity: str | None,
    warehouse_id: UUID | None,
) -> AnomalyAlertListResponse:
    page = max(1, page)
    page_size = min(max(1, page_size), MAX_PAGE_SIZE)
    offset = (page - 1) * page_size
    if warehouse_id is not None:
        enforce_branch_scope(user, warehouse_id)
    if user.role != UserRole.SUPER_ADMIN:
        warehouse_id = _manager_branch(user)
    async with pool.acquire() as conn:
        total = await repo.count_alerts(conn, status, severity, warehouse_id)
        rows = await repo.list_alerts(conn, status, severity, warehouse_id, page_size, offset)
    total_int = int(total or 0)
    return AnomalyAlertListResponse(
        items=[
            AdminAnomalyAlertItem(
                id=r["id"],
                entity_type=r["entity_type"],
                entity_id=r["entity_id"],
                warehouse_id=r["warehouse_id"],
                anomaly_type=r["anomaly_type"],
                severity=r["severity"],
                score=float(r["score"]),
                status=r["status"],
                model_version=r["model_version"],
                scored_at=r["scored_at"],
                explanation_json=_json_object(r["explanation_json"]),
            )
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total=total_int,
        total_pages=math.ceil(total_int / page_size) if total_int else 0,
    )


async def triage_anomaly_alert(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    alert_id: UUID,
    payload: AnomalyTriageRequest,
) -> AnomalyTriageResponse:
    async with pool.acquire() as conn:
        async with conn.transaction():
            alert = await repo.lock_alert(conn, alert_id)
            if alert is None:
                raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy cảnh báo.")
            # Scope before status, so another branch learns nothing about the alert.
            if user.role != UserRole.SUPER_ADMIN:
                if alert["warehouse_id"] is None:
                    raise_api_error(
                        403, ErrorCode.FORBIDDEN_BRANCH_SCOPE, "Cảnh báo toàn hệ thống."
                    )
                enforce_branch_scope(user, alert["warehouse_id"])
            if alert["status"] != "OPEN":
                raise_api_error(409, ErrorCode.CONFLICT, "Cảnh báo đã được xử lý.")
            row = await repo.set_alert_status(conn, alert_id, payload.status, user.user_id)
            event_hash = await append_audit_event(
                conn,
                actor_id=user.user_id,
                action=f"ANOMALY_ALERT_{payload.status}",
                entity_type="anomaly_alert",
                entity_id=alert_id,
                payload={
                    "status": payload.status,
                    "anomaly_type": row["anomaly_type"],
                    "note": payload.note or "",
                },
            )
    return AnomalyTriageResponse(
        id=row["id"],
        status=row["status"],
        reviewed_by=row["reviewed_by"],
        reviewed_at=row["reviewed_at"],
        audit_event_hash=event_hash,
    )


async def list_qc_alerts(
    pool: asyncpg.Pool, *, level: str | None, limit: int
) -> QcAlertListResponse:
    limit = min(max(1, limit), MAX_PAGE_SIZE)
    async with pool.acquire() as conn:
        rows = await repo.qc_alerts(conn, level, limit)
    items = [
        QcAlertItem(
            product_id=r["product_id"],
            product_name=r["product_name"],
            aspect_key=r["aspect_key"],
            n_active=int(r["n_active"]),
            n_neg=int(r["n_neg"]),
            n_neu=int(r["n_neu"]),
            n_pos=int(r["n_pos"]),
            eb_neg_rate=float(r["eb_neg_rate"]),
            qc_alert_level=r["qc_alert_level"],
            updated_at=r["updated_at"],
        )
        for r in rows
    ]
    return QcAlertListResponse(items=items, total=len(items))


async def list_audit_events(
    pool: asyncpg.Pool, *, page: int, page_size: int, action: str | None
) -> AuditEventListResponse:
    page = max(1, page)
    page_size = min(max(1, page_size), MAX_PAGE_SIZE)
    offset = (page - 1) * page_size
    async with pool.acquire() as conn:
        total = await repo.count_audit_events(conn, action)
        rows = await repo.list_audit_events(conn, action, page_size, offset)
    total_int = int(total or 0)
    return AuditEventListResponse(
        items=[
            AuditEventItem(
                id=r["id"],
                actor_id=r["actor_id"],
                action=r["action"],
                entity_type=r["entity_type"],
                entity_id=r["entity_id"],
                payload=_json_object(r["payload"]),
                prev_hash=r["prev_hash"],
                event_hash=r["event_hash"],
                created_at=r["created_at"],
            )
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total=total_int,
        total_pages=math.ceil(total_int / page_size) if total_int else 0,
    )


async def create_voucher(
    pool: asyncpg.Pool, *, user: CurrentUser, payload: VoucherCreateRequest
) -> VoucherCreateResponse:
    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await repo.insert_voucher(conn, **payload.model_dump())
            if row is None:
                raise_api_error(409, ErrorCode.CONFLICT, "Mã voucher đã tồn tại.")
            event_hash = await append_audit_event(
                conn,
                actor_id=user.user_id,
                action="VOUCHER_CREATED",
                entity_type="voucher",
                entity_id=row["id"],
                payload={
                    "code": row["code"],
                    "discount_type": row["discount_type"],
                    "discount_value": int(row["discount_value"]),
                },
            )
    return VoucherCreateResponse(
        id=row["id"],
        code=row["code"],
        discount_type=row["discount_type"],
        discount_value=int(row["discount_value"]),
        audit_event_hash=event_hash,
    )


async def create_affiliate(
    pool: asyncpg.Pool, *, user: CurrentUser, payload: AffiliateCreateRequest
) -> AffiliateCreateResponse:
    async with pool.acquire() as conn:
        async with conn.transaction():
            try:
                row = await repo.insert_affiliate(conn, **payload.model_dump())
            except asyncpg.ForeignKeyViolationError:
                raise_api_error(422, ErrorCode.VALIDATION_ERROR, "user_id không tồn tại.")
            if row is None:
                raise_api_error(409, ErrorCode.CONFLICT, "Mã affiliate đã tồn tại.")
            event_hash = await append_audit_event(
                conn,
                actor_id=user.user_id,
                action="AFFILIATE_PARTNER_CREATED",
                entity_type="affiliate_partner",
                entity_id=row["id"],
                payload={
                    "code": row["code"],
                    "commission_rate_bps": int(row["commission_rate_bps"]),
                    "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
                },
            )
    return AffiliateCreateResponse(
        id=row["id"],
        code=row["code"],
        display_name=row["display_name"],
        commission_rate_bps=int(row["commission_rate_bps"]),
        status=row["status"],
        audit_event_hash=event_hash,
    )