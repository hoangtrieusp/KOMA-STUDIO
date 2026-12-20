from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any
from uuid import uuid4

from app.core.config import get_settings
from app.core.deps import get_db_pool
from app.core.security import decode_access_token, hash_password
from app.main import app
from fastapi.testclient import TestClient


class _FakeConn:
    def __init__(self, row: dict[str, Any] | None) -> None:
        self._row = row

    async def fetchrow(self, _query: str, *_args: Any) -> dict[str, Any] | None:
        return self._row


class _FakePool:
    def __init__(self, row: dict[str, Any] | None) -> None:
        self._row = row

    @asynccontextmanager
    async def acquire(self) -> AsyncGenerator[_FakeConn]:
        yield _FakeConn(self._row)


def _make_user_row(
    *,
    email: str = "admin@koma.studio",
    password: str = "KomaAdmin!2026",
    role: str = "SUPER_ADMIN",
    is_anonymized: bool = False,
    token_version: int = 1,
) -> dict[str, Any]:
    return {
        "id": uuid4(),
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "branch_id": None,
        "token_version": token_version,
        "is_anonymized": is_anonymized,
    }


def _client_with_row(row: dict[str, Any] | None) -> TestClient:
    app.dependency_overrides[get_db_pool] = lambda: _FakePool(row)
    return TestClient(app)


def test_login_success_sets_cookie_and_valid_hs256_jwt() -> None:
    row = _make_user_row()
    client = _client_with_row(row)
    try:
        res = client.post(
            "/api/v1/auth/login",
            json={"email": "  ADMIN@koma.studio ", "password": "KomaAdmin!2026"},
        )
        assert res.status_code == 200
        assert res.headers.get("cache-control") == "no-store"
        body = res.json()
        assert body["token_type"] == "bearer"
        assert body["expires_in"] > 0
        assert body["user"]["email"] == "admin@koma.studio"
        assert body["user"]["role"] == "SUPER_ADMIN"
        assert res.cookies.get("koma_access_token") == body["access_token"]

        settings = get_settings()
        decoded = decode_access_token(body["access_token"], settings.effective_jwt_secret)
        assert decoded is not None
        assert decoded["sub"] == str(row["id"])
        assert decoded["role"] == "SUPER_ADMIN"
        assert decoded["type"] == "access"
        assert decoded["tv"] == 1

        set_cookie = res.headers.get("set-cookie", "").lower()
        assert "httponly" in set_cookie
        assert "samesite=lax" in set_cookie
    finally:
        app.dependency_overrides.clear()


def test_login_wrong_password_returns_401() -> None:
    row = _make_user_row()
    client = _client_with_row(row)
    try:
        res = client.post(
            "/api/v1/auth/login",
            json={"email": "admin@koma.studio", "password": "WrongPassword123"},
        )
        assert res.status_code == 401
        assert "koma_access_token" not in res.cookies
    finally:
        app.dependency_overrides.clear()


def test_login_unknown_user_returns_401() -> None:
    client = _client_with_row(None)
    try:
        res = client.post(
            "/api/v1/auth/login",
            json={"email": "missing@koma.studio", "password": "AnyPassword123"},
        )
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_login_anonymized_user_returns_401() -> None:
    row = _make_user_row(is_anonymized=True)
    client = _client_with_row(row)
    try:
        res = client.post(
            "/api/v1/auth/login",
            json={"email": "admin@koma.studio", "password": "KomaAdmin!2026"},
        )
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_me_requires_auth_and_works_with_cookie_and_bearer() -> None:
    row = _make_user_row()
    client = _client_with_row(row)
    try:
        unauth = client.get("/api/v1/auth/me")
        assert unauth.status_code == 401

        login_res = client.post(
            "/api/v1/auth/login",
            json={"email": "admin@koma.studio", "password": "KomaAdmin!2026"},
        )
        assert login_res.status_code == 200
        token = login_res.json()["access_token"]

        me_cookie = client.get("/api/v1/auth/me")
        assert me_cookie.status_code == 200
        assert me_cookie.headers.get("cache-control") == "no-store"
        assert me_cookie.json()["user_id"] == str(row["id"])
        assert me_cookie.json()["role"] == "SUPER_ADMIN"

        me_bearer = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert me_bearer.status_code == 200
        assert me_bearer.json()["email"] == "admin@koma.studio"
    finally:
        app.dependency_overrides.clear()


def test_logout_clears_cookie() -> None:
    client = TestClient(app)
    res = client.post("/api/v1/auth/logout")
    assert res.status_code == 200
    assert res.json() == {"ok": True}
    assert res.headers.get("cache-control") == "no-store"
    set_cookie = res.headers.get("set-cookie", "").lower()
    assert "koma_access_token=" in set_cookie
    assert "max-age=0" in set_cookie
