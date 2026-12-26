"""Unit tests for Wave 9 (PR #80): auth refresh grace window & payOS reconciliation/race."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

import asyncpg
import pytest
from app.core.config import get_settings
from app.modules.auth import service as auth_service
from app.modules.payments import service as pay_service
from fastapi import HTTPException


class _FakeTx:
    async def __aenter__(self) -> "_FakeTx":
        return self

    async def __aexit__(self, *_a: object) -> bool:
        return False


class _FakeConn:
    def transaction(self) -> _FakeTx:
        return _FakeTx()


class _FakeAcq:
    async def __aenter__(self) -> _FakeConn:
        return _FakeConn()

    async def __aexit__(self, *_a: object) -> bool:
        return False


class _FakePool:
    def acquire(self) -> _FakeAcq:
        return _FakeAcq()


@pytest.fixture(autouse=True)
def _reset_caches(monkeypatch: pytest.MonkeyPatch) -> Any:
    monkeypatch.setenv("JWT_SECRET", "test-only-koma-studio-jwt-secret-key-32-bytes-min")
    get_settings.cache_clear()
    auth_service.clear_recent_rotations()
    pay_service.clear_reconcile_throttle()
    yield
    auth_service.clear_recent_rotations()
    pay_service.clear_reconcile_throttle()
    get_settings.cache_clear()


def test_refresh_within_grace_window_replays_without_revoking_all(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    tok_id = uuid4()
    now = datetime.now(UTC)
    state: dict[str, Any] = {
        "revoked_at": None,
        "revoked_all": 0,
        "bumped": 0,
        "inserts": 0,
    }
    user_row = {
        "id": user_id,
        "email": "tab@koma.studio",
        "full_name": "Tab User",
        "role": "CUSTOMER",
        "branch_id": None,
        "warehouse_code": None,
        "token_version": 1,
        "is_anonymized": False,
    }

    async def _get_tok(_c: object, _h: str) -> dict[str, Any]:
        return {
            "id": tok_id,
            "user_id": user_id,
            "expires_at": now + timedelta(days=7),
            "revoked_at": state["revoked_at"],
        }

    async def _get_user(_c: object, _uid: object) -> dict[str, Any]:
        return user_row

    async def _revoke_one(_c: object, _tid: object) -> None:
        state["revoked_at"] = datetime.now(UTC)

    async def _insert_refresh(_c: object, _uid: object, _h: str, _exp: object) -> None:
        state["inserts"] += 1

    async def _revoke_all(_c: object, _uid: object) -> None:
        state["revoked_all"] += 1

    async def _bump(_c: object, _uid: object) -> None:
        state["bumped"] += 1

    monkeypatch.setattr(auth_service.repo, "get_refresh_token_for_update", _get_tok)
    monkeypatch.setattr(auth_service.repo, "get_user_by_id", _get_user)
    monkeypatch.setattr(auth_service.repo, "revoke_refresh_token", _revoke_one)
    monkeypatch.setattr(auth_service.repo, "insert_refresh_token", _insert_refresh)
    monkeypatch.setattr(auth_service.repo, "revoke_all_refresh_tokens", _revoke_all)
    monkeypatch.setattr(auth_service.repo, "bump_token_version", _bump)

    pool = cast(asyncpg.Pool, _FakePool())
    first = asyncio.run(auth_service.refresh_session(pool, "raw-refresh-token-1"))
    # Simulate Tab B racing with the exact same token within 8s grace window.
    second = asyncio.run(auth_service.refresh_session(pool, "raw-refresh-token-1"))

    assert second.access_token == first.access_token
    assert second.refresh_token == first.refresh_token
    assert state["inserts"] == 1
    assert state["revoked_all"] == 0
    assert state["bumped"] == 0


def test_refresh_reuse_after_grace_window_revokes_all_sessions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    now = datetime.now(UTC)
    called = {"revoked_all": 0, "bumped": 0}

    async def _get_tok(_c: object, _h: str) -> dict[str, Any]:
        return {
            "id": uuid4(),
            "user_id": user_id,
            "expires_at": now + timedelta(days=7),
            "revoked_at": now - timedelta(seconds=auth_service.REFRESH_REUSE_GRACE_SECONDS + 5),
        }

    async def _revoke_all(_c: object, _uid: object) -> None:
        called["revoked_all"] += 1

    async def _bump(_c: object, _uid: object) -> None:
        called["bumped"] += 1

    monkeypatch.setattr(auth_service.repo, "get_refresh_token_for_update", _get_tok)
    monkeypatch.setattr(auth_service.repo, "revoke_all_refresh_tokens", _revoke_all)
    monkeypatch.setattr(auth_service.repo, "bump_token_version", _bump)

    pool = cast(asyncpg.Pool, _FakePool())
    with pytest.raises(HTTPException) as exc:
        asyncio.run(auth_service.refresh_session(pool, "stolen-old-token"))
    assert exc.value.status_code == 401
    assert called["revoked_all"] == 1
    assert called["bumped"] == 1


def test_payos_reconcile_pending_payment_settles_paid_and_throttles(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    order_id = uuid4()
    attempt_id = uuid4()
    payos_code = 9876543210123
    audits: list[tuple[str, dict[str, Any]]] = []
    calls = {"gateway": 0, "committed": 0, "marked_paid": 0, "signed": 0}

    monkeypatch.setattr(
        pay_service,
        "get_settings",
        lambda: type("S", (), {"payment_mode": "PAYOS", "environment": "production"})(),
    )
    monkeypatch.setattr(
        pay_service,
        "_setting",
        lambda name: "configured" if name in ("payos_client_id", "payos_api_key") else "",
    )

    attempt = {
        "id": attempt_id,
        "order_id": order_id,
        "payos_order_code": payos_code,
        "amount_vnd": 250000,
        "status": "PENDING",
    }
    order = {
        "id": order_id,
        "order_code": "KM-TEST-001",
        "status": "PENDING_PAYMENT",
        "payment_status": "UNPAID",
        "total_vnd": 250000,
        "email": "buyer@koma.studio",
    }

    async def _latest(_c: object, _oid: object) -> dict[str, Any]:
        return attempt

    async def _gateway(**_kw: object) -> dict[str, Any]:
        calls["gateway"] += 1
        return {"status": "PAID", "amount": 250000, "amountPaid": 250000}

    async def _lock_order(_c: object, _oid: object) -> dict[str, Any]:
        return order

    async def _by_code(_c: object, _code: int) -> dict[str, Any]:
        return attempt

    async def _insert_ledger(*_a: object, **_kw: object) -> None:
        return None

    async def _mark_succ(_c: object, _aid: object) -> None:
        attempt["status"] = "SUCCEEDED"

    async def _coverage(_c: object, _oid: object) -> tuple[int, int, int]:
        return (1, 2, 2)

    async def _commit(_c: object, _oid: object) -> None:
        calls["committed"] += 1

    async def _mark_paid(_c: object, _oid: object, _st: str) -> None:
        calls["marked_paid"] += 1

    async def _sign(_c: object, _oid: object) -> None:
        calls["signed"] += 1

    async def _audit(_c: object, action: str, _oid: object, payload: dict[str, Any]) -> None:
        audits.append((action, payload))

    monkeypatch.setattr(pay_service.repo, "get_latest_payos_attempt", _latest)
    monkeypatch.setattr(pay_service.payos, "get_payment_link_info", _gateway)
    monkeypatch.setattr(pay_service.repo, "lock_order", _lock_order)
    monkeypatch.setattr(pay_service.repo, "get_attempt_by_code", _by_code)
    monkeypatch.setattr(pay_service.repo, "insert_ledger", _insert_ledger)
    monkeypatch.setattr(pay_service.repo, "mark_attempt_succeeded", _mark_succ)
    monkeypatch.setattr(pay_service.repo, "reservation_coverage", _coverage)
    monkeypatch.setattr(pay_service.repo, "commit_reservations", _commit)
    monkeypatch.setattr(pay_service.repo, "mark_order_paid", _mark_paid)
    monkeypatch.setattr(pay_service.orders_service, "sign_receipt", _sign)
    monkeypatch.setattr(pay_service, "_audit", _audit)

    pool = cast(asyncpg.Pool, _FakePool())
    res1 = asyncio.run(pay_service.reconcile_pending_payment(pool, order_id))
    # Second call immediately after should be throttled.
    res2 = asyncio.run(pay_service.reconcile_pending_payment(pool, order_id))

    assert res1 == "PAID"
    assert res2 is None
    assert calls["gateway"] == 1
    assert calls["committed"] == 1
    assert calls["marked_paid"] == 1
    assert calls["signed"] == 1
    assert any(a == "PAYOS_PENDING_RECONCILED" for a, _ in audits)


def test_late_payment_race_flags_paid_needs_refund(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    order_id = uuid4()
    attempt_id = uuid4()
    res_id = uuid4()
    released: list[tuple[Any, str]] = []
    cancelled_reason: list[str] = []
    payment_statuses: list[str] = []
    audits: list[tuple[str, dict[str, Any]]] = []

    order = {
        "id": order_id,
        "order_code": "KM-LATE-001",
        "status": "PENDING_PAYMENT",
        "payment_status": "UNPAID",
        "total_vnd": 320000,
        "email": "late@koma.studio",
    }
    attempt = {
        "id": attempt_id,
        "order_id": order_id,
        "payos_order_code": 1112223334445,
        "amount_vnd": 320000,
        "status": "PENDING",
    }

    async def _noop(*_a: object, **_kw: object) -> None:
        return None

    async def _coverage(_c: object, _oid: object) -> tuple[int, int, int]:
        return (1, 0, 1)  # Reservation expired!

    async def _list_res(_c: object, _oid: object) -> list[Any]:
        return [res_id]

    async def _release(_c: object, rid: Any, reason: str) -> None:
        released.append((rid, reason))

    async def _mark_cancelled(_c: object, _oid: object, *, status: str, reason: str) -> None:
        cancelled_reason.append(f"{status}:{reason}")

    async def _set_ps(_c: object, _oid: object, ps: str) -> None:
        payment_statuses.append(ps)

    async def _audit(_c: object, action: str, _oid: object, payload: dict[str, Any]) -> None:
        audits.append((action, payload))

    monkeypatch.setattr(pay_service.repo, "insert_ledger", _noop)
    monkeypatch.setattr(pay_service.repo, "mark_attempt_succeeded", _noop)
    monkeypatch.setattr(pay_service.repo, "reservation_coverage", _coverage)
    monkeypatch.setattr(pay_service.orders_repo, "list_active_reservation_ids", _list_res)
    monkeypatch.setattr(pay_service.orders_repo, "release_reservation", _release)
    monkeypatch.setattr(pay_service.orders_repo, "mark_cancelled", _mark_cancelled)
    monkeypatch.setattr(pay_service.repo, "set_payment_status", _set_ps)
    monkeypatch.setattr(pay_service, "_audit", _audit)

    result, job = asyncio.run(
        pay_service._settle(
            cast(asyncpg.Connection, _FakeConn()),
            cast(asyncpg.Record, order),
            cast(asyncpg.Record, attempt),
        )
    )
    assert result == "PAID_NEEDS_REFUND"
    assert job is None
    assert released == [(res_id, "PAID_AFTER_EXPIRY")]
    assert cancelled_reason and "PAID_NEEDS_REFUND" in cancelled_reason[0]
    assert payment_statuses == ["PAID"]
    assert audits[0][0] == "PAYMENT_NEEDS_REFUND"
    assert audits[0][1]["flag"] == "PAID_NEEDS_REFUND"
