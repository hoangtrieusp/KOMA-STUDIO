"""Business logic service for payments module."""

import hashlib
import json
import logging
import secrets
import time
from datetime import UTC, datetime
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.config import get_settings
from app.core.deps import CurrentUser, enforce_branch_scope, raise_api_error
from app.modules.orders import repo as orders_repo
from app.modules.orders import service as orders_service
from app.modules.payments import payos, repo
from app.modules.payments.schemas import (
    CreateLinkRequest,
    CreateLinkResponse,
    ModulePingResponse,
    PaymentStatusResponse,
    PayOSWebhookIn,
    WebhookAck,
)

logger = logging.getLogger(__name__)

PROVIDER_PAYOS = "PAYOS"
OFFLINE_PROVIDERS = frozenset({"COD", "CASH", "POS_QR"})
_DEV_MOCK_KEY = "koma-dev-mock-checksum-key-not-a-secret"
_STAFF = (UserRole.POS_STAFF, UserRole.STORE_MANAGER, UserRole.SUPER_ADMIN)

# Throttle live payOS GET /v2/payment-requests/{orderCode} reconciliation per order
# so SSE 2.5s polling ticks never hammer payOS upstream.
_RECONCILE_MIN_INTERVAL_SEC = 5.0
_RECONCILE_CACHE_MAX = 2000
_LAST_RECONCILE_TS: dict[UUID, float] = {}

# (to_email, order_code, total_vnd) for the router to mail after commit
EmailJob = tuple[str, str, int]


def _should_reconcile(order_id: UUID, *, force: bool = False) -> bool:
    now = time.monotonic()
    if len(_LAST_RECONCILE_TS) >= _RECONCILE_CACHE_MAX:
        _LAST_RECONCILE_TS.clear()
    last = _LAST_RECONCILE_TS.get(order_id)
    if not force and last is not None and now - last < _RECONCILE_MIN_INTERVAL_SEC:
        return False
    _LAST_RECONCILE_TS[order_id] = now
    return True


def clear_reconcile_throttle() -> None:
    """Test helper to reset in-memory payOS reconciliation throttle."""
    _LAST_RECONCILE_TS.clear()


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


# ------------------------------------------------------------- settings
def _setting(name: str) -> str:
    raw = getattr(get_settings(), name, None)  # None until SV1 declares the field
    if raw is None:
        return ""
    return raw.get_secret_value() if hasattr(raw, "get_secret_value") else str(raw)


def checksum_key() -> str:
    key = _setting("payos_checksum_key")
    if key:
        return key
    settings = get_settings()
    if settings.payment_mode == "MOCK_GATEWAY" and settings.environment == "development":
        return _DEV_MOCK_KEY
    raise_api_error(503, ErrorCode.SERVICE_UNAVAILABLE, "Payment gateway is not configured")


def _web_url(name: str, path: str) -> str:
    return _setting(name) or f"{get_settings().cors_origin_list[0]}{path}"


# ------------------------------------------------------------- pure helpers
def scoped_key(order_id: UUID, client_key: str) -> str:
    """UNIQUE(provider, idempotency_key) is global, so namespace the client key per order."""
    return f"{order_id}:{client_key}"


def classify_webhook(
    *,
    success: bool,
    attempt_status: str,
    paid_vnd: int,
    attempt_vnd: int,
    order_vnd: int,
    currency: str,
) -> str:
    if not success:
        return "IGNORED"
    if attempt_status == "SUCCEEDED":
        return "DUPLICATE"
    if currency != "VND" or paid_vnd != attempt_vnd or paid_vnd != order_vnd:
        return "AMOUNT_MISMATCH"
    return "SETTLE"


def refund_delta(*, returned_vnd: int, captured_vnd: int, refunded_vnd: int) -> int:
    return max(0, min(returned_vnd, captured_vnd) - refunded_vnd)


def audit_hash(
    prev: str, action: str, entity_type: str, entity_id: UUID | None, payload_json: str
) -> str:
    # Same layout as anonymize_user_account (009); system actor is the empty string.
    raw = f"{prev}||{action}|{entity_type}|{entity_id or ''}|{payload_json}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def _audit(
    conn: asyncpg.Connection, action: str, order_id: UUID | None, payload: dict[str, int | str]
) -> None:
    body = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    prev = await repo.lock_audit_chain(conn)
    await repo.insert_audit(
        conn,
        action=action,
        entity_type="order",
        entity_id=order_id,
        payload_json=body,
        prev_hash=prev,
        event_hash=audit_hash(prev, action, "order", order_id, body),
    )


# ------------------------------------------------------------- create link
def _link_response(
    attempt: asyncpg.Record, *, checkout_url: str, qr_code: str | None, reused: bool
) -> CreateLinkResponse:
    return CreateLinkResponse(
        attempt_id=attempt["id"],
        order_id=attempt["order_id"],
        payos_order_code=attempt["payos_order_code"],
        amount_vnd=int(attempt["amount_vnd"]),
        status=attempt["status"],
        mode=get_settings().payment_mode,
        checkout_url=checkout_url,
        qr_code=qr_code,
        expires_at=attempt["expires_at"],
        reused=reused,
    )


def _checkout_url(link_id: str) -> str:
    if get_settings().payment_mode == "PAYOS":
        return f"https://pay.payos.vn/web/{link_id}"
    return _web_url("payos_return_url", "/checkout/return") + f"?mock_link={link_id}"


async def create_link(
    pool: asyncpg.Pool, user: CurrentUser, body: CreateLinkRequest
) -> CreateLinkResponse:
    mode = get_settings().payment_mode
    key = checksum_key()
    client_id, api_key = _setting("payos_client_id"), _setting("payos_api_key")
    if mode == "PAYOS" and not (client_id and api_key):
        raise_api_error(503, ErrorCode.SERVICE_UNAVAILABLE, "Payment gateway is not configured")
    idem = scoped_key(body.order_id, body.idempotency_key)

    # Tx 1: claim the attempt under the order lock. The gateway is called outside any tx.
    async with pool.acquire() as conn, conn.transaction():
        order = await repo.lock_order(conn, body.order_id)
        if order is None or order["user_id"] != user.user_id:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
        if order["payment_status"] == "PAID":
            raise_api_error(409, ErrorCode.PAYMENT_ALREADY_SUCCEEDED, "Order is already paid")
        if order["status"] != "PENDING_PAYMENT":
            raise_api_error(409, ErrorCode.CONFLICT, "Order is not awaiting payment")

        old = await repo.get_attempt_by_key(conn, PROVIDER_PAYOS, idem)
        old = old or await repo.get_live_attempt(conn, body.order_id)
        if old is not None:
            if old["expires_at"] is not None and old["expires_at"] <= datetime.now(UTC):
                raise_api_error(409, ErrorCode.RESERVATION_EXPIRED, "Payment link has expired")
            if old["status"] == "INITIATED":
                raise_api_error(
                    409, ErrorCode.IDEMPOTENCY_IN_PROGRESS, "Link is being created; retry shortly"
                )
            if old["status"] != "PENDING" or not old["provider_tx_id"]:
                raise_api_error(409, ErrorCode.IDEMPOTENCY_CONFLICT, "Use a new idempotency_key")
            url = old["checkout_url"] or _checkout_url(old["provider_tx_id"])
            return _link_response(
                old,
                checkout_url=url,
                qr_code=old["qr_code"],
                reused=True,
            )

        expires_at = await orders_repo.get_reservation_expiry(conn, body.order_id)
        if expires_at is None or (expires_at - datetime.now(UTC)).total_seconds() < 60:
            raise_api_error(409, ErrorCode.RESERVATION_EXPIRED, "Stock reservation has expired")
        code = 10**12 + secrets.randbelow(10**12)
        attempt_id = await repo.insert_attempt(
            conn,
            order_id=body.order_id,
            provider=PROVIDER_PAYOS,
            payos_order_code=code,
            idempotency_key=idem,
            amount_vnd=int(order["total_vnd"]),
            status="INITIATED",
            expires_at=expires_at,
        )
        amount = int(order["total_vnd"])

    qr_code: str | None = None
    if mode == "PAYOS":
        base_return = _web_url("payos_return_url", "/checkout/success")
        sep = "&" if "?" in base_return else "?"
        return_url = (
            base_return
            if "order_id=" in base_return
            else f"{base_return}{sep}order_id={body.order_id}"
        )
        try:
            data = await payos.create_payment_link(
                client_id=client_id,
                api_key=api_key,
                checksum_key=key,
                order_code=code,
                amount_vnd=amount,
                description=f"KM{code % 10**7:07d}",  # 9 chars: non-linked bank limit
                return_url=return_url,
                cancel_url=_web_url("payos_cancel_url", "/checkout/cancel"),
                expired_at=int(expires_at.timestamp()),
            )
        except Exception:
            async with pool.acquire() as conn:
                await repo.mark_attempt_failed(conn, attempt_id)
            raise
        link_id, url = str(data["paymentLinkId"]), str(data["checkoutUrl"])
        qr_code = data.get("qrCode")
    else:
        link_id = f"mock-{code}"
        url = _checkout_url(link_id)
        qr_code = f"MOCK-VIETQR|{code}|{amount}"

    async with pool.acquire() as conn:
        await repo.set_attempt_link(
            conn,
            attempt_id,
            link_id,
            checkout_url=url,
            qr_code=qr_code,
        )
        attempt = await repo.get_attempt_by_key(conn, PROVIDER_PAYOS, idem)
    assert attempt is not None
    return _link_response(attempt, checkout_url=url, qr_code=qr_code, reused=False)


