import asyncio
from typing import cast
from uuid import uuid4

import asyncpg
import pytest
from app.modules.payments import payos, service
from app.modules.payments.schemas import CreateLinkRequest, PayOSWebhookIn
from fastapi import HTTPException

# Public sample from the payOS signature docs (PHP example) -- not a real secret.
DOC_KEY = "1a54716c8f0efb2744fb28b6e38b25da7f67a925d98bc1c18bd8faaecadd7675"
DOC_SIG = "412e915d2871504ed31be63c8f62a149a4410d34c4c42affc9006ef9917eaa03"
DOC_DATA = {
    "orderCode": 123,
    "amount": 3000,
    "description": "VQRIO123",
    "accountNumber": "12345678",
    "reference": "TF230204212323",
    "transactionDateTime": "2023-02-04 18:25:00",
    "currency": "VND",
    "paymentLinkId": "124c33293c43417ab7879e14c8d9eb18",
    "code": "00",
    "desc": "Thành công",
    "counterAccountBankId": "",
    "counterAccountBankName": "",
    "counterAccountName": "",
    "counterAccountNumber": None,  # null must sign as empty string
    "virtualAccountName": "",
    "virtualAccountNumber": "",
}


def test_signature_matches_payos_sample() -> None:
    assert payos.sign(DOC_DATA, DOC_KEY) == DOC_SIG
    assert payos.verify(DOC_DATA, DOC_SIG, DOC_KEY)


@pytest.mark.parametrize("signature", ["", "0" * 64, "é" * 64, DOC_SIG.upper()])
def test_bad_signatures_rejected(signature: str) -> None:
    assert not payos.verify(DOC_DATA, signature, DOC_KEY)


def test_webhook_401_when_gateway_key_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    """Unconfigured gateway must reject webhooks with 401, never leak 503 before auth."""
    monkeypatch.setattr(service, "_setting", lambda _name: "")
    monkeypatch.setattr(service, "get_settings", lambda: type("S", (), {
        "payment_mode": "PAYOS", "environment": "production",
    })())
    body = PayOSWebhookIn(code="00", success=True, data=DOC_DATA, signature=DOC_SIG)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(service.handle_webhook(cast(asyncpg.Pool, None), body))
    assert exc.value.status_code == 401


@pytest.mark.parametrize(
    ("data", "signature"),
    [(DOC_DATA, ""), ({**DOC_DATA, "amount": 1}, DOC_SIG)],
    ids=["missing-signature", "tampered-amount"],
)
def test_webhook_401_before_db(monkeypatch: pytest.MonkeyPatch, data: dict, signature: str) -> None:
    monkeypatch.setattr(service, "checksum_key", lambda: DOC_KEY)
    body = PayOSWebhookIn(code="00", success=True, data=data, signature=signature)
    with pytest.raises(HTTPException) as exc:
        no_db = cast(asyncpg.Pool, None)  # any DB access would raise, proving none happens
        asyncio.run(service.handle_webhook(no_db, body))
    assert exc.value.status_code == 401


@pytest.mark.parametrize(
    ("status", "paid", "expected"),
    [
        ("PENDING", 15000, "SETTLE"),
        ("SUCCEEDED", 15000, "DUPLICATE"),
        ("PENDING", 14000, "AMOUNT_MISMATCH"),
    ],
)
def test_classify_webhook(status: str, paid: int, expected: str) -> None:
    got = service.classify_webhook(
        success=True,
        attempt_status=status,
        paid_vnd=paid,
        attempt_vnd=15000,
        order_vnd=15000,
        currency="VND",
    )
    assert got == expected


def test_idempotency_key_scoped_per_order() -> None:
    assert service.scoped_key(uuid4(), "same-key") != service.scoped_key(uuid4(), "same-key")


def test_client_cannot_send_amount() -> None:
    assert "amount_vnd" not in CreateLinkRequest.model_fields


def test_refund_delta_is_idempotent_and_capped() -> None:
    assert service.refund_delta(returned_vnd=5000, captured_vnd=15000, refunded_vnd=0) == 5000
    assert service.refund_delta(returned_vnd=5000, captured_vnd=15000, refunded_vnd=5000) == 0
    assert service.refund_delta(returned_vnd=99000, captured_vnd=15000, refunded_vnd=0) == 15000


