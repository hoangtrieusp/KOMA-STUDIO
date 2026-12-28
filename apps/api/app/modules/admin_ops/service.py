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
    AdminAffiliateItem,
    AdminAffiliateListResponse,
    AdminAffiliateStatusUpdateRequest,
    AdminAffiliateStatusUpdateResponse,
    AdminAnomalyAlertItem,
    AdminDashboardSummaryResponse,
    AdminMutationResponse,
    AdminOrderItem,
    AdminOrderListResponse,
    AdminOrderStatusUpdateRequest,
    AdminOrderStatusUpdateResponse,
    AdminProductCreateRequest,
    AdminProductItem,
    AdminProductListResponse,
    AdminProductUpdateRequest,
    AdminReturnItem,
    AdminReturnListResponse,
    AdminReturnReviewRequest,
    AdminReturnReviewResponse,
    AdminVariantCreateRequest,
    AdminVariantItem,
    AdminVariantUpdateRequest,
    AdminVoucherItem,
    AdminVoucherListResponse,
    AdminVoucherStatusUpdateRequest,
    AdminVoucherStatusUpdateResponse,
    AffiliateCreateRequest,
    AffiliateCreateResponse,
    AnomalyAlertListResponse,
    AnomalyTriageRequest,
    AnomalyTriageResponse,
    AuditEventItem,
    AuditEventListResponse,
    DashboardChannelItem,
    DashboardKpis,
    DashboardLowStockItem,
    DashboardRecentOrderItem,
    DashboardTodoCounts,
    ModulePingResponse,
    PostPurchaseNotificationItem,
    PostPurchaseNotificationListResponse,
    PostPurchaseNotificationSendRequest,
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
            row = await repo.insert_voucher(
                conn, **payload.model_dump(exclude={"is_concentrated_promo"})
            )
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
                    "is_concentrated_promo": payload.is_concentrated_promo,
                },
            )
    return VoucherCreateResponse(
        id=row["id"],
        code=row["code"],
        discount_type=row["discount_type"],
        discount_value=int(row["discount_value"]),
        audit_event_hash=event_hash,
    )


async def list_vouchers(pool: asyncpg.Pool) -> AdminVoucherListResponse:
    async with pool.acquire() as conn:
        rows = await repo.list_vouchers(conn, limit=100)
    items = [
        AdminVoucherItem(
            id=r["id"],
            code=r["code"],
            discount_type=r["discount_type"],
            discount_value=int(r["discount_value"]),
            min_order_vnd=int(r["min_order_vnd"] or 0),
            max_discount_vnd=int(r["max_discount_vnd"])
            if r["max_discount_vnd"] is not None
            else None,
            usage_limit=int(r["usage_limit"]) if r["usage_limit"] is not None else None,
            used_count=int(r["used_count"] or 0),
            per_user_limit=int(r["per_user_limit"] or 1),
            start_at=r["start_at"],
            end_at=r["end_at"],
            is_active=bool(r["is_active"]),
        )
        for r in rows
    ]
    return AdminVoucherListResponse(items=items, total=len(items))