# ------------------------------------------------------------- webhook
async def _settle(
    conn: asyncpg.Connection, order: asyncpg.Record, attempt: asyncpg.Record
) -> tuple[str, EmailJob | None]:
    order_id: UUID = order["id"]
    amount = int(attempt["amount_vnd"])
    await repo.insert_ledger(
        conn,
        order_id=order_id,
        attempt_id=attempt["id"],
        entry_type="CAPTURE",
        signed_amount_vnd=amount,
    )
    await repo.mark_attempt_succeeded(conn, attempt["id"])

    prior_status = str(order["status"])
    payable = prior_status == "PENDING_PAYMENT" and order["payment_status"] != "PAID"
    if payable:
        _, usable, ordered = await repo.reservation_coverage(conn, order_id)
        if ordered > 0 and usable == ordered:
            await repo.commit_reservations(conn, order_id)
            await repo.mark_order_paid(conn, order_id, "CONFIRMED")
            await orders_service.sign_receipt(conn, order_id)
            email = order["email"]
            job = (email, order["order_code"], amount) if email else None
            return "PAID", job
        # Money arrived too late: keep it on the books, free leftover stock, no receipt.
        for rid in await orders_repo.list_active_reservation_ids(conn, order_id):
            await orders_repo.release_reservation(conn, rid, "PAID_AFTER_EXPIRY")
        await orders_repo.mark_cancelled(
            conn,
            order_id,
            status="CANCELLED",
            reason="PAID_NEEDS_REFUND: Paid after reservation expired",
        )
    else:
        # Late payment race after order was already cancelled/closed: release any stray holds.
        for rid in await orders_repo.list_active_reservation_ids(conn, order_id):
            await orders_repo.release_reservation(conn, rid, "PAID_AFTER_CANCEL")
    if order["payment_status"] != "PAID":
        await repo.set_payment_status(conn, order_id, "PAID")
    await _audit(
        conn,
        "PAYMENT_NEEDS_REFUND",
        order_id,
        {
            "flag": "PAID_NEEDS_REFUND",
            "prior_order_status": prior_status,
            "amount_vnd": amount,
            "payos_order_code": int(attempt["payos_order_code"]),
        },
    )
    logger.warning(
        "PAID_NEEDS_REFUND order_id=%s prior_status=%s payos_order_code=%s amount_vnd=%d",
        str(order_id),
        prior_status,
        str(attempt["payos_order_code"]),
        amount,
    )
    return "PAID_NEEDS_REFUND", None


