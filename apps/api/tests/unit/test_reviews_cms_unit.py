from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import asyncpg
import pytest
from app.core.config import get_settings
from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.main import app
from app.modules.reviews_cms import router as reviews_router
from app.modules.reviews_cms import service
from fastapi.testclient import TestClient
from koma_contracts import UserRole
from tests.contracts.fakes import FakePool

BASE = "/api/v1/reviews-cms"
PRODUCT, ORDER, REVIEW = uuid4(), uuid4(), uuid4()
USER = CurrentUser(user_id=uuid4(), email="a@example.com", role=UserRole.CUSTOMER)
XSS = "<script>alert(1)</script>"


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.delenv("KOMA_OPENAPI_EXPORT", raising=False)
    monkeypatch.setenv("JWT_SECRET", "test-only-koma-studio-jwt-secret-key-32-bytes-min")
    monkeypatch.setenv("IP_HMAC_KEY", "b" * 64)
    get_settings.cache_clear()
    reviews_router._events_global.reset()
    yield
    app.dependency_overrides.clear()
    get_settings.cache_clear()


def _client(pool: FakePool, *, ip: str, logged_in: bool = False) -> TestClient:
    app.dependency_overrides[get_db_pool] = lambda: pool
    if logged_in:
        app.dependency_overrides[get_current_user] = lambda: USER
    return TestClient(app, headers={"X-Forwarded-For": ip})


def _shop(*, bought: bool = True, reviewed: bool = False) -> FakePool:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.products" in query:
            return 1
        if "JOIN public.order_items" in query:
            return ORDER if bought else None
        if "SELECT EXISTS" in query:
            return reviewed
        if "INSERT INTO public.product_reviews" in query:
            return {"id": REVIEW}
        return None

    return FakePool(handler)


def _inserts(pool: FakePool, table: str) -> list[tuple[Any, ...]]:
    return [a for q, a in pool.conn.queries if f"INSERT INTO public.{table}" in q]


def _post_review(pool: FakePool, ip: str, comment: str = "ok") -> Any:
    client = _client(pool, ip=ip, logged_in=True)
    return client.post(f"{BASE}/products/{PRODUCT}/reviews", json={"rating": 5, "comment": comment})


@pytest.mark.parametrize(("bought", "reviewed", "status"), [(False, False, 403), (True, True, 409)])
def test_review_blocked(bought: bool, reviewed: bool, status: int) -> None:
    pool = _shop(bought=bought, reviewed=reviewed)
    assert _post_review(pool, f"10.1.{status % 250}.1").status_code == status
    assert not _inserts(pool, "product_reviews")


def test_script_is_stored_verbatim_and_m5_failure_is_ignored(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def boom(*_args: Any, **_kwargs: Any) -> None:
        raise RuntimeError("M5 down")

    monkeypatch.setattr(service, "predict_review_absa", boom)
    pool = _shop()
    res = _post_review(pool, "10.2.0.1", XSS)
    assert res.status_code == 201, res.text
    assert _inserts(pool, "product_reviews")[0][4] == XSS


@pytest.mark.parametrize(
    "body",
    [
        {"session_id": "s", "event_type": "view"},
        {"session_id": "s", "event_type": "page_view", "extra": "x"},
        {"session_id": "s", "event_type": "page_view", "utm_source": "x" * 121},
        {"session_id": "s\x00", "event_type": "page_view"},
    ],
)
def test_bad_event_is_422(body: dict[str, str]) -> None:
    res = _client(FakePool(lambda _q, _a: None), ip="10.3.0.1").post(f"{BASE}/events", json=body)
    assert res.status_code == 422


def test_event_attributes_user_and_hides_ip() -> None:
    pool = FakePool(lambda _q, _a: {"id": uuid4()})
    user_row = {
        "id": USER.user_id,
        "email": USER.email,
        "role": "CUSTOMER",
        "branch_id": None,
        "token_version": 1,
        "is_anonymized": False,
    }
    client = _client(pool, ip="203.0.113.77")
    body = {"session_id": "s", "event_type": "purchase"}
    assert client.post(f"{BASE}/events", json=body).status_code == 201
    token = "not-a-jwt"
    res = client.post(f"{BASE}/events", json=body, headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 201
    app.dependency_overrides[reviews_router._optional_user] = lambda: USER
    pool.user_row = user_row
    assert client.post(f"{BASE}/events", json=body).status_code == 201
    rows = _inserts(pool, "user_events")
    assert [r[0] for r in rows] == [None, None, USER.user_id]
    assert all("203.0.113" not in str(r) for r in rows)


def test_unknown_variant_is_422() -> None:
    def handler(_q: str, _a: tuple[Any, ...]) -> Any:
        raise asyncpg.ForeignKeyViolationError("fk")

    body = {"session_id": "s", "event_type": "add_to_cart", "variant_id": str(uuid4())}
    res = _client(FakePool(handler), ip="10.4.0.1").post(f"{BASE}/events", json=body)
    assert res.status_code == 422


def test_event_spam_is_429() -> None:
    client = _client(FakePool(lambda _q, _a: {"id": uuid4()}), ip="10.5.0.1")
    body = {"session_id": "s", "event_type": "click"}
    codes = [client.post(f"{BASE}/events", json=body).status_code for _ in range(121)]
    assert codes[:120] == [201] * 120
    assert codes[120] == 429


def test_commission_query_is_scoped_to_callers_partner() -> None:
    partner = uuid4()
    row = {
        "id": partner,
        "code": "A B",
        "display_name": "A",
        "commission_rate_bps": 500,
        "status": "ACTIVE",
    }
    pool = FakePool(lambda q, _a: row if "affiliate_partners" in q else None)
    res = _client(pool, ip="10.6.0.1", logged_in=True).get(f"{BASE}/affiliates/me")
    assert res.json()["referral_link"] == "/?ref=A%20B&utm_source=affiliate"
    assert [a for _q, a in pool.conn.queries] == [(USER.user_id,), (partner,)]


def test_event_persists_device_type() -> None:
    pool = FakePool(lambda _q, _a: {"id": uuid4()})
    client = _client(pool, ip="10.7.0.1")
    res_default = client.post(
        f"{BASE}/events", json={"session_id": "s1", "event_type": "page_view"}
    )
    res_mobile = client.post(
        f"{BASE}/events",
        json={"session_id": "s2", "event_type": "product_view", "device_type": "mobile"},
    )
    res_bad = client.post(
        f"{BASE}/events",
        json={"session_id": "s3", "event_type": "click", "device_type": "smartwatch"},
    )
    assert res_default.status_code == 201
    assert res_mobile.status_code == 201
    assert res_bad.status_code == 422
    rows = _inserts(pool, "user_events")
    assert [r[12] for r in rows] == ["desktop", "mobile"]
