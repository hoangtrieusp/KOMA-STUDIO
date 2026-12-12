from uuid import uuid4

import pytest
from app.core.config import Settings
from app.core.security import (
    create_access_token,
    decode_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.main import create_app
from fastapi.testclient import TestClient
from koma_contracts import ErrorCode
from pydantic import ValidationError


def test_argon2_password_hashing_and_locked_seed_rejection() -> None:
    hashed = hash_password("KomaStudio!2026")
    assert hashed.startswith("$argon2")
    assert verify_password("KomaStudio!2026", hashed) is True
    assert verify_password("wrong-password", hashed) is False
    assert verify_password("anything", "!SEED_LOCKED_REQUIRE_RESET") is False
    assert verify_password("anything", "!ANONYMIZED_LOCKED") is False


def test_jwt_access_and_refresh_tokens() -> None:
    secret = "s" * 64
    uid = uuid4()
    bid = uuid4()
    token = create_access_token(
        user_id=uid,
        role="STORE_MANAGER",
        branch_id=bid,
        token_version=3,
        secret=secret,
        ttl_minutes=15,
    )
    payload = decode_access_token(token, secret)
    assert payload is not None
    assert payload["sub"] == str(uid)
    assert payload["role"] == "STORE_MANAGER"
    assert payload["branch_id"] == str(bid)
    assert payload["tv"] == 3
    assert decode_access_token(token, "x" * 64) is None

    raw_rt, hashed_rt = generate_refresh_token()
    assert len(raw_rt) >= 40
    assert hash_refresh_token(raw_rt) == hashed_rt


def test_production_settings_reject_dummy_secrets() -> None:
    with pytest.raises(ValidationError):
        Settings(environment="production")


def test_request_id_security_headers_and_error_envelope() -> None:
    app = create_app(enable_lifespan=False)
    with TestClient(app) as client:
        res = client.get("/healthz", headers={"X-Request-ID": "req-hardening-001"})
        assert res.status_code == 200
        assert res.headers["x-request-id"] == "req-hardening-001"
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["x-frame-options"] == "DENY"

        res_422 = client.get("/readyz?strict=not-a-bool")
        assert res_422.status_code == 422
        body = res_422.json()
        assert body["code"] == ErrorCode.VALIDATION_ERROR.value
        assert body["request_id"]
        assert body["details"]