async def handle_webhook(
    pool: asyncpg.Pool, body: PayOSWebhookIn
) -> tuple[WebhookAck, EmailJob | None]:
    # Authenticate before touching settings or the DB: fail closed with 401, never 503.
    configured_key = _setting("payos_checksum_key")
    if configured_key:
        key: str = configured_key
    elif (
        get_settings().payment_mode == "MOCK_GATEWAY"
        and get_settings().environment == "development"
    ):
        key = _DEV_MOCK_KEY
    else:
        key = ""
    if not payos.verify(body.data, body.signature, key):
        logger.warning("payOS webhook rejected: bad signature")
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Invalid webhook signature")
    data = body.data
    try:
        code = int(data["orderCode"])
        paid = int(data["amount"])
    except (KeyError, TypeError, ValueError):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "orderCode and amount are required")
    if not 0 < code < 2**63:
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Invalid orderCode")

    async with pool.acquire() as conn, conn.transaction():
        attempt = await repo.get_attempt_by_code(conn, code)
        if attempt is None:
            # Also hit by the sample payload payOS sends when registering the URL: ack it.
            await _audit(conn, "PAYOS_WEBHOOK_UNKNOWN_ORDER", None, {"payos_order_code": code})
            return WebhookAck(result="UNKNOWN_ORDER"), None
        order = await repo.lock_order(conn, attempt["order_id"])
        attempt = await repo.get_attempt_by_code(conn, code)  # re-read under the lock
        assert order is not None and attempt is not None
        decision = classify_webhook(
            success=body.success and data.get("code") == "00",
            attempt_status=attempt["status"],
            paid_vnd=paid,
            attempt_vnd=int(attempt["amount_vnd"]),
            order_vnd=int(order["total_vnd"]),
            currency=str(data.get("currency", "VND")),
        )
        if decision == "AMOUNT_MISMATCH":
            await _audit(
                conn,
                "PAYOS_WEBHOOK_AMOUNT_MISMATCH",
                order["id"],
                {"paid_vnd": paid, "expected_vnd": int(order["total_vnd"])},
            )
        if decision != "SETTLE":
            return WebhookAck(result=decision), None
        result, job = await _settle(conn, order, attempt)
    return WebhookAck(result=result), job


# ------------------------------------------------------------- reconcile & status
async def reconcile_pending_payment(
    pool: asyncpg.Pool, order_id: UUID, *, force: bool = False
) -> str | None:
    """Reconcile a PENDING_PAYMENT order directly with payOS when webhooks are delayed/missed.

    Returns settle outcome ("PAID" / "PAID_NEEDS_REFUND" / "CANCELLED") if state changed, else None.
    """
    if get_settings().payment_mode != "PAYOS":
        return None
    client_id, api_key = _setting("payos_client_id"), _setting("payos_api_key")
    if not (client_id and api_key):
        return None
    if not _should_reconcile(order_id, force=force):
        return None

    async with pool.acquire() as conn:
        attempt = await repo.get_latest_payos_attempt(conn, order_id)
        if attempt is None or attempt["status"] not in ("INITIATED", "PENDING"):
            return None
        payos_code = int(attempt["payos_order_code"])

    # External HTTP call MUST happen outside DB transaction / row locks.
    upstream = await payos.get_payment_link_info(
        client_id=client_id,
        api_key=api_key,
        order_code=payos_code,
    )
    if upstream is None:
        return None

    upstream_status = str(upstream.get("status") or "").upper()
    if upstream_status == "PAID":
        try:
            paid_vnd = int(upstream.get("amountPaid") or upstream.get("amount") or 0)
        except (TypeError, ValueError):
            return None
        async with pool.acquire() as conn, conn.transaction():
            order = await repo.lock_order(conn, order_id)
            locked_attempt = await repo.get_attempt_by_code(conn, payos_code)
            if order is None or locked_attempt is None:
                return None
            decision = classify_webhook(
                success=True,
                attempt_status=locked_attempt["status"],
                paid_vnd=paid_vnd,
                attempt_vnd=int(locked_attempt["amount_vnd"]),
                order_vnd=int(order["total_vnd"]),
                currency="VND",
            )
            if decision == "AMOUNT_MISMATCH":
                await _audit(
                    conn,
                    "PAYOS_RECONCILE_AMOUNT_MISMATCH",
                    order["id"],
                    {"paid_vnd": paid_vnd, "expected_vnd": int(order["total_vnd"])},
                )
                return None
            if decision != "SETTLE":
                return None
            result, _ = await _settle(conn, order, locked_attempt)
            await _audit(
                conn,
                "PAYOS_PENDING_RECONCILED",
                order["id"],
                {"payos_order_code": payos_code, "result": result},
            )
            return result

    if upstream_status in ("CANCELLED", "EXPIRED"):
        async with pool.acquire() as conn, conn.transaction():
            locked_attempt = await repo.get_attempt_by_code(conn, payos_code)
            if locked_attempt is not None and locked_attempt["status"] in ("INITIATED", "PENDING"):
                await repo.mark_attempt_cancelled(conn, locked_attempt["id"])
                await _audit(
                    conn,
                    "PAYOS_RECONCILED_CANCELLED",
                    order_id,
                    {"payos_order_code": payos_code, "upstream_status": upstream_status},
                )
                return "CANCELLED"
    return None