def test_create_link_reuses_stored_qr_and_rejects_expired(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import UTC, datetime, timedelta

    from app.core.deps import CurrentUser
    from koma_contracts import UserRole

    user_id = uuid4()
    order_id = uuid4()
    attempt_id = uuid4()
    now = datetime.now(UTC)
    me = CurrentUser(user_id=user_id, email="a@koma.vn", role=UserRole.CUSTOMER)
    order_row = {
        "id": order_id,
        "user_id": user_id,
        "status": "PENDING_PAYMENT",
        "payment_status": "UNPAID",
        "total_vnd": 15000,
    }
    live_attempt = {
        "id": attempt_id,
        "order_id": order_id,
        "payos_order_code": 1234567890123,
        "amount_vnd": 15000,
        "status": "PENDING",
        "provider_tx_id": "mock-1234567890123",
        "checkout_url": "https://pay.payos.vn/web/persisted-link",
        "qr_code": "000201010212-VIETQR",
        "expires_at": now + timedelta(minutes=10),
    }

    class _Tx:
        async def __aenter__(self) -> "_Tx":
            return self

        async def __aexit__(self, *_a: object) -> bool:
            return False

    class _Conn:
        def transaction(self) -> _Tx:
            return _Tx()

    class _Acq:
        async def __aenter__(self) -> _Conn:
            return _Conn()

        async def __aexit__(self, *_a: object) -> bool:
            return False

    class _Pool:
        def acquire(self) -> _Acq:
            return _Acq()

    async def _lock_order(_c: object, _oid: object) -> dict:
        return order_row

    async def _get_attempt(_c: object, _p: object, _k: object) -> dict:
        return live_attempt

    monkeypatch.setattr(service, "checksum_key", lambda: DOC_KEY)
    monkeypatch.setattr(service.repo, "lock_order", _lock_order)
    monkeypatch.setattr(service.repo, "get_attempt_by_key", _get_attempt)

    pool = cast(asyncpg.Pool, _Pool())
    req = CreateLinkRequest(order_id=order_id, idempotency_key="idem-key-0001")
    res = asyncio.run(service.create_link(pool, me, req))
    assert res.reused is True
    assert res.checkout_url == "https://pay.payos.vn/web/persisted-link"
    assert res.qr_code == "000201010212-VIETQR"

    expired_attempt = {**live_attempt, "expires_at": now - timedelta(seconds=5)}

    async def _get_expired(_c: object, _p: object, _k: object) -> dict:
        return expired_attempt

    monkeypatch.setattr(service.repo, "get_attempt_by_key", _get_expired)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(service.create_link(pool, me, req))
    assert exc.value.status_code == 409
    assert "RESERVATION_EXPIRED" in str(exc.value.detail)


def test_create_link_persists_checkout_url_and_qr_code(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import UTC, datetime, timedelta

    from app.core.deps import CurrentUser
    from koma_contracts import UserRole

    user_id = uuid4()
    order_id = uuid4()
    attempt_id = uuid4()
    expires = datetime.now(UTC) + timedelta(minutes=15)
    me = CurrentUser(user_id=user_id, email="a@koma.vn", role=UserRole.CUSTOMER)
    saved: dict[str, object] = {}

    class _Tx:
        async def __aenter__(self) -> "_Tx":
            return self

        async def __aexit__(self, *_a: object) -> bool:
            return False

    class _Conn:
        def transaction(self) -> _Tx:
            return _Tx()

    class _Acq:
        async def __aenter__(self) -> _Conn:
            return _Conn()

        async def __aexit__(self, *_a: object) -> bool:
            return False

    class _Pool:
        def acquire(self) -> _Acq:
            return _Acq()

    async def _lock_order(_c: object, _oid: object) -> dict:
        return {
            "id": order_id,
            "user_id": user_id,
            "status": "PENDING_PAYMENT",
            "payment_status": "UNPAID",
            "total_vnd": 15000,
        }

    calls = {"n": 0}

    async def _get_by_key(_c: object, _p: object, _k: object) -> dict | None:
        calls["n"] += 1
        if calls["n"] == 1:
            return None
        return {
            "id": attempt_id,
            "order_id": order_id,
            "payos_order_code": 1234567890123,
            "amount_vnd": 15000,
            "status": "PENDING",
            "provider_tx_id": saved["link_id"],
            "checkout_url": saved["checkout_url"],
            "qr_code": saved["qr_code"],
            "expires_at": expires,
        }

    async def _get_live(_c: object, _oid: object) -> None:
        return None

    async def _get_expiry(_c: object, _oid: object) -> datetime:
        return expires

    async def _insert_attempt(_c: object, **_kw: object) -> object:
        return attempt_id

    async def _set_link(
        _c: object, _aid: object, link_id: str, *, checkout_url: str, qr_code: str | None = None
    ) -> None:
        saved.update(link_id=link_id, checkout_url=checkout_url, qr_code=qr_code)

    monkeypatch.setattr(service, "checksum_key", lambda: DOC_KEY)
    monkeypatch.setattr(service.repo, "lock_order", _lock_order)
    monkeypatch.setattr(service.repo, "get_attempt_by_key", _get_by_key)
    monkeypatch.setattr(service.repo, "get_live_attempt", _get_live)
    monkeypatch.setattr(service.orders_repo, "get_reservation_expiry", _get_expiry)
    monkeypatch.setattr(service.repo, "insert_attempt", _insert_attempt)
    monkeypatch.setattr(service.repo, "set_attempt_link", _set_link)

    res = asyncio.run(
        service.create_link(
            cast(asyncpg.Pool, _Pool()),
            me,
            CreateLinkRequest(order_id=order_id, idempotency_key="idem-new-0001"),
        )
    )
    assert res.reused is False
    assert saved["checkout_url"] == res.checkout_url
    assert saved["qr_code"] == res.qr_code
    assert res.qr_code is not None and res.qr_code.startswith("MOCK-VIETQR|")