"""PR #76 production hardening tests: reset password, OpenAPI gating, CSRF, headers."""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from app.core.config import get_settings
from app.core.deps import get_db_pool
from app.core.security import create_password_reset_token, hash_password
from app.main import create_app
from fastapi.testclient import TestClient


class _FakeTx:
    async def __aenter__(self) -> "_FakeTx":
        return self

    async def __aexit__(self, *_args: object) -> bool:
        return False


class _FakeConn:
    def __init__(self, user_row: dict[str, Any] | None) -> None:
        self.user_row = user_row
        self.revoked = False

    def transaction(self) -> _FakeTx:
        return _FakeTx()

    async def fetchrow(self, sql: str, *args: Any) -> dict[str, Any] | None:
        if "FROM public.users" in sql:
            if self.user_row is None:
                return None
            if "WHERE lower(u.email) = $1" in sql:
                return self.user_row if self.user_row["email"] == args[0] else None
            if "WHERE u.id = $1" in sql:
                return self.user_row if self.user_row["id"] == args[0] else None
        return None

    async def execute(self, sql: str, *args: Any) -> str:
        if self.user_row is None:
            return "UPDATE 0"
        if "SET password_hash = $2" in sql:
            self.user_row["password_hash"] = args[1]
        elif "SET token_version = token_version + 1" in sql:
            self.user_row["token_version"] = int(self.user_row["token_version"]) + 1
        elif "UPDATE public.refresh_tokens SET revoked_at" in sql:
            self.revoked = True
        return "UPDATE 1"


class _FakeAcquire:
    def __init__(self, conn: _FakeConn) -> None:
        self._conn = conn

    async def __aenter__(self) -> _FakeConn:
        return self._conn

    async def __aexit__(self, *_args: object) -> bool:
        return False


class _FakePool:
    def __init__(self, conn: _FakeConn) -> None:
        self._conn = conn

    def acquire(self) -> _FakeAcquire:
        return _FakeAcquire(self._conn)


@pytest.fixture()
def prod_client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("PII_HMAC_KEY", "a" * 40)
    monkeypatch.setenv("IP_HMAC_KEY", "b" * 40)
    monkeypatch.setenv("ADMIN_SECRET", "c" * 40)
    monkeypatch.setenv("JWT_SECRET", "d" * 40)
    monkeypatch.setenv("CORS_ORIGINS", "https://koma-studio-gold.vercel.app")
    get_settings.cache_clear()
    app = create_app(enable_lifespan=False)
    app.dependency_overrides[get_db_pool] = lambda: _FakePool(_FakeConn(None))
    try:
        with TestClient(app) as client:
            yield client
    finally:
        get_settings.cache_clear()


def test_prod_disables_docs_redoc_and_openapi(prod_client: TestClient) -> None:
    assert prod_client.get("/docs").status_code == 404
    assert prod_client.get("/redoc").status_code == 404
    assert prod_client.get("/openapi.json").status_code == 404


def test_prod_csrf_fail_closed_and_fetch_metadata(prod_client: TestClient) -> None:
    # Missing both Origin and Referer on cookie-authenticated mutation -> 403 in prod.
    r1 = prod_client.patch(
        "/api/v1/auth/me",
        json={"full_name": "Attacker"},
        cookies={"koma_access_token": "dummy"},
    )
    assert r1.status_code == 403

    # Origin: null (sandboxed iframe) -> 403.
    r2 = prod_client.patch(
        "/api/v1/auth/me",
        json={"full_name": "Attacker"},
        cookies={"koma_access_token": "dummy"},
        headers={"Origin": "null"},
    )
    assert r2.status_code == 403

    # Sec-Fetch-Site: cross-site -> 403 even with matching Origin header.
    r3 = prod_client.patch(
        "/api/v1/auth/me",
        json={"full_name": "Attacker"},
        cookies={"koma_access_token": "dummy"},
        headers={
            "Origin": "https://koma-studio-gold.vercel.app",
            "Sec-Fetch-Site": "cross-site",
        },
    )
    assert r3.status_code == 403


def test_backend_security_headers_and_no_store(prod_client: TestClient) -> None:
    res = prod_client.get("/api/v1/auth/me")
    assert res.status_code == 401
    expected_csp = "default-src 'none'; frame-ancestors 'none'"
    assert res.headers.get("content-security-policy") == expected_csp
    assert res.headers.get("cross-origin-resource-policy") == "same-site"
    assert res.headers.get("permissions-policy") == "()"
    assert res.headers.get("cache-control") == "no-store"
    assert "max-age=63072000" in (res.headers.get("strict-transport-security") or "")
    vary = (res.headers.get("vary") or "").lower()
    assert "sec-fetch-site" in vary
    assert "origin" in vary


def test_forgot_and_reset_password_single_use() -> None:
    user_id = uuid4()
    old_hash = hash_password("OldPass@2026")
    user_row: dict[str, Any] = {
        "id": user_id,
        "email": "customer@komastudio.vn",
        "full_name": "Khách Hàng",
        "password_hash": old_hash,
        "role": "CUSTOMER",
        "branch_id": None,
        "warehouse_code": None,
        "token_version": 3,
        "is_anonymized": False,
        "created_at": datetime.now(UTC),
    }
    conn = _FakeConn(user_row)
    pool = _FakePool(conn)
    app = create_app(enable_lifespan=False)
    app.dependency_overrides[get_db_pool] = lambda: pool

    with TestClient(app) as client:
        # Anti-enumeration: unknown & existing email both return 200 with identical message.
        r_unknown = client.post(
            "/api/v1/auth/forgot-password", json={"email": "nobody@komastudio.vn"}
        )
        r_known = client.post(
            "/api/v1/auth/forgot-password", json={"email": "customer@komastudio.vn"}
        )
        assert r_unknown.status_code == 200
        assert r_known.status_code == 200
        assert r_unknown.json()["message"] == r_known.json()["message"]

        # Valid single-use reset token succeeds once, bumps token_version & revokes refresh tokens.
        token = create_password_reset_token(
            user_id=UUID(str(user_id)),
            token_version=3,
            password_hash=old_hash,
            secret=get_settings().effective_jwt_secret,
            ttl_minutes=15,
        )
        r_reset = client.post(
            "/api/v1/auth/reset-password",
            json={"token": token, "new_password": "NewPass@2026"},
        )
        assert r_reset.status_code == 200
        assert user_row["token_version"] == 4
        assert conn.revoked is True

        # Replaying the exact same token fails immediately (single-use guaranteed).
        r_replay = client.post(
            "/api/v1/auth/reset-password",
            json={"token": token, "new_password": "Another@2026"},
        )
        assert r_replay.status_code == 400


def test_payos_code_endpoints_require_auth() -> None:
    app = create_app(enable_lifespan=False)
    app.dependency_overrides[get_db_pool] = lambda: _FakePool(_FakeConn(None))
    with TestClient(app) as client:
        assert client.get("/api/v1/payments/by-payos-code/123456/status").status_code == 401
        assert client.post("/api/v1/payments/by-payos-code/123456/cancel").status_code == 401