async def get_status(
    pool: asyncpg.Pool, user: CurrentUser, order_id: UUID
) -> PaymentStatusResponse:
    async with pool.acquire() as conn:
        order = await repo.get_order(conn, order_id)
        if order is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
        if order["user_id"] != user.user_id:
            if user.role not in _STAFF:
                raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
            enforce_branch_scope(user, order["warehouse_id"])
        needs_reconcile = (
            order["status"] == "PENDING_PAYMENT" and order["payment_status"] != "PAID"
        )

    if needs_reconcile:
        reconciled = await reconcile_pending_payment(pool, order_id)
        if reconciled is not None:
            async with pool.acquire() as conn:
                refreshed = await repo.get_order(conn, order_id)
                if refreshed is not None:
                    order = refreshed

    async with pool.acquire() as conn:
        attempt_status = await repo.latest_attempt_status(conn, order_id)
        _, refunded = await repo.ledger_totals(conn, order_id)
    return PaymentStatusResponse(
        order_id=order["id"],
        order_code=order["order_code"],
        status=order["status"],
        payment_status=order["payment_status"],
        total_vnd=int(order["total_vnd"]),
        refunded_vnd=refunded,
        attempt_status=attempt_status,
        paid_at=order["paid_at"],
        has_receipt_signature=bool(order["receipt_signature"]),
    )


async def get_status_by_payos_code(
    pool: asyncpg.Pool, user: CurrentUser, payos_order_code: int
) -> PaymentStatusResponse:
    async with pool.acquire() as conn:
        attempt = await repo.get_attempt_by_code(conn, payos_order_code)
        if attempt is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Payment attempt not found")
        order_id: UUID = attempt["order_id"]
    return await get_status(pool, user, order_id)


async def cancel_payment_by_payos_code(
    pool: asyncpg.Pool, user: CurrentUser, payos_order_code: int
) -> PaymentStatusResponse:
    """Cancel an unpaid payOS payment attempt when customer returns via cancelUrl.

    Reconciles with payOS first so a late-arriving payment is settled (or flagged
    PAID_NEEDS_REFUND) rather than silently discarded by a race-condition cancel click.
    """
    async with pool.acquire() as conn:
        attempt = await repo.get_attempt_by_code(conn, payos_order_code)
        if attempt is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Payment attempt not found")
        order = await repo.get_order(conn, attempt["order_id"])
        if order is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
        if order["user_id"] != user.user_id:
            if user.role not in _STAFF:
                raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
            enforce_branch_scope(user, order["warehouse_id"])
        order_id: UUID = order["id"]
        attempt_id: UUID = attempt["id"]
        should_cancel_upstream = (
            order["payment_status"] != "PAID"
            and attempt["status"] in ("INITIATED", "PENDING")
            and get_settings().payment_mode == "PAYOS"
        )

    if should_cancel_upstream:
        reconciled = await reconcile_pending_payment(pool, order_id, force=True)
        if reconciled in ("PAID", "PAID_NEEDS_REFUND"):
            return await get_status(pool, user, order_id)
        client_id, api_key = _setting("payos_client_id"), _setting("payos_api_key")
        if client_id and api_key:
            await payos.cancel_payment_link(
                client_id=client_id,
                api_key=api_key,
                order_code=payos_order_code,
            )

    async with pool.acquire() as conn, conn.transaction():
        locked_order = await repo.lock_order(conn, order_id)
        if locked_order is not None and locked_order["payment_status"] != "PAID":
            await repo.mark_attempt_cancelled(conn, attempt_id)
            await _audit(
                conn,
                "PAYOS_LINK_CANCELLED_BY_USER",
                order_id,
                {"payos_order_code": payos_order_code},
            )

    return await get_status(pool, user, order_id)


