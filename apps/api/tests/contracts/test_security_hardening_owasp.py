"""Contract and security tests for OWASP Top 10:2025 / ASVS 5.0 hardening."""

from __future__ import annotations

import logging
from typing import Any

import pytest
from app.core.deps import get_db_pool
from app.main import app
from fastapi.testclient import TestClient


def test_openapi_declares_security_schemes_and_register_429() -> None:
    app.openapi_schema = None
    schema = app.openapi()
    schemes = schema.get("components", {}).get("securitySchemes", {})
    assert "cookieAuth" in schemes
    assert schemes["cookieAuth"]["type"] == "apiKey"
    assert schemes["cookieAuth"]["in"] == "cookie"
    assert "bearerAuth" in schemes
    assert schemes["bearerAuth"]["type"] == "http"
    assert schemes["bearerAuth"]["scheme"] == "bearer"

    register_responses = schema["paths"]["/api/v1/auth/register"]["post"]["responses"]
    assert "429" in register_responses


def test_csrf_blocks_cross_origin_cookie_mutation() -> None:
    client = TestClient(app)
    res = client.patch(
        "/api/v1/auth/me",
        json={"full_name": "Attacker"},
        cookies={"koma_access_token": "dummy-cookie-token"},
        headers={"Origin": "https://evil-attacker.example"},
    )
    assert res.status_code == 403
    body = res.json()
    assert body["code"] == "FORBIDDEN"
    assert res.headers["x-frame-options"] == "DENY"
    assert res.headers["x-content-type-options"] == "nosniff"


def test_csrf_allows_same_origin_cookie_mutation_past_middleware() -> None:
    client = TestClient(app)
    res = client.patch(
        "/api/v1/auth/me",
        json={"full_name": "SameOrigin"},
        cookies={"koma_access_token": "invalid-jwt-token"},
        headers={"Origin": "http://testserver"},
    )
    # Passes CSRF middleware and fails at JWT auth (401) or DB pool (503), never 403 CSRF.
    assert res.status_code in {401, 503}


def test_login_failed_emits_structured_security_log(caplog: pytest.LogCaptureFixture) -> None:
    class _EmptyConn:
        async def fetchrow(self, *_args: object, **_kwargs: object) -> None:
            return None

    class _EmptyPool:
        class _Acq:
            async def __aenter__(self) -> _EmptyConn:
                return _EmptyConn()

            async def __aexit__(self, *args: object) -> None:
                return None

        def acquire(self) -> Any:
            return self._Acq()

    app.dependency_overrides[get_db_pool] = lambda: _EmptyPool()
    client = TestClient(app)
    try:
        with caplog.at_level(logging.WARNING, logger="app.modules.auth.service"):
            res = client.post(
                "/api/v1/auth/login",
                json={"email": "victim@komastudio.vn", "password": "SuperSecretWrongPass!"},
            )
        assert res.status_code == 401
        joined = " ".join(r.getMessage() for r in caplog.records)
        assert "LOGIN_FAILED" in joined
        assert "vi***@komastudio.vn" in joined
        assert "SuperSecretWrongPass!" not in joined
        assert "victim@komastudio.vn" not in joined
    finally:
        app.dependency_overrides.clear()
