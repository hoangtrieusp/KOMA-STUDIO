from datetime import UTC, datetime

import pytest
from app.main import create_app
from fastapi.testclient import TestClient
from koma_contracts import (
    ArtifactsManifest,
    ErrorCode,
    ErrorEnvelope,
    KomaSseEvent,
    StockUpdatedPayload,
    WarehouseCode,
    compute_phone_hmac,
    normalize_vn_phone,
)


def test_phone_hmac_deterministic() -> None:
    assert normalize_vn_phone("+84 901 234 567") == "0901234567"
    h1 = compute_phone_hmac("+84901234567", "koma-test-key")
    h2 = compute_phone_hmac("0901234567", "koma-test-key")
    assert h1 == h2 and len(h1) == 64


def test_sse_and_manifest_schemas() -> None:
    ev = KomaSseEvent(
        channel="koma_stock",
        event_id="evt-1",
        version=1,
        emitted_at=datetime.now(UTC),
        data=StockUpdatedPayload(
            event_type="stock_updated",
            variant_id="var-1",
            warehouse_code=WarehouseCode.HCM_Q1,
            available=1,
        ),
    )
    assert isinstance(ev.data, StockUpdatedPayload)
    assert ev.data.warehouse_code == WarehouseCode.HCM_Q1
    manifest = ArtifactsManifest(
        schema_version="1.0",
        manifest_version="0.0.0-pre-data",
        stage="PRE_DATA_EMPTY",
        generated_at=datetime.now(UTC),
    )
    assert manifest.stage == "PRE_DATA_EMPTY"


def test_graceful_boot_healthz_and_readyz_no_db(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.config import get_settings

    monkeypatch.setenv("DATABASE_URL", "postgresql://postgres:dummy@127.0.0.1:1/postgres")
    get_settings.cache_clear()
    try:
        app = create_app(enable_lifespan=True)
        with TestClient(app) as client:
            h = client.get("/healthz")
            assert h.status_code == 200
            assert h.json()["status"] == "ok"

            r = client.get("/readyz")
            assert r.status_code == 503
            assert r.json()["models_loaded"] is False

            ai = client.get("/api/v1/ai/ping")
            assert ai.status_code == 503
            assert ai.json()["code"] == ErrorCode.MODEL_NOT_LOADED.value
            ErrorEnvelope.model_validate(ai.json())
    finally:
        get_settings.cache_clear()


@pytest.mark.parametrize("bad_phone", ["123", "+14155552671"])
def test_invalid_phone_rejected(bad_phone: str) -> None:
    with pytest.raises(ValueError):
        normalize_vn_phone(bad_phone)
