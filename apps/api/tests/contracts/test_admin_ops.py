"""Contract tests for admin_ops: M4/M5 alerts, audit chain, vouchers, affiliates."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from app.core.config import get_settings
from app.core.deps import get_db_pool
from app.core.security import hash_password
from app.main import app
from app.modules.payments import service as payments_service
from fastapi.testclient import TestClient

from tests.contracts.fakes import FakePool

ADMIN_ID = uuid4()
ALERT_ID = uuid4()
PRODUCT_ID = uuid4()
VOUCHER_ID = uuid4()
PARTNER_ID = uuid4()
PREV_HASH = "a" * 64


@pytest.fixture(autouse=True)
def _isolate_secrets(monkeypatch: pytest.MonkeyPatch) -> Any:
    monkeypatch.delenv("KOMA_OPENAPI_EXPORT", raising=False)
    monkeypatch.setenv("JWT_SECRET", "test-only-koma-studio-jwt-secret-key-32-bytes-min")
    monkeypatch.setenv("IP_HMAC_KEY", "b" * 64)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


_ip_seq = 0


@pytest.fixture
def client() -> Any:
    global _ip_seq
    _ip_seq += 1
    c = TestClient(app)
    c.headers["X-Forwarded-For"] = f"10.60.{_ip_seq}.1"
    yield c
    c.close()


def _login(client: TestClient, pool: FakePool, role: str = "SUPER_ADMIN") -> str:
    pool.user_row = {
        "id": ADMIN_ID,
        "email": "admin@koma.studio",
        "password_hash": hash_password("Str0ngPassword!"),
        "role": role,
        "branch_id": None,
        "token_version": 1,
        "is_anonymized": False,
        "warehouse_code": None,
    }
    app.dependency_overrides[get_db_pool] = lambda: pool
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@koma.studio", "password": "Str0ngPassword!"},
    )
    assert res.status_code == 200
    return res.json()["access_token"]


def test_admin_endpoints_deny_non_admin(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool, "CUSTOMER")
    try:
        for path in (
            "/api/v1/admin/anomaly-alerts",
            "/api/v1/admin/qc-alerts",
            "/api/v1/admin/audit-events",
        ):
            res = client.get(path, headers={"Authorization": f"Bearer {token}"})
            assert res.status_code == 403, path
    finally:
        app.dependency_overrides.clear()


def test_anomaly_alerts_list_filters(client: TestClient) -> None:
    scored_at = datetime(2026, 2, 1, 8, 0, tzinfo=UTC)
    alert = {
        "id": ALERT_ID,
        "entity_type": "order",
        "entity_id": uuid4(),
        "warehouse_id": None,
        "anomaly_type": "COD_ABUSE",
        "severity": "HIGH",
        "score": 0.93,
        "status": "OPEN",
        "model_version": "m4-v1",
        "scored_at": scored_at,
        "explanation_json": {"top_feature": "orders__item_count"},
    }

    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "count(*) FROM public.anomaly_alerts" in query:
            return 1
        if "FROM public.anomaly_alerts" in query:
            return [alert]
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.get(
            "/api/v1/admin/anomaly-alerts",
            params={"status": "OPEN", "severity": "HIGH"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["total"] == 1
        assert body["items"][0]["score"] == 0.93
        list_args = [a for q, a in pool.conn.queries if "FROM public.anomaly_alerts" in q]
        assert list_args[0][0] == "OPEN"
        assert list_args[0][1] == "HIGH"
    finally:
        app.dependency_overrides.clear()


def test_anomaly_alerts_rejects_invalid_severity(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool)
    try:
        res = client.get(
            "/api/v1/admin/anomaly-alerts",
            params={"severity": "EXTREME"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_triage_appends_hash_chained_audit_event(client: TestClient) -> None:
    reviewed_at = datetime(2026, 2, 2, 9, 30, tzinfo=UTC)

    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FOR UPDATE" in query:
            return {"warehouse_id": None, "status": "OPEN"}
        if "UPDATE public.anomaly_alerts" in query:
            return {
                "id": ALERT_ID,
                "status": "CONFIRMED",
                "reviewed_by": ADMIN_ID,
                "reviewed_at": reviewed_at,
                "anomaly_type": "COD_ABUSE",
            }
        if "SELECT event_hash FROM public.audit_events" in query:
            return {"event_hash": PREV_HASH}
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/anomaly-alerts/{ALERT_ID}/triage",
            headers={"Authorization": f"Bearer {token}"},
            json={"status": "CONFIRMED", "note": "Đã xác minh với khách"},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["status"] == "CONFIRMED"
        assert len(body["audit_event_hash"]) == 64
        assert body["audit_event_hash"] != PREV_HASH
        # Chain link: the new event must reference the previous head hash.
        insert_args = [a for q, a in pool.conn.queries if "INSERT INTO public.audit_events" in q]
        assert insert_args[0][5] == PREV_HASH
        assert insert_args[0][6] == body["audit_event_hash"]
    finally:
        app.dependency_overrides.clear()


def test_admin_mark_paid_cod_commits_offline_settlement(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    order_id = uuid4()
    settlement_calls: list[tuple[Any, str]] = []

    async def fake_record_offline_payment(conn: Any, target_order_id: Any, provider: str) -> None:
        settlement_calls.append((target_order_id, provider))

    monkeypatch.setattr(
        payments_service,
        "record_offline_payment",
        fake_record_offline_payment,
    )

    def handler(query: str, args: tuple[Any, ...]) -> Any:
        if "FROM public.orders" in query and "FOR UPDATE" in query:
            return {
                "id": order_id,
                "order_code": "KOMA-COD-001",
                "warehouse_id": None,
                "status": "PENDING_PAYMENT",
                "payment_status": "UNPAID_COD",
                "total_vnd": 15000,
                "paid_at": None,
            }
        if "UPDATE public.orders" in query:
            return {
                "id": order_id,
                "order_code": "KOMA-COD-001",
                "status": "PENDING_PAYMENT",
                "payment_status": "PAID",
            }
        if "SELECT event_hash FROM public.audit_events" in query:
            return {"event_hash": PREV_HASH}
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/orders/{order_id}/status",
            headers={"Authorization": f"Bearer {token}"},
            json={"status": "PENDING_PAYMENT", "mark_paid": True},
        )
        assert res.status_code == 200, res.text
        assert settlement_calls == [(order_id, "COD")]
        assert res.json()["payment_status"] == "PAID"
    finally:
        app.dependency_overrides.clear()


def test_triage_missing_alert_returns_404(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/anomaly-alerts/{ALERT_ID}/triage",
            headers={"Authorization": f"Bearer {token}"},
            json={"status": "FALSE_POSITIVE"},
        )
        assert res.status_code == 404
        assert res.json()["code"] == "NOT_FOUND"
    finally:
        app.dependency_overrides.clear()


def test_triage_rejects_unknown_status(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/anomaly-alerts/{ALERT_ID}/triage",
            headers={"Authorization": f"Bearer {token}"},
            json={"status": "OPEN"},
        )
        assert res.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_qc_alerts_only_returns_non_ok_levels(client: TestClient) -> None:
    updated = datetime(2026, 2, 3, 7, 0, tzinfo=UTC)

    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.product_aspect_qc_summary q" in query:
            return [
                {
                    "product_id": PRODUCT_ID,
                    "product_name": "Áo thun",
                    "aspect_key": "kich_co",
                    "n_active": 6,
                    "n_neg": 3,
                    "n_neu": 1,
                    "n_pos": 2,
                    "eb_neg_rate": 0.61,
                    "qc_alert_level": "HIGH",
                    "updated_at": updated,
                }
            ]
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.get("/api/v1/admin/qc-alerts", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["total"] == 1
        assert body["items"][0]["qc_alert_level"] == "HIGH"
    finally:
        app.dependency_overrides.clear()


def test_audit_events_list_paginates(client: TestClient) -> None:
    created = datetime(2026, 2, 4, 6, 0, tzinfo=UTC)
    event = {
        "id": uuid4(),
        "actor_id": ADMIN_ID,
        "action": "VOUCHER_CREATED",
        "entity_type": "voucher",
        "entity_id": VOUCHER_ID,
        "payload": {"code": "TET2026"},
        "prev_hash": PREV_HASH,
        "event_hash": "b" * 64,
        "created_at": created,
    }

    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "count(*) FROM public.audit_events" in query:
            return 21
        if "FROM public.audit_events" in query:
            return [event]
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.get(
            "/api/v1/admin/audit-events",
            params={"page": 2, "page_size": 10},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["page"] == 2
        assert body["total_pages"] == 3
        assert body["items"][0]["event_hash"] == "b" * 64
    finally:
        app.dependency_overrides.clear()


def test_create_voucher_writes_audit_event(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "SELECT 1 FROM public.vouchers" in query:
            return None
        if "INSERT INTO public.vouchers" in query:
            return {
                "id": VOUCHER_ID,
                "code": "TET2026",
                "discount_type": "PERCENT",
                "discount_value": 10,
            }
        if "SELECT event_hash FROM public.audit_events" in query:
            return None
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.post(
            "/api/v1/admin/vouchers",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "code": "TET2026",
                "discount_type": "PERCENT",
                "discount_value": 10,
                "min_order_vnd": 200000,
                "start_at": "2026-01-01T00:00:00Z",
                "end_at": "2026-02-01T00:00:00Z",
            },
        )
        assert res.status_code == 201, res.text
        body = res.json()
        assert body["code"] == "TET2026"
        assert isinstance(body["discount_value"], int)
        assert len(body["audit_event_hash"]) == 64
        insert_args = [a for q, a in pool.conn.queries if "INSERT INTO public.audit_events" in q]
        # Genesis link when the chain is empty.
        assert insert_args[0][5] == "0" * 64
    finally:
        app.dependency_overrides.clear()


def test_create_voucher_rejects_duplicate_code(client: TestClient) -> None:
    pool = FakePool(lambda q, _a: 1 if "SELECT 1 FROM public.vouchers" in q else None)
    token = _login(client, pool)
    try:
        res = client.post(
            "/api/v1/admin/vouchers",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "code": "TET2026",
                "discount_type": "FIXED",
                "discount_value": 15000,
                "start_at": "2026-01-01T00:00:00Z",
                "end_at": "2026-02-01T00:00:00Z",
            },
        )
        assert res.status_code == 409
        assert res.json()["code"] == "CONFLICT"
    finally:
        app.dependency_overrides.clear()


def test_create_voucher_rejects_percent_out_of_range(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool)
    try:
        res = client.post(
            "/api/v1/admin/vouchers",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "code": "BAD",
                "discount_type": "PERCENT",
                "discount_value": 150,
                "start_at": "2026-01-01T00:00:00Z",
                "end_at": "2026-02-01T00:00:00Z",
            },
        )
        assert res.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_create_voucher_enforces_50_percent_cap_unless_concentrated(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "SELECT 1 FROM public.vouchers" in query:
            return None
        if "INSERT INTO public.vouchers" in query:
            return {
                "id": VOUCHER_ID,
                "code": "MEGA60",
                "discount_type": "PERCENT",
                "discount_value": 60,
            }
        if "SELECT event_hash FROM public.audit_events" in query:
            return None
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        blocked = client.post(
            "/api/v1/admin/vouchers",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "code": "MEGA60",
                "discount_type": "PERCENT",
                "discount_value": 60,
                "start_at": "2026-01-01T00:00:00Z",
                "end_at": "2026-02-01T00:00:00Z",
            },
        )
        assert blocked.status_code == 422

        allowed = client.post(
            "/api/v1/admin/vouchers",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "code": "MEGA60",
                "discount_type": "PERCENT",
                "discount_value": 60,
                "is_concentrated_promo": True,
                "start_at": "2026-01-01T00:00:00Z",
                "end_at": "2026-02-01T00:00:00Z",
            },
        )
        assert allowed.status_code == 201, allowed.text
        assert allowed.json()["discount_value"] == 60
    finally:
        app.dependency_overrides.clear()


def test_create_affiliate_partner(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "SELECT 1 FROM public.affiliate_partners" in query:
            return None
        if "INSERT INTO public.affiliate_partners" in query:
            return {
                "id": PARTNER_ID,
                "code": "KOMA-AFF-02",
                "display_name": "Tran Thi B",
                "commission_rate_bps": 700,
                "status": "ACTIVE",
            }
        if "SELECT event_hash FROM public.audit_events" in query:
            return {"event_hash": PREV_HASH}
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.post(
            "/api/v1/admin/affiliates",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "code": "KOMA-AFF-02",
                "display_name": "Tran Thi B",
                "commission_rate_bps": 700,
            },
        )
        assert res.status_code == 201, res.text
        body = res.json()
        assert body["commission_rate_bps"] == 700
        assert body["status"] == "ACTIVE"
        assert len(body["audit_event_hash"]) == 64
    finally:
        app.dependency_overrides.clear()