async def update_voucher_status(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    voucher_id: UUID,
    payload: AdminVoucherStatusUpdateRequest,
) -> AdminVoucherStatusUpdateResponse:
    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await repo.set_voucher_active(conn, voucher_id, payload.is_active)
            if row is None:
                raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy mã giảm giá.")
            event_hash = await append_audit_event(
                conn,
                actor_id=user.user_id,
                action="VOUCHER_ACTIVATED" if payload.is_active else "VOUCHER_PAUSED",
                entity_type="voucher",
                entity_id=row["id"],
                payload={"code": row["code"], "is_active": bool(row["is_active"])},
            )
    return AdminVoucherStatusUpdateResponse(
        id=row["id"],
        code=row["code"],
        is_active=bool(row["is_active"]),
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


async def list_affiliates(pool: asyncpg.Pool) -> AdminAffiliateListResponse:
    async with pool.acquire() as conn:
        rows = await repo.list_affiliates(conn, limit=100)
    items = [
        AdminAffiliateItem(
            id=r["id"],
            code=r["code"],
            display_name=r["display_name"],
            commission_rate_bps=int(r["commission_rate_bps"]),
            status=r["status"],
            orders_count=int(r["orders_count"] or 0),
            total_net_vnd=int(r["total_net_vnd"] or 0),
            total_commission_vnd=int(r["total_commission_vnd"] or 0),
            created_at=r["created_at"],
        )
        for r in rows
    ]
    return AdminAffiliateListResponse(items=items, total=len(items))


async def update_affiliate_status(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    affiliate_id: UUID,
    payload: AdminAffiliateStatusUpdateRequest,
) -> AdminAffiliateStatusUpdateResponse:
    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await repo.set_affiliate_status(conn, affiliate_id, payload.status)
            if row is None:
                raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy đối tác tiếp thị.")
            event_hash = await append_audit_event(
                conn,
                actor_id=user.user_id,
                action="AFFILIATE_STATUS_UPDATED",
                entity_type="affiliate_partner",
                entity_id=row["id"],
                payload={"code": row["code"], "status": row["status"]},
            )
    return AdminAffiliateStatusUpdateResponse(
        id=row["id"],
        code=row["code"],
        status=row["status"],
        audit_event_hash=event_hash,
    )


# --- Admin Orders & Returns ---
_ORDER_TRANSITIONS: dict[str, set[str]] = {
    "DRAFT": {"PENDING_PAYMENT", "CONFIRMED", "CANCELLED"},
    "PENDING_PAYMENT": {"CONFIRMED", "PACKING", "CANCELLED"},
    "CONFIRMED": {"PACKING", "READY_FOR_PICKUP", "SHIPPING", "CANCELLED"},
    "PACKING": {"READY_FOR_PICKUP", "SHIPPING", "CANCELLED"},
    "READY_FOR_PICKUP": {"DELIVERED", "COMPLETED", "CANCELLED"},
    "SHIPPING": {"DELIVERED", "COMPLETED", "RETURN_REQUESTED"},
    "DELIVERED": {"COMPLETED", "RETURN_REQUESTED"},
    "RETURN_REQUESTED": {"RETURNED", "COMPLETED"},
}


async def list_admin_orders(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    page: int,
    page_size: int,
    status: str | None,
    payment_status: str | None,
    channel: str | None,
    warehouse_id: UUID | None,
    q: str | None,
) -> AdminOrderListResponse:
    page = max(1, page)
    page_size = min(max(1, page_size), MAX_PAGE_SIZE)
    offset = (page - 1) * page_size
    if warehouse_id is not None:
        enforce_branch_scope(user, warehouse_id)
    if user.role != UserRole.SUPER_ADMIN:
        warehouse_id = _manager_branch(user)
    search_like = f"%{q.strip()}%" if q and q.strip() else None

    async with pool.acquire() as conn:
        total = await repo.count_admin_orders(
            conn, status, payment_status, channel, warehouse_id, search_like
        )
        rows = await repo.list_admin_orders(
            conn, status, payment_status, channel, warehouse_id, search_like, page_size, offset
        )
    total_int = int(total or 0)
    return AdminOrderListResponse(
        items=[
            AdminOrderItem(
                id=r["id"],
                order_code=r["order_code"],
                channel=r["channel"],
                fulfillment_method=r["fulfillment_method"],
                warehouse_id=r["warehouse_id"],
                warehouse_code=r["warehouse_code"],
                status=r["status"],
                payment_status=r["payment_status"],
                subtotal_vnd=int(r["subtotal_vnd"]),
                discount_amount_vnd=int(r["discount_amount"]),
                shipping_fee_vnd=int(r["shipping_fee_vnd"]),
                total_vnd=int(r["total_vnd"]),
                shipping_recipient=r["shipping_recipient"],
                shipping_address=r["shipping_address"],
                carrier_name=r["carrier_name"] if "carrier_name" in r else None,
                tracking_code=r["tracking_code"] if "tracking_code" in r else None,
                tracking_url=r["tracking_url"] if "tracking_url" in r else None,
                estimated_delivery_date=(
                    r["estimated_delivery_date"] if "estimated_delivery_date" in r else None
                ),
                has_receipt_signature=bool(r["receipt_signature"]),
                created_at=r["created_at"],
            )
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total=total_int,
        total_pages=math.ceil(total_int / page_size) if total_int else 0,
    )


def _clean_tracking_url(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    if not cleaned.startswith(("https://", "http://")):
        raise_api_error(
            422, ErrorCode.VALIDATION_ERROR, "Link tra cứu vận đơn phải bắt đầu bằng https://."
        )
    return cleaned


async def update_admin_order_status(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    order_id: UUID,
    payload: AdminOrderStatusUpdateRequest,
) -> AdminOrderStatusUpdateResponse:
    carrier_name = (payload.carrier_name or "").strip() or None
    tracking_code = (payload.tracking_code or "").strip() or None
    tracking_url = _clean_tracking_url(payload.tracking_url)
    estimated_delivery_date = (payload.estimated_delivery_date or "").strip() or None

    async with pool.acquire() as conn, conn.transaction():
        order = await repo.lock_admin_order(conn, order_id)
        if order is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy đơn hàng.")
        if user.role != UserRole.SUPER_ADMIN:
            enforce_branch_scope(user, order["warehouse_id"])

        current_status = str(order["status"])
        if payload.status != current_status:
            allowed = _ORDER_TRANSITIONS.get(current_status, set())
            if payload.status not in allowed:
                raise_api_error(
                    409,
                    ErrorCode.CONFLICT,
                    f"Không thể chuyển trạng thái từ {current_status} sang {payload.status}.",
                )

        new_payment_status = str(order["payment_status"])
        set_paid_at = False
        if payload.mark_paid and new_payment_status in ("UNPAID", "UNPAID_COD"):
            from app.modules.payments.service import record_offline_payment

            await record_offline_payment(conn, order_id, "COD")
            new_payment_status = "PAID"
        elif payload.mark_paid and new_payment_status == "PARTIALLY_PAID":
            new_payment_status = "PAID"
            set_paid_at = True

        updated = await repo.update_admin_order_status(
            conn,
            order_id,
            status=payload.status,
            payment_status=new_payment_status,
            set_paid_at=set_paid_at,
        )
        if set_paid_at:
            from app.modules.orders.service import sign_receipt

            await sign_receipt(conn, order_id)

        audit_payload: dict[str, Any] = {
            "order_code": updated["order_code"],
            "from_status": current_status,
            "to_status": updated["status"],
            "payment_status": updated["payment_status"],
            "note": payload.note or "",
        }
        if carrier_name:
            audit_payload["carrier_name"] = carrier_name
        if tracking_code:
            audit_payload["tracking_code"] = tracking_code
        if tracking_url:
            audit_payload["tracking_url"] = tracking_url
        if estimated_delivery_date:
            audit_payload["estimated_delivery_date"] = estimated_delivery_date

        event_hash = await append_audit_event(
            conn,
            actor_id=user.user_id,
            action="ORDER_STATUS_UPDATED",
            entity_type="order",
            entity_id=order_id,
            payload=audit_payload,
        )
    return AdminOrderStatusUpdateResponse(
        id=updated["id"],
        order_code=updated["order_code"],
        status=updated["status"],
        payment_status=updated["payment_status"],
        carrier_name=carrier_name,
        tracking_code=tracking_code,
        tracking_url=tracking_url,
        estimated_delivery_date=estimated_delivery_date,
        audit_event_hash=event_hash,
    )


async def list_admin_returns(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    page: int,
    page_size: int,
    status: str | None,
    warehouse_id: UUID | None,
) -> AdminReturnListResponse:
    page = max(1, page)
    page_size = min(max(1, page_size), MAX_PAGE_SIZE)
    offset = (page - 1) * page_size
    if warehouse_id is not None:
        enforce_branch_scope(user, warehouse_id)
    if user.role != UserRole.SUPER_ADMIN:
        warehouse_id = _manager_branch(user)

    async with pool.acquire() as conn:
        total = await repo.count_admin_returns(conn, status, warehouse_id)
        rows = await repo.list_admin_returns(conn, status, warehouse_id, page_size, offset)
    total_int = int(total or 0)
    return AdminReturnListResponse(
        items=[
            AdminReturnItem(
                id=r["id"],
                order_id=r["order_id"],
                order_code=r["order_code"],
                order_total_vnd=int(r["order_total_vnd"]),
                branch_warehouse_id=r["branch_warehouse_id"],
                warehouse_code=r["warehouse_code"],
                type=r["type"],
                status=r["status"],
                is_defective=bool(r["is_defective"]),
                refund_vnd=int(r["refund_vnd"]),
                reason=r["reason"],
                created_at=r["created_at"],
            )
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total=total_int,
        total_pages=math.ceil(total_int / page_size) if total_int else 0,
    )


async def review_admin_return(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    return_id: UUID,
    payload: AdminReturnReviewRequest,
) -> AdminReturnReviewResponse:
    async with pool.acquire() as conn, conn.transaction():
        ret = await repo.lock_admin_return(conn, return_id)
        if ret is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy yêu cầu trả hàng.")
        if user.role != UserRole.SUPER_ADMIN:
            enforce_branch_scope(user, ret["branch_warehouse_id"])

        current_status = str(ret["status"])
        new_order_status = str(ret["order_status"])
        new_payment_status = str(ret["payment_status"])

        if payload.decision == "APPROVE":
            if current_status != "REQUESTED":
                raise_api_error(409, ErrorCode.CONFLICT, "Chỉ duyệt được yêu cầu đang chờ.")
            new_return_status = "APPROVED"
        elif payload.decision == "REJECT":
            if current_status not in ("REQUESTED", "APPROVED"):
                raise_api_error(409, ErrorCode.CONFLICT, "Không thể từ chối yêu cầu này.")
            new_return_status = "REJECTED"
            if new_order_status == "RETURN_REQUESTED":
                new_order_status = "COMPLETED"
        else:
            if current_status not in ("REQUESTED", "APPROVED", "RECEIVED"):
                raise_api_error(409, ErrorCode.CONFLICT, "Không thể hoàn tất yêu cầu này.")
            new_return_status = "COMPLETED"
            new_order_status = "RETURNED"
            if new_payment_status == "PAID":
                refund = int(ret["refund_vnd"])
                total = int(ret["order_total_vnd"])
                new_payment_status = "REFUNDED" if refund >= total else "PARTIALLY_REFUNDED"

        await repo.update_return_and_order(
            conn,
            return_id=return_id,
            order_id=ret["order_id"],
            reviewer_id=user.user_id,
            new_return_status=new_return_status,
            new_order_status=new_order_status,
            new_payment_status=new_payment_status,
        )
        event_hash = await append_audit_event(
            conn,
            actor_id=user.user_id,
            action=f"RETURN_{payload.decision}",
            entity_type="return_exchange",
            entity_id=return_id,
            payload={
                "order_id": str(ret["order_id"]),
                "decision": payload.decision,
                "refund_vnd": int(ret["refund_vnd"]),
                "note": payload.note or "",
            },
        )
    return AdminReturnReviewResponse(
        id=return_id,
        order_id=ret["order_id"],
        status=new_return_status,
        order_status=new_order_status,
        payment_status=new_payment_status,
        audit_event_hash=event_hash,
    )


# --- Admin Products & Variants CRUD ---
async def list_admin_products(
    pool: asyncpg.Pool,
    *,
    page: int,
    page_size: int,
    q: str | None,
    is_active: bool | None = None,
    category_id: UUID | None = None,
) -> AdminProductListResponse:
    page = max(1, page)
    page_size = min(max(1, page_size), MAX_PAGE_SIZE)
    offset = (page - 1) * page_size
    search_like = f"%{q.strip()}%" if q and q.strip() else None

    async with pool.acquire() as conn:
        summary = await repo.fetch_admin_products_summary(conn)
        total = await repo.count_admin_products(
            conn, search_like, is_active=is_active, category_id=category_id
        )
        rows = await repo.list_admin_products(
            conn,
            search_like,
            page_size,
            offset,
            is_active=is_active,
            category_id=category_id,
        )
        variant_rows = await repo.list_variants_for_products(conn, [r["id"] for r in rows])

    variants_by_product: dict[UUID, list[AdminVariantItem]] = {}
    for vr in variant_rows:
        item = AdminVariantItem(
            id=vr["id"],
            product_id=vr["product_id"],
            sku=vr["sku"],
            ean13=vr["ean13"],
            color=vr["color"],
            size=vr["size"],
            list_price_vnd=int(vr["list_price"]),
            sale_price_vnd=int(vr["sale_price"]),
            unit_cost_vnd=int(vr["unit_cost"]),
            is_active=bool(vr["is_active"]),
            available_stock=int(vr.get("available_stock") or 0),
        )
        variants_by_product.setdefault(vr["product_id"], []).append(item)

    total_int = int(total or 0)
    return AdminProductListResponse(
        items=[
            AdminProductItem(
                id=r["id"],
                spu_code=r["spu_code"],
                slug=r["slug"],
                name=r["name"],
                description=r["description"] or "",
                category_id=r["category_id"],
                category_name=r["category_name"],
                image_key=r["image_key"],
                is_active=bool(r["is_active"]),
                variant_count=int(r["variant_count"]),
                min_sale_price_vnd=int(r["min_sale_price_vnd"]),
                max_sale_price_vnd=int(r.get("max_sale_price_vnd") or r["min_sale_price_vnd"]),
                total_available_stock=int(r.get("total_available_stock") or 0),
                created_at=r["created_at"],
                variants=variants_by_product.get(r["id"], []),
            )
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total=total_int,
        total_pages=math.ceil(total_int / page_size) if total_int else 0,
        active_total=int(summary.get("active_total") or 0) if summary else 0,
        hidden_total=int(summary.get("hidden_total") or 0) if summary else 0,
        total_variants=int(summary.get("total_variants") or 0) if summary else 0,
    )


async def create_admin_product(
    pool: asyncpg.Pool, *, user: CurrentUser, payload: AdminProductCreateRequest
) -> AdminMutationResponse:
    async with pool.acquire() as conn, conn.transaction():
        try:
            row = await repo.insert_product(
                conn,
                category_id=payload.category_id,
                spu_code=payload.spu_code.strip().upper(),
                slug=payload.slug.strip().lower(),
                name=payload.name.strip(),
                description=payload.description.strip(),
                is_active=payload.is_active,
            )
        except asyncpg.UniqueViolationError:
            raise_api_error(409, ErrorCode.CONFLICT, "Mã SPU hoặc slug đã tồn tại.")
        except asyncpg.ForeignKeyViolationError:
            raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Danh mục không tồn tại.")

        if payload.image_key and payload.image_key.strip():
            await repo.upsert_primary_image(conn, row["id"], payload.image_key.strip())

        event_hash = await append_audit_event(
            conn,
            actor_id=user.user_id,
            action="PRODUCT_CREATED",
            entity_type="product",
            entity_id=row["id"],
            payload={"spu_code": row["spu_code"], "slug": row["slug"], "name": row["name"]},
        )
    return AdminMutationResponse(id=row["id"], audit_event_hash=event_hash)


async def update_admin_product(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    product_id: UUID,
    payload: AdminProductUpdateRequest,
) -> AdminMutationResponse:
    async with pool.acquire() as conn, conn.transaction():
        try:
            row = await repo.update_product(
                conn,
                product_id,
                category_id=payload.category_id,
                name=payload.name.strip() if payload.name is not None else None,
                description=(
                    payload.description.strip() if payload.description is not None else None
                ),
                is_active=payload.is_active,
            )
        except asyncpg.ForeignKeyViolationError:
            raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Danh mục không tồn tại.")
        if row is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy sản phẩm.")

        if payload.image_key and payload.image_key.strip():
            await repo.upsert_primary_image(conn, product_id, payload.image_key.strip())

        event_hash = await append_audit_event(
            conn,
            actor_id=user.user_id,
            action="PRODUCT_UPDATED",
            entity_type="product",
            entity_id=product_id,
            payload={
                "spu_code": row["spu_code"],
                "name": row["name"],
                "is_active": bool(row["is_active"]),
            },
        )
    return AdminMutationResponse(id=product_id, audit_event_hash=event_hash)


async def create_admin_variant(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    product_id: UUID,
    payload: AdminVariantCreateRequest,
) -> AdminMutationResponse:
    async with pool.acquire() as conn, conn.transaction():
        try:
            row = await repo.insert_variant(
                conn,
                product_id=product_id,
                sku=payload.sku.strip().upper(),
                ean13=payload.ean13.strip(),
                color=payload.color.strip(),
                size=payload.size.strip().upper(),
                list_price_vnd=payload.list_price_vnd,
                sale_price_vnd=payload.sale_price_vnd,
                unit_cost_vnd=payload.unit_cost_vnd,
                is_active=payload.is_active,
            )
        except asyncpg.UniqueViolationError:
            raise_api_error(409, ErrorCode.CONFLICT, "SKU hoặc mã vạch EAN-13 đã tồn tại.")
        except asyncpg.ForeignKeyViolationError:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Sản phẩm không tồn tại.")

        event_hash = await append_audit_event(
            conn,
            actor_id=user.user_id,
            action="VARIANT_CREATED",
            entity_type="product_variant",
            entity_id=row["id"],
            payload={"product_id": str(product_id), "sku": row["sku"]},
        )
    return AdminMutationResponse(id=row["id"], audit_event_hash=event_hash)


async def update_admin_variant(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    variant_id: UUID,
    payload: AdminVariantUpdateRequest,
) -> AdminMutationResponse:
    async with pool.acquire() as conn, conn.transaction():
        cur = await repo.get_variant_by_id(conn, variant_id)
        if cur is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy biến thể sản phẩm.")
        new_list = (
            payload.list_price_vnd if payload.list_price_vnd is not None else int(cur["list_price"])
        )
        new_sale = (
            payload.sale_price_vnd if payload.sale_price_vnd is not None else int(cur["sale_price"])
        )
        new_cost = (
            payload.unit_cost_vnd if payload.unit_cost_vnd is not None else int(cur["unit_cost"])
        )
        new_active = payload.is_active if payload.is_active is not None else bool(cur["is_active"])
        if not (0 < new_cost <= new_sale <= new_list):
            raise_api_error(
                422,
                ErrorCode.VALIDATION_ERROR,
                "Giá phải thoả mãn 0 < giá vốn <= giá bán <= giá niêm yết.",
            )

        updated = await repo.update_variant(
            conn,
            variant_id,
            list_price_vnd=new_list,
            sale_price_vnd=new_sale,
            unit_cost_vnd=new_cost,
            is_active=new_active,
        )
        event_hash = await append_audit_event(
            conn,
            actor_id=user.user_id,
            action="VARIANT_UPDATED",
            entity_type="product_variant",
            entity_id=variant_id,
            payload={
                "sku": updated["sku"],
                "sale_price_vnd": new_sale,
                "is_active": new_active,
            },
        )
    return AdminMutationResponse(id=variant_id, audit_event_hash=event_hash)


_POST_PURCHASE_TEMPLATES: dict[str, tuple[str, str]] = {
    "ORDER_CONFIRMED": (
        "KOMA STUDIO — Xác nhận đơn hàng {order_code}",
        "Cảm ơn bạn đã đặt hàng {order_code} tại KOMA STUDIO. Đơn của bạn đang được chuẩn bị.",
    ),
    "BOPIS_READY": (
        "KOMA STUDIO — Đơn {order_code} đã sẵn sàng nhận tại cửa hàng",
        "Đơn Click & Collect {order_code} đã sẵn sàng. Vui lòng ghé cửa hàng KOMA để nhận hàng.",
    ),
    "POST_DELIVERY_CARE": (
        "KOMA STUDIO — Chăm sóc sau mua đơn {order_code}",
        "Hy vọng bạn hài lòng với đơn {order_code}. Đánh giá sản phẩm để nhận ưu đãi lần mua tới!",
    ),
    "VOUCHER_FOLLOWUP": (
        "KOMA STUDIO — Quà tặng tri ân sau đơn {order_code}",
        "KOMA STUDIO gửi tặng mã giảm giá dùng chung Online & Cửa hàng cho lần mua tiếp theo.",
    ),
}


def _mask_recipient(recipient: str) -> str:
    val = recipient.strip()
    if "@" in val:
        local, domain = val.split("@", 1)
        prefix = local[:2] if len(local) >= 2 else local[:1]
        return f"{prefix}***@{domain}"
    if len(val) >= 6:
        return f"{val[:3]}****{val[-3:]}"
    return "***"


async def list_post_purchase_notifications(
    pool: asyncpg.Pool,
    *,
    limit: int = 25,
) -> PostPurchaseNotificationListResponse:
    safe_limit = max(1, min(limit, MAX_PAGE_SIZE))
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT id, payload, created_at
            FROM public.audit_events
            WHERE action = 'POST_PURCHASE_NOTIFICATION_SENT'
            ORDER BY created_at DESC
            LIMIT $1
            """,
            safe_limit,
        )
        total = await conn.fetchval(
            "SELECT COUNT(*)::int FROM public.audit_events "
            "WHERE action = 'POST_PURCHASE_NOTIFICATION_SENT'"
        )
    items: list[PostPurchaseNotificationItem] = []
    for r in rows:
        raw_payload = r["payload"]
        data = json.loads(raw_payload) if isinstance(raw_payload, str) else dict(raw_payload or {})
        raw_ch = data.get("channel")
        channel_val: Any = raw_ch if raw_ch in ("EMAIL", "SMS") else "EMAIL"
        raw_tr = data.get("trigger")
        trigger_val: Any = (
            raw_tr
            if raw_tr
            in ("ORDER_CONFIRMED", "BOPIS_READY", "POST_DELIVERY_CARE", "VOUCHER_FOLLOWUP")
            else "POST_DELIVERY_CARE"
        )
        raw_st = data.get("status")
        status_val: Any = (
            raw_st
            if raw_st in ("SENT_BREVO", "SIMULATED_SMS", "SIMULATED_EMAIL", "FAILED")
            else "SIMULATED_EMAIL"
        )
        items.append(
            PostPurchaseNotificationItem(
                id=r["id"],
                order_code=str(data.get("order_code") or ""),
                channel=channel_val,
                trigger=trigger_val,
                recipient_masked=str(data.get("recipient_masked") or "***"),
                status=status_val,
                message_preview=str(data.get("message_preview") or ""),
                created_at=r["created_at"],
            )
        )
    return PostPurchaseNotificationListResponse(items=items, total=int(total or len(items)))


async def send_post_purchase_notification(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    payload: PostPurchaseNotificationSendRequest,
) -> PostPurchaseNotificationItem:
    from app.modules.payments.emails import send_post_purchase_email

    order_code = payload.order_code.strip()
    recipient = payload.recipient.strip()
    subject_tpl, body_tpl = _POST_PURCHASE_TEMPLATES[payload.trigger]
    subject = subject_tpl.format(order_code=order_code)
    message_text = (payload.message or "").strip() or body_tpl.format(order_code=order_code)
    masked = _mask_recipient(recipient)

    async with pool.acquire() as conn:
        order_row = await conn.fetchrow(
            "SELECT id, order_code FROM public.orders WHERE order_code = $1",
            order_code,
        )
        if order_row is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, f"Không tìm thấy đơn hàng {order_code}.")
        order_id: UUID = order_row["id"]

        if payload.channel == "EMAIL":
            if "@" not in recipient or "." not in recipient.split("@", 1)[-1]:
                raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Địa chỉ email không hợp lệ.")
            sent_live = await send_post_purchase_email(
                to_email=recipient,
                subject=subject,
                text_content=message_text,
            )
            status_val: Any = "SENT_BREVO" if sent_live else "SIMULATED_EMAIL"
        else:
            status_val = "SIMULATED_SMS"

        audit_payload = {
            "order_code": order_code,
            "channel": payload.channel,
            "trigger": payload.trigger,
            "recipient_masked": masked,
            "status": status_val,
            "message_preview": message_text[:240],
        }
        async with conn.transaction():
            await append_audit_event(
                conn,
                actor_id=user.user_id,
                action="POST_PURCHASE_NOTIFICATION_SENT",
                entity_type="order",
                entity_id=order_id,
                payload=audit_payload,
            )
            created_row = await conn.fetchrow(
                """
                SELECT id, created_at
                FROM public.audit_events
                WHERE action = 'POST_PURCHASE_NOTIFICATION_SENT' AND entity_id = $1
                ORDER BY created_at DESC
                LIMIT 1
                """,
                order_id,
            )

    event_id = created_row["id"] if created_row is not None else order_id
    created_at = (
        created_row["created_at"]
        if created_row is not None and created_row["created_at"] is not None
        else datetime.now(UTC)
    )
    return PostPurchaseNotificationItem(
        id=event_id,
        order_code=order_code,
        channel=payload.channel,
        trigger=payload.trigger,
        recipient_masked=masked,
        status=status_val,
        message_preview=message_text[:240],
        created_at=created_at,
    )


def _pct_delta(current: int, previous: int) -> float | None:
    if previous <= 0:
        return None
    return round(((current - previous) / previous) * 100.0, 1)


async def get_admin_dashboard_summary(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    days: int = 7,
) -> AdminDashboardSummaryResponse:
    scoped_wh_id: UUID | None = None
    warehouse_scope: str | None = None
    if user.role != UserRole.SUPER_ADMIN:
        scoped_wh_id = _manager_branch(user)
        warehouse_scope = user.warehouse_code

    async with pool.acquire() as conn:
        kpi_row = await repo.fetch_dashboard_kpis(conn, days=days, warehouse_id=scoped_wh_id)
        todo_row = await repo.fetch_dashboard_todo(conn, warehouse_id=scoped_wh_id)
        channel_rows = await repo.fetch_dashboard_channels(
            conn, days=days, warehouse_id=scoped_wh_id
        )
        recent_rows = await repo.fetch_dashboard_recent_orders(
            conn, warehouse_id=scoped_wh_id, limit=6
        )
        low_stock_rows = await repo.fetch_dashboard_low_stock(
            conn, warehouse_id=scoped_wh_id, limit=5
        )

    net_rev = int(kpi_row["net_revenue_vnd"] or 0)
    prev_rev = int(kpi_row["prev_net_revenue_vnd"] or 0)
    orders_cnt = int(kpi_row["orders_count"] or 0)
    prev_orders = int(kpi_row["prev_orders_count"] or 0)
    returns_cnt = int(kpi_row["returns_count"] or 0)
    aov = round(net_rev / orders_cnt) if orders_cnt > 0 else 0
    return_rate = round((returns_cnt / orders_cnt) * 100.0, 1) if orders_cnt > 0 else 0.0

    total_channel_rev = sum(int(r["net_revenue_vnd"] or 0) for r in channel_rows)
    channels = [
        DashboardChannelItem(
            channel=str(r["channel"]),
            orders_count=int(r["orders_count"] or 0),
            net_revenue_vnd=int(r["net_revenue_vnd"] or 0),
            share_pct=round((int(r["net_revenue_vnd"] or 0) / total_channel_rev) * 100.0, 1)
            if total_channel_rev > 0
            else 0.0,
        )
        for r in channel_rows
    ]

    recent_orders = [
        DashboardRecentOrderItem(
            id=r["id"],
            order_code=str(r["order_code"]),
            customer_name=str(r["customer_name"]),
            channel=str(r["channel"]),
            warehouse_code=str(r["warehouse_code"]),
            total_vnd=int(r["total_vnd"] or 0),
            status=str(r["status"]),
            payment_status=str(r["payment_status"]),
            created_at=r["created_at"],
        )
        for r in recent_rows
    ]

    low_stock_items = [
        DashboardLowStockItem(
            sku=str(r["sku"]),
            product_name=str(r["product_name"]),
            color=str(r["color"]) if r["color"] is not None else None,
            size=str(r["size"]) if r["size"] is not None else None,
            warehouse_code=str(r["warehouse_code"]),
            warehouse_name=str(r["warehouse_name"]),
            available_qty=int(r["available_qty"] or 0),
        )
        for r in low_stock_rows
    ]

    return AdminDashboardSummaryResponse(
        days=days,
        warehouse_scope=warehouse_scope,
        kpis=DashboardKpis(
            net_revenue_vnd=net_rev,
            prev_net_revenue_vnd=prev_rev,
            revenue_delta_pct=_pct_delta(net_rev, prev_rev),
            orders_count=orders_cnt,
            prev_orders_count=prev_orders,
            orders_delta_pct=_pct_delta(orders_cnt, prev_orders),
            aov_vnd=aov,
            returns_count=returns_cnt,
            return_rate_pct=return_rate,
            active_vouchers_count=int(kpi_row["active_vouchers_count"] or 0),
        ),
        todo=DashboardTodoCounts(
            pending_orders=int(todo_row["pending_orders"] or 0),
            pending_returns=int(todo_row["pending_returns"] or 0),
            low_stock_skus=int(todo_row["low_stock_skus"] or 0),
            draft_transfers=int(todo_row["draft_transfers"] or 0),
            open_fraud_alerts=int(todo_row["open_fraud_alerts"] or 0),
            high_qc_alerts=int(todo_row["high_qc_alerts"] or 0),
        ),
        channels=channels,
        recent_orders=recent_orders,
        low_stock_items=low_stock_items,
        generated_at=datetime.now(UTC),
    )