# ------------------------------------------- internal (returns, COD, POS)
async def sync_order_refunds(conn: asyncpg.Connection, order_id: UUID) -> int:
    """Book COMPLETED returns not yet in the ledger. Idempotent; call inside a transaction.

    Books only; no money is transferred. Returns the newly booked amount.
    """
    order = await repo.lock_order(conn, order_id)
    if order is None:
        raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
    captured, refunded = await repo.ledger_totals(conn, order_id)
    delta = refund_delta(
        returned_vnd=await repo.completed_return_total(conn, order_id),
        captured_vnd=captured,
        refunded_vnd=refunded,
    )
    if delta:
        await repo.insert_ledger(
            conn, order_id=order_id, attempt_id=None, entry_type="REFUND", signed_amount_vnd=-delta
        )
        full = refunded + delta >= captured
        await repo.set_payment_status(conn, order_id, "REFUNDED" if full else "PARTIALLY_REFUNDED")
    return delta


async def record_offline_payment(conn: asyncpg.Connection, order_id: UUID, provider: str) -> None:
    """COD / cash / counter QR. Caller handles auth, branch scope and the transaction.

    POS orders deduct stock via pos_deduct_stock_batch_atomic, so they have no reservations.
    """
    if provider not in OFFLINE_PROVIDERS:
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Unsupported payment provider")
    order = await repo.lock_order(conn, order_id)
    if order is None:
        raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
    idem = scoped_key(order_id, "offline")
    if await repo.get_attempt_by_key(conn, provider, idem) is not None:
        return
    if order["payment_status"] == "PAID":
        raise_api_error(409, ErrorCode.PAYMENT_ALREADY_SUCCEEDED, "Order is already paid")
    if order["status"] in ("CANCELLED", "RETURNED"):
        raise_api_error(409, ErrorCode.CONFLICT, "Order cannot be paid")
    rows, usable, ordered = await repo.reservation_coverage(conn, order_id)
    if rows:
        if usable != ordered:
            raise_api_error(409, ErrorCode.RESERVATION_EXPIRED, "Stock reservation has expired")
        await repo.commit_reservations(conn, order_id)
    amount = int(order["total_vnd"])
    attempt_id = await repo.insert_attempt(
        conn,
        order_id=order_id,
        provider=provider,
        payos_order_code=None,
        idempotency_key=idem,
        amount_vnd=amount,
        status="INITIATED",
        expires_at=None,
    )
    await repo.insert_ledger(
        conn,
        order_id=order_id,
        attempt_id=attempt_id,
        entry_type="CAPTURE",
        signed_amount_vnd=amount,
    )
    await repo.mark_attempt_succeeded(conn, attempt_id)
    status = "CONFIRMED" if order["status"] == "PENDING_PAYMENT" else order["status"]
    await repo.mark_order_paid(conn, order_id, status)
    await orders_service.sign_receipt(conn, order_id)


def exchange_key(order_id: UUID, exchange_id: UUID) -> str:
    return scoped_key(order_id, f"exchange:{exchange_id}")


async def record_exchange_surcharge(
    conn: asyncpg.Connection,
    order_id: UUID,
    exchange_id: UUID,
    provider: str,
    amount_vnd: int,
) -> None:
    """Price difference of a counter exchange. Caller handles auth and the transaction.

    orders.total_vnd stays untouched because the original receipt is signed over it.
    """
    if provider not in OFFLINE_PROVIDERS or amount_vnd <= 0:
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Invalid surcharge payment")
    key = exchange_key(order_id, exchange_id)
    if await repo.get_attempt_by_key(conn, provider, key) is not None:
        return
    attempt_id = await repo.insert_attempt(
        conn,
        order_id=order_id,
        provider=provider,
        payos_order_code=None,
        idempotency_key=key,
        amount_vnd=amount_vnd,
        status="INITIATED",
        expires_at=None,
    )
    await repo.insert_ledger(
        conn,
        order_id=order_id,
        attempt_id=attempt_id,
        entry_type="CAPTURE",
        signed_amount_vnd=amount_vnd,
    )
    await repo.mark_attempt_succeeded(conn, attempt_id)


async def audit_order_event(
    conn: asyncpg.Connection, action: str, order_id: UUID, payload: dict[str, int | str]
) -> None:
    """Append a sensitive action to the audit hash chain (call inside a transaction)."""
    await _audit(conn, action, order_id, payload)
