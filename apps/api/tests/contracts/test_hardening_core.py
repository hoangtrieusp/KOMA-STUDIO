import logging
from uuid import uuid4

import pytest
from app.core.config import Settings
from app.core.logging import PIIRedactionFilter, configure_logging, redact_text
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
from pydantic import SecretStr, ValidationError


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
        res = client.get(
            "/healthz",
            headers={"X-Request-ID": "req-hardening-001", "Origin": "http://localhost:3000"},
        )
        assert res.status_code == 200
        assert res.json() == {"status": "ok"}
        assert "rss_mb" not in res.json()
        assert "cgroup_mb" not in res.json()
        assert res.headers["x-request-id"] == "req-hardening-001"
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["x-frame-options"] == "DENY"
        vary_tokens = [
            t.strip().lower() for t in res.headers.get("vary", "").split(",") if t.strip()
        ]
        assert vary_tokens.count("origin") <= 1

        preflight = client.options(
            "/healthz",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert preflight.status_code == 200
        allow_headers = preflight.headers.get("access-control-allow-headers", "").lower()
        assert "x-admin-secret" not in allow_headers

        res_422 = client.get("/readyz?strict=not-a-bool")
        assert res_422.status_code == 422
        body = res_422.json()
        assert body["code"] == ErrorCode.VALIDATION_ERROR.value
        assert body["request_id"]
        assert body["details"]


def test_production_settings_require_explicit_distinct_jwt_and_forbid_wildcard_cors() -> None:
    strong_a = "a" * 40
    strong_b = "b" * 40
    strong_c = "c" * 40
    strong_d = "d" * 40

    # Missing explicit JWT_SECRET must fail in production even when ADMIN_SECRET is valid
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            pii_hmac_key=SecretStr(strong_a),
            ip_hmac_key=SecretStr(strong_b),
            admin_secret=SecretStr(strong_c),
            jwt_secret=None,
        )

    # JWT_SECRET identical to ADMIN_SECRET must fail in production
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            pii_hmac_key=SecretStr(strong_a),
            ip_hmac_key=SecretStr(strong_b),
            admin_secret=SecretStr(strong_c),
            jwt_secret=SecretStr(strong_c),
        )

    # Wildcard CORS origin must fail when allow_credentials=True
    with pytest.raises(ValidationError):
        Settings(cors_origins="*")

    # Distinct >=32-char secrets with explicit origin succeed
    ok = Settings(
        environment="production",
        pii_hmac_key=SecretStr(strong_a),
        ip_hmac_key=SecretStr(strong_b),
        admin_secret=SecretStr(strong_c),
        jwt_secret=SecretStr(strong_d),
        cors_origins="https://koma-studio.vercel.app/",
    )
    assert ok.cors_origin_list == ["https://koma-studio.vercel.app"]
    assert ok.payos_client_id is None
    assert ok.payos_api_key is None
    assert ok.payos_checksum_key is None
    assert ok.payos_return_url is None
    assert ok.payos_cancel_url is None
    assert ok.brevo_api_key is None
    assert ok.brevo_sender_email is None
    assert ok.brevo_sender_name == "KOMA STUDIO"


def test_payos_and_brevo_secrets_are_masked() -> None:
    cfg = Settings(
        payos_client_id="client-123",
        payos_api_key=SecretStr("payos-secret-api-key-value"),
        payos_checksum_key=SecretStr("0" * 64),
        payos_return_url="https://koma-studio.vercel.app/checkout/success",
        payos_cancel_url="https://koma-studio.vercel.app/checkout/cancel",
        brevo_api_key=SecretStr("xkeysib-secret-value"),
        brevo_sender_email="noreply@komastudio.vn",
    )
    rendered = repr(cfg)
    assert "payos-secret-api-key-value" not in rendered
    assert "xkeysib-secret-value" not in rendered
    assert cfg.payos_api_key is not None
    assert cfg.payos_api_key.get_secret_value() == "payos-secret-api-key-value"
    assert cfg.brevo_api_key is not None
    assert cfg.brevo_api_key.get_secret_value() == "xkeysib-secret-value"


def test_pii_redaction_covers_tracebacks_and_preserves_long_ids() -> None:
    configure_logging()
    assert redact_text("order=12091234567899") == "order=12091234567899"
    assert "[REDACTED_PHONE]" in redact_text("phone=0912345678")

    records: list[logging.LogRecord] = []

    class _Capture(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            records.append(record)

    test_logger = logging.getLogger("koma.test.pii")
    handler = _Capture()
    handler.addFilter(PIIRedactionFilter())
    test_logger.addHandler(handler)
    test_logger.propagate = False
    try:
        try:
            raise RuntimeError(
                "DB fail postgresql://user:secret@host/db for buyer@example.com phone 0987654321"
            )
        except RuntimeError:
            test_logger.exception("boom")
    finally:
        test_logger.removeHandler(handler)

    assert len(records) == 1
    exc_text = records[0].exc_text or ""
    assert "buyer@example.com" not in exc_text
    assert "0987654321" not in exc_text
    assert "user:secret@" not in exc_text
    assert "[REDACTED_EMAIL]" in exc_text
    assert "[REDACTED_PHONE]" in exc_text
    assert "postgresql://[REDACTED]@" in exc_text
    assert hasattr(records[0], "request_id")


def test_unhandled_500_preserves_request_id_security_and_cors_headers() -> None:
    app = create_app(enable_lifespan=False)

    @app.get("/_test_boom")
    async def _boom() -> dict[str, str]:
        raise RuntimeError("boom buyer@example.com")

    with TestClient(app, raise_server_exceptions=False) as client:
        res = client.get(
            "/_test_boom",
            headers={
                "X-Request-ID": "req-500-check",
                "Origin": "http://localhost:3000",
            },
        )
        assert res.status_code == 500
        assert res.headers["x-request-id"] == "req-500-check"
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["x-frame-options"] == "DENY"
        assert res.headers["access-control-allow-origin"] == "http://localhost:3000"
        body = res.json()
        assert body["code"] == ErrorCode.INTERNAL_ERROR.value
        assert body["request_id"] == "req-500-check"
