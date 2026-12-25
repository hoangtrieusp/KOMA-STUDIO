"""Contract tests for reviews_cms: review CRUD, aspect summary, tracking, affiliate."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from app.core.config import get_settings
from app.core.deps import get_db_pool
from app.core.security import hash_password
from app.main import app
from fastapi.testclient import TestClient

from tests.contracts.fakes import FakePool

USER_ID = uuid4()
PRODUCT_ID = uuid4()
REVIEW_ID = uuid4()
PARTNER_ID = uuid4()
ORDER_ID = uuid4()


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
    c.headers["X-Forwarded-For"] = f"10.50.{_ip_seq}.1"
    yield c
    c.close()


def _login(client: TestClient, pool: FakePool, role: str = "CUSTOMER") -> str:
    pool.user_row = {
        "id": USER_ID,
        "email": "buyer@example.com",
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
        json={"email": "buyer@example.com", "password": "Str0ngPassword!"},
    )
    assert res.status_code == 200
    return res.json()["access_token"]


def test_list_reviews_masks_author_email(client: TestClient) -> None:
    review_row = {
        "id": REVIEW_ID,
        "product_id": PRODUCT_ID,
        "rating": 5,
        "comment": "Chất liệu tốt",
        "verified_purchase": True,
        "created_at": datetime(2026, 1, 5, 10, 0, tzinfo=UTC),
        "email": "nguyenvana@example.com",
    }

    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "count(*) FROM public.product_reviews" in query:
            return 1
        if "FROM public.product_reviews r" in query:
            return [review_row]
        return None

    pool = FakePool(handler)
    app.dependency_overrides[get_db_pool] = lambda: pool
    try:
        res = client.get(f"/api/v1/reviews-cms/products/{PRODUCT_ID}/reviews")
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["total"] == 1
        assert body["items"][0]["author_masked"] == "ng***"
        assert "example.com" not in res.text
    finally:
        app.dependency_overrides.clear()


def test_create_review_requires_auth(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    app.dependency_overrides[get_db_pool] = lambda: pool
    try:
        res = client.post(
            f"/api/v1/reviews-cms/products/{PRODUCT_ID}/reviews",
            json={"rating": 4, "comment": "ok"},
        )
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_create_review_marks_verified_purchase(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.products WHERE id = $1" in query:
            return 1
        if "JOIN public.order_items oi" in query:
            return ORDER_ID
        if "SELECT EXISTS" in query:
            return False
        if "INSERT INTO public.product_reviews" in query:
            return {"id": REVIEW_ID}
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.post(
            f"/api/v1/reviews-cms/products/{PRODUCT_ID}/reviews",
            headers={"Authorization": f"Bearer {token}"},
            json={"rating": 5, "comment": "  Tuyệt vời  ", "order_id": str(ORDER_ID)},
        )
        assert res.status_code == 201, res.text
        assert res.json()["verified_purchase"] is True
        insert_args = [a for q, a in pool.conn.queries if "INSERT INTO public.product_reviews" in q]
        assert insert_args[0][4] == "Tuyệt vời"
        assert insert_args[0][2] == ORDER_ID
    finally:
        app.dependency_overrides.clear()


def test_create_review_rejects_unknown_product(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool)
    try:
        res = client.post(
            f"/api/v1/reviews-cms/products/{PRODUCT_ID}/reviews",
            headers={"Authorization": f"Bearer {token}"},
            json={"rating": 3, "comment": "?"},
        )
        assert res.status_code == 404
        assert res.json()["code"] == "NOT_FOUND"
    finally:
        app.dependency_overrides.clear()


def test_create_review_rejects_rating_out_of_range(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool)
    try:
        res = client.post(
            f"/api/v1/reviews-cms/products/{PRODUCT_ID}/reviews",
            headers={"Authorization": f"Bearer {token}"},
            json={"rating": 6},
        )
        assert res.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_aspect_summary_reads_m5_qc_table(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "avg(rating)::float" in query:
            return {"avg_rating": 4.25, "n": 8}
        if "FROM public.product_aspect_qc_summary" in query:
            return [
                {
                    "aspect_key": "chat_lieu",
                    "n_active": 10,
                    "n_neg": 4,
                    "n_neu": 2,
                    "n_pos": 4,
                    "eb_neg_rate": 0.42,
                    "qc_alert_level": "HIGH",
                }
            ]
        return None

    pool = FakePool(handler)
    app.dependency_overrides[get_db_pool] = lambda: pool
    try:
        res = client.get(f"/api/v1/reviews-cms/products/{PRODUCT_ID}/aspect-summary")
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["average_rating"] == 4.25
        assert body["review_count"] == 8
        assert body["aspects"][0]["qc_alert_level"] == "HIGH"
    finally:
        app.dependency_overrides.clear()


def test_tracking_event_persists_utm_attribution_without_jwt(client: TestClient) -> None:
    event_id = uuid4()
    pool = FakePool(lambda _q, _a: {"id": event_id})
    app.dependency_overrides[get_db_pool] = lambda: pool
    try:
        res = client.post(
            "/api/v1/reviews-cms/events",
            json={
                "session_id": "sess-123",
                "event_type": "product_view",
                "utm_source": "facebook",
                "utm_campaign": "tet2026",
                "ref_code": "KOMA-AFF-01",
            },
        )
        assert res.status_code == 201, res.text
        assert res.json()["event_id"] == str(event_id)
        insert_args = [a for q, a in pool.conn.queries if "INSERT INTO public.user_events" in q]
        # Param order: user_id, session_id, event_type, surface, rec_request_id,
        # variant_id, ip_hmac, utm_source, utm_medium, utm_campaign, utm_content, ref_code.
        assert insert_args[0][2] == "VIEW_PRODUCT"
        assert insert_args[0][7] == "facebook"
        assert insert_args[0][11] == "KOMA-AFF-01"
        # Raw IP is never persisted: only an opaque HMAC is stored.
        assert insert_args[0][6] and "10.50." not in str(insert_args[0][6])
    finally:
        app.dependency_overrides.clear()


def test_affiliate_me_aggregates_commission_by_status(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.affiliate_partners" in query:
            return {
                "id": PARTNER_ID,
                "code": "KOMA-AFF-01",
                "display_name": "Nguyen Van A",
                "commission_rate_bps": 500,
                "status": "ACTIVE",
            }
        if "FROM public.affiliate_attributions" in query:
            return [
                {"status": "PENDING", "total": 15000, "orders": 1},
                {"status": "PAID", "total": 30000, "orders": 2},
            ]
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.get(
            "/api/v1/reviews-cms/affiliates/me", headers={"Authorization": f"Bearer {token}"}
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["pending_commission_vnd"] == 15000
        assert body["paid_commission_vnd"] == 30000
        assert body["order_count"] == 3
        assert body["referral_link"] == "/?ref=KOMA-AFF-01&utm_source=affiliate"
        assert body["approved_commission_vnd"] == 0
        assert isinstance(body["pending_commission_vnd"], int)
    finally:
        app.dependency_overrides.clear()


def test_affiliate_me_without_partner_returns_empty(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    token = _login(client, pool)
    try:
        res = client.get(
            "/api/v1/reviews-cms/affiliates/me", headers={"Authorization": f"Bearer {token}"}
        )
        assert res.status_code == 200
        assert res.json()["partner_id"] is None
        assert res.json()["status"] == "NONE"
    finally:
        app.dependency_overrides.clear()
