"""Contract tests for AI runtime readiness sync and SSE payment status stream."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.core.models_registry import ModelRegistry
from app.main import app
from app.modules.payments import service as payments_service
from app.modules.payments.schemas import PaymentStatusResponse
from fastapi.testclient import TestClient
from koma_contracts import UserRole


class _FakeDbConn:
    async def fetchrow(self, _sql: str) -> dict[str, bool]:
        return {"has_embeddings": True, "has_insights": True, "has_products": True}


class _FakeDbPool:
    class _Acquire:
        async def __aenter__(self) -> _FakeDbConn:
            return _FakeDbConn()

        async def __aexit__(self, *args: object) -> None:
            return None

    def acquire(self) -> _Acquire:
        return self._Acquire()


@pytest.mark.asyncio
async def test_model_registry_runtime_readiness_sync(tmp_path: Path) -> None:
    registry = ModelRegistry(tmp_path)
    await registry.try_load_all()
    assert registry.models_loaded is False

    # Without DB pool (offline/boot failure), models remain unloaded.
    await registry.refresh_runtime_readiness(None, "https://example.hf.space")
    assert registry.models_loaded is False

    # With live DB pool + HF Space URL, all 5 slots synchronize to live runtime states.
    statuses = await registry.refresh_runtime_readiness(
        _FakeDbPool(),
        "https://example.hf.space",
    )
    assert registry.models_loaded is True
    assert statuses["m1_retrieval"] == "remote_hf_space"
    assert statuses["m2_forecast"] == "db_batch_ready"
    assert statuses["m3_recsys"] == "db_recsys_ready"
    assert statuses["m4_fraud"] == "runtime_ready"
    assert statuses["m5_absa"] == "runtime_ready"


@pytest.fixture
def sse_client(monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[TestClient, Any]]:
    uid = uuid4()
    oid = uuid4()
    me = CurrentUser(
        user_id=uid,
        email="buyer@komastudio.vn",
        full_name="Buyer",
        role=UserRole.CUSTOMER,
        branch_id=None,
        warehouse_code=None,
    )

    async def _fake_get_status(_pool: Any, _user: Any, order_id: Any) -> PaymentStatusResponse:
        return PaymentStatusResponse(
            order_id=order_id,
            order_code="KOMA-261226-SSE001",
            status="CONFIRMED",
            payment_status="PAID",
            total_vnd=450000,
            paid_at=None,
            has_receipt_signature=True,
        )

    monkeypatch.setattr(payments_service, "get_status", _fake_get_status)
    app.dependency_overrides[get_current_user] = lambda: me
    app.dependency_overrides[get_db_pool] = lambda: _FakeDbPool()
    client = TestClient(app)
    try:
        yield client, oid
    finally:
        app.dependency_overrides.clear()


def test_payment_status_sse_stream_emits_and_closes_on_paid(
    sse_client: tuple[TestClient, Any],
) -> None:
    client, oid = sse_client
    with client.stream("GET", f"/api/v1/payments/orders/{oid}/stream") as resp:
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/event-stream")
        body = "".join(resp.iter_text())
    assert "event: status" in body
    assert "KOMA-261226-SSE001" in body
    assert '"payment_status":"PAID"' in body or '"payment_status": "PAID"' in body
