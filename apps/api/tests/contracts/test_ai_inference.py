"""Offline contract tests for SV1 Chặng 2 AI Inference (M1-M5)."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from app.core.config import get_settings
from app.core.deps import CurrentUser, get_current_user
from app.main import create_app
from app.modules.ai_inference.circuit_breaker import AsyncCircuitBreaker
from app.modules.ai_inference.hf_client import EMBEDDING_DIM
from app.modules.ai_inference.image_guard import detect_image_mime
from fastapi.testclient import TestClient
from koma_contracts import UserRole

ADMIN_SECRET = "dev-admin-secret-change-me"
PRODUCT_A = UUID("11111111-1111-4111-8111-111111111111")
PRODUCT_B = UUID("22222222-2222-4222-8222-222222222222")
REVIEW_ID = UUID("33333333-3333-4333-8333-333333333333")
ORDER_ID = UUID("44444444-4444-4444-8444-444444444444")


class FakeConnection:
    def __init__(self, state: dict[str, Any]) -> None:
        self._state = state

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[None, None]:
        self._state["tx_count"] = self._state.get("tx_count", 0) + 1
        yield

    async def fetch(self, query: str, *args: Any) -> list[dict[str, Any]]:
        if "embedding <=>" in query or "ILIKE" in query or "0.5::float8 AS similarity" in query:
            return [
                {
                    "product_id": PRODUCT_A,
                    "name": "Áo Khoác Denim KOMA",
                    "slug": "ao-khoac-denim-koma",
                    "category_slug": "ao-khoac",
                    "price_vnd": 890000,
                    "similarity": 0.9123,
                    "thumbnail_url": "https://cdn.koma.vn/denim.jpg",
                }
            ]
        if "WITH anchor_cats" in query:
            return [
                {
                    "product_id": PRODUCT_B,
                    "name": "Quần Jeans Baggy",
                    "slug": "quan-jeans-baggy",
                    "category_slug": "quan",
                    "price_vnd": 650000,
                    "available_qty": 14,
                }
            ]
        return []

    async def fetchrow(self, query: str, *args: Any) -> dict[str, Any] | None:
        if "FROM public.products" in query and "base_price_vnd" in query:
            pid = args[0]
            if pid == PRODUCT_A:
                return {"id": PRODUCT_A, "name": "Áo Khoác Denim KOMA", "base_price_vnd": 890000}
            return None

        if "FROM public.ai_insights" in query:
            if self._state.get("has_m2_insight"):
                return {
                    "payload": {"q10": 18, "q50": 25, "q90": 34},
                    "model_version": "m2_lgbm_v1",
                    "scored_at": datetime(2026, 4, 1, 12, 0, tzinfo=UTC),
                    "explanation_json": {"top_driver": "velocity_7d"},
                }
            return None

        if "FROM public.mv_sku_velocity_7d" in query:
            return {"units_sold_7d": 10}

        if "FROM public.anomaly_alerts" in query and "AND created_at >=" in query:
            key = (args[0], args[1], args[2])
            existing = self._state.setdefault("alerts_by_key", {}).get(key)
            return {"id": existing} if existing else None

        if "INSERT INTO public.anomaly_alerts" in query:
            alert_id = uuid4()
            key = (args[0], args[1], args[3])
            self._state.setdefault("alerts_by_key", {})[key] = alert_id
            self._state.setdefault("alerts_by_id", {})[alert_id] = {
                "id": alert_id,
                "entity_type": args[0],
                "entity_id": args[1],
                "warehouse_id": args[2],
                "anomaly_type": args[3],
                "severity": args[4],
                "score": float(args[5]),
                "status": "OPEN",
                "reviewed_by": None,
                "reviewed_at": None,
            }
            return {"id": alert_id}

        if "FROM public.anomaly_alerts" in query and "WHERE id = $1" in query:
            return self._state.setdefault("alerts_by_id", {}).get(args[0])

        if "UPDATE public.anomaly_alerts" in query:
            alert = self._state.setdefault("alerts_by_id", {}).get(args[0])
            if alert is None:
                return None
            alert["status"] = args[1]
            alert["reviewed_by"] = args[2]
            alert["reviewed_at"] = datetime(2026, 4, 2, 10, 0, tzinfo=UTC)
            return alert

        return None

    async def fetchval(self, query: str, *args: Any) -> Any:
        return 0

    async def execute(self, query: str, *args: Any) -> str:
        if "INSERT INTO public.review_absa_predictions" in query:
            self._state["absa_upserts"] = self._state.get("absa_upserts", 0) + 1
        elif "INSERT INTO public.product_aspect_qc_summary" in query:
            self._state["qc_upserts"] = self._state.get("qc_upserts", 0) + 1
        return "OK"


class FakePool:
    def __init__(self, state: dict[str, Any] | None = None) -> None:
        self.state: dict[str, Any] = state if state is not None else {}

    @asynccontextmanager
    async def acquire(self) -> AsyncGenerator[FakeConnection, None]:
        yield FakeConnection(self.state)


def _build_client(
    *,
    state: dict[str, Any] | None = None,
    hf_handler: Any = None,
    hf_url: str = "https://mock-hf.space",
    current_user: CurrentUser | None = None,
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[TestClient, FakePool]:
    monkeypatch.setenv("ADMIN_SECRET", ADMIN_SECRET)
    monkeypatch.setenv("HF_SPACE_M1_URL", hf_url)
    get_settings.cache_clear()

    app = create_app(enable_lifespan=False)
    if current_user is not None:
        app.dependency_overrides[get_current_user] = lambda: current_user
    pool = FakePool(state=state)
    app.state.pool = pool
    if hf_handler is not None:
        app.state.ai_http_client = httpx.AsyncClient(transport=httpx.MockTransport(hf_handler))
    app.state.ai_breaker = AsyncCircuitBreaker(failure_threshold=2, cooldown_sec=30.0)
    return TestClient(app), pool


def test_ai_ping(monkeypatch: pytest.MonkeyPatch) -> None:
    client, _ = _build_client(monkeypatch=monkeypatch)
    # Without loaded models -> 503 MODEL_NOT_LOADED (shared contract)
    resp_503 = client.get("/api/v1/ai/ping")
    assert resp_503.status_code == 503
    assert resp_503.json()["code"] == "MODEL_NOT_LOADED"

    # With loaded models -> 200
    class _LoadedRegistry:
        models_loaded = True

    app_any: Any = client.app
    app_any.state.models = _LoadedRegistry()
    resp = client.get("/api/v1/ai/ping")
    assert resp.status_code == 200
    assert resp.json()["module"] == "ai_inference"


def test_image_guard_magic_bytes() -> None:
    assert detect_image_mime(b"\xff\xd8\xff\xe0" + b"\x00" * 16) == "image/jpeg"
    assert detect_image_mime(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16) == "image/png"
    assert detect_image_mime(b"RIFF\x00\x00\x00\x00WEBP" + b"\x00" * 8) == "image/webp"
    assert detect_image_mime(b"<html>not an image</html>") is None


@pytest.mark.asyncio
async def test_circuit_breaker_lifecycle(monkeypatch: pytest.MonkeyPatch) -> None:
    now = [100.0]
    monkeypatch.setattr(
        "app.modules.ai_inference.circuit_breaker.time.monotonic",
        lambda: now[0],
    )
    cb = AsyncCircuitBreaker(failure_threshold=2, cooldown_sec=10.0)
    assert cb.state == "CLOSED"
    assert await cb.allow_request() is True
    await cb.record_failure()
    assert cb.state == "CLOSED"
    await cb.record_failure()
    assert cb.state == "OPEN"
    assert await cb.allow_request() is False

    now[0] += 11.0
    assert await cb.allow_request() is True
    assert cb.state == "HALF_OPEN"
    await cb.record_success()
    assert cb.state == "CLOSED"


def test_m1_semantic_search_vector_and_lexical_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    unit_vec = [1.0] + [0.0] * (EMBEDDING_DIM - 1)

    def ok_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"embedding": unit_vec})

    client, _ = _build_client(hf_handler=ok_handler, monkeypatch=monkeypatch)
    resp = client.post("/api/v1/ai/semantic-search", json={"query": "áo khoác denim", "limit": 5})
    assert resp.status_code == 200
    data = resp.json()
    assert data["search_mode"] == "vector_pgvector"
    assert data["degraded"] is False
    assert isinstance(data["items"][0]["price_vnd"], int)

    def err_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"detail": "sleeping"})

    client_fb, _ = _build_client(hf_handler=err_handler, monkeypatch=monkeypatch)
    resp_fb = client_fb.post(
        "/api/v1/ai/semantic-search", json={"query": "áo khoác denim", "limit": 5}
    )
    assert resp_fb.status_code == 200
    data_fb = resp_fb.json()
    assert data_fb["search_mode"] == "lexical_fallback"
    assert data_fb["degraded"] is True
    assert data_fb["fallback_reason"] == "upstream_unavailable"


def test_m1_visual_search_guards_and_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    unit_vec = [0.5] * EMBEDDING_DIM
    valid_jpeg = b"\xff\xd8\xff\xe0" + b"\x00" * 64

    def ok_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"embedding": unit_vec})

    client, _ = _build_client(hf_handler=ok_handler, monkeypatch=monkeypatch)

    # 1) Spoofed MIME -> 415
    resp_415 = client.post(
        "/api/v1/ai/visual-search",
        files={"file": ("evil.jpg", b"<html>not-jpeg</html>", "image/jpeg")},
    )
    assert resp_415.status_code == 415

    # 2) Oversized -> 413
    monkeypatch.setenv("M1_MAX_IMAGE_BYTES", "32")
    get_settings.cache_clear()
    resp_413 = client.post(
        "/api/v1/ai/visual-search",
        files={"file": ("big.jpg", valid_jpeg, "image/jpeg")},
    )
    assert resp_413.status_code == 413

    # Restore size limit and verify happy path
    monkeypatch.setenv("M1_MAX_IMAGE_BYTES", "5242880")
    get_settings.cache_clear()
    resp_ok = client.post(
        "/api/v1/ai/visual-search",
        files={"file": ("ok.jpg", valid_jpeg, "image/jpeg")},
    )
    assert resp_ok.status_code == 200
    assert resp_ok.json()["search_mode"] == "vector_pgvector"

    # 3) Upstream 503: allow_fallback=False -> 503 + Retry-After: 30
    def err_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"detail": "cold start"})

    client_err, _ = _build_client(hf_handler=err_handler, monkeypatch=monkeypatch)
    resp_503 = client_err.post(
        "/api/v1/ai/visual-search",
        files={"file": ("ok.jpg", valid_jpeg, "image/jpeg")},
    )
    assert resp_503.status_code == 503
    assert resp_503.headers.get("retry-after") == "30"
    assert resp_503.json()["retry_after_sec"] == 30

    # 4) Upstream 503: allow_fallback=True -> 200 trending_fallback
    resp_fb = client_err.post(
        "/api/v1/ai/visual-search?allow_fallback=true",
        files={"file": ("ok.jpg", valid_jpeg, "image/jpeg")},
    )
    assert resp_fb.status_code == 200
    assert resp_fb.json()["search_mode"] == "trending_fallback"
    assert resp_fb.json()["degraded"] is True


def test_m1_visual_and_semantic_threshold_guards() -> None:
    from app.modules.ai_inference.service import (
        _M1_MIN_SEMANTIC_SIMILARITY,
        _M1_MIN_VISUAL_SIMILARITY,
        _filter_visual_rows,
        _fuse_rrf_hits,
    )

    # Visual threshold rejects out-of-domain similarities (< 0.74) and excessive tail drop-off
    ood_rows: list[Any] = [
        {
            "product_id": PRODUCT_A,
            "name": "Áo Thun",
            "slug": "ao-thun",
            "category_slug": "ao",
            "price_vnd": 250000,
            "similarity": 0.6949,
            "thumbnail_url": None,
        },
    ]
    assert _filter_visual_rows(ood_rows) == []

    in_domain_rows: list[Any] = [
        {
            "product_id": PRODUCT_A,
            "name": "Áo Blazer",
            "slug": "ao-blazer",
            "category_slug": "ao",
            "price_vnd": 890000,
            "similarity": 0.96,
            "thumbnail_url": None,
        },
        {
            "product_id": PRODUCT_B,
            "name": "Quần Lạc Tông",
            "slug": "quan",
            "category_slug": "quan",
            "price_vnd": 450000,
            "similarity": 0.75,
            "thumbnail_url": None,
        },
    ]
    kept = _filter_visual_rows(in_domain_rows)
    assert len(kept) == 1
    assert kept[0]["product_id"] == PRODUCT_A
    assert _M1_MIN_VISUAL_SIMILARITY == 0.74

    # Semantic threshold rejects low-similarity noise (< 0.072)
    low_sem: list[Any] = [
        {
            "product_id": PRODUCT_A,
            "name": "Áo Thun",
            "slug": "ao-thun",
            "category_slug": "ao",
            "price_vnd": 250000,
            "similarity": _M1_MIN_SEMANTIC_SIMILARITY - 0.005,
            "thumbnail_url": None,
        },
    ]
    assert _fuse_rrf_hits(low_sem, [], limit=5) == []


def test_m2_velocity_quantiles_horizon_scaling() -> None:
    from app.modules.ai_inference.engines import compute_28d_velocity_quantiles

    q10_0, q50_0, q90_0 = compute_28d_velocity_quantiles(0)
    assert (q10_0, q50_0) == (0, 0)
    assert 0 <= q90_0 <= 2

    q10_7, q50_7, q90_7 = compute_28d_velocity_quantiles(7)
    assert q50_7 == 28
    assert 18 <= q10_7 <= q50_7 <= q90_7 <= 40

    q10_25, q50_25, q90_25 = compute_28d_velocity_quantiles(25)
    assert q50_25 == 100
    assert 80 <= q10_25 <= q50_25 <= q90_25 <= 120


def test_m3_category_diversity_cap_limits_repeat_categories() -> None:
    from app.modules.ai_inference.service import _apply_category_diversity_cap

    candidates: list[Any] = [
        ({"product_id": uuid4(), "category_slug": "quan-dai"}, 0.95, "co_purchase"),
        ({"product_id": uuid4(), "category_slug": "quan-dai"}, 0.92, "co_purchase"),
        ({"product_id": uuid4(), "category_slug": "quan-dai"}, 0.89, "co_purchase"),
        ({"product_id": uuid4(), "category_slug": "ao-khoac"}, 0.85, "co_purchase"),
        ({"product_id": uuid4(), "category_slug": "phu-kien"}, 0.80, "co_purchase"),
    ]
    top4 = _apply_category_diversity_cap(candidates, max_per_category=2)[:4]
    cats = [str(r["category_slug"]) for r, _, _ in top4]
    assert cats.count("quan-dai") == 2
    assert "ao-khoac" in cats
    assert "phu-kien" in cats


def test_m2_forecast_batch_and_fallback_and_404(monkeypatch: pytest.MonkeyPatch) -> None:
    admin_user = CurrentUser(
        user_id=UUID("99999999-9999-4999-8999-999999999999"),
        email="admin@koma.studio",
        role=UserRole.SUPER_ADMIN,
        branch_id=None,
        warehouse_code=None,
        token_version=1,
    )
    client_batch, _ = _build_client(
        state={"has_m2_insight": True}, current_user=admin_user, monkeypatch=monkeypatch
    )
    r1 = client_batch.get(f"/api/v1/ai/forecast/{PRODUCT_A}")
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["source"] == "m2_batch_insight"
    assert d1["is_fallback"] is False
    assert d1["forecast_28d_q50"] == 25
    assert isinstance(d1["projected_revenue_q50_vnd"], int)

    client_fb, _ = _build_client(
        state={"has_m2_insight": False}, current_user=admin_user, monkeypatch=monkeypatch
    )
    r2 = client_fb.get(f"/api/v1/ai/forecast/{PRODUCT_A}")
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["source"] == "velocity_7d_fallback"
    assert d2["is_fallback"] is True
    assert d2["forecast_28d_q10"] <= d2["forecast_28d_q50"] <= d2["forecast_28d_q90"]

    r404 = client_fb.get(f"/api/v1/ai/forecast/{PRODUCT_B}")
    assert r404.status_code == 404


def test_m3_recommendations_surfaces(monkeypatch: pytest.MonkeyPatch) -> None:
    client, _ = _build_client(monkeypatch=monkeypatch)

    # S1 without user_id -> cold-start S4
    r_s1 = client.get("/api/v1/ai/recommendations?surface=S1&limit=4")
    assert r_s1.status_code == 200
    assert r_s1.json()["effective_surface"] == "S4"
    assert r_s1.json()["cold_start_triggered"] is True

    # S2 without anchor -> 400
    assert client.get("/api/v1/ai/recommendations?surface=S2").status_code == 400
    # S3 without anchors -> 400
    assert client.get("/api/v1/ai/recommendations?surface=S3").status_code == 400

    # S2 with anchor -> 200 & strict int price_vnd
    r_s2 = client.get(f"/api/v1/ai/recommendations?surface=S2&anchor_product_id={PRODUCT_A}")
    assert r_s2.status_code == 200
    item = r_s2.json()["items"][0]
    assert isinstance(item["price_vnd"], int)
    assert item["in_stock"] is True


def test_m4_fraud_score_idempotency_and_triage(monkeypatch: pytest.MonkeyPatch) -> None:
    client, _ = _build_client(monkeypatch=monkeypatch)
    headers = {"X-Admin-Secret": ADMIN_SECRET}
    payload = {
        "entity_type": "order",
        "entity_id": str(ORDER_ID),
        "channel": "WEB",
        "subtotal_vnd": 1500000,
        "discount_amount_vnd": 200000,
        "persist_alerts": True,
        "features_override": {
            "ip_prior_orders_30d": 8.0,
            "addr_prior_unique_users_30d": 4.0,
            "user_orders_10m": 5.0,
        },
    }

    # Missing secret -> 401
    assert client.post("/api/v1/ai/fraud/score", json=payload).status_code == 401

    # First score -> creates alerts
    r1 = client.post("/api/v1/ai/fraud/score", json=payload, headers=headers)
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["overall_is_anomaly"] is True
    created_alert_id = d1["results"][0]["alert_id"]
    assert created_alert_id is not None
    assert d1["results"][0]["alert_created"] is True

    # Second score -> idempotent (does not duplicate alert)
    r2 = client.post("/api/v1/ai/fraud/score", json=payload, headers=headers)
    assert r2.status_code == 200
    assert r2.json()["results"][0]["alert_id"] == created_alert_id
    assert r2.json()["results"][0]["alert_created"] is False

    # Triage OPEN -> REVIEWING -> CONFIRMED_FRAUD
    t1 = client.patch(
        f"/api/v1/ai/fraud/alerts/{created_alert_id}",
        json={"status": "REVIEWING", "expected_status": "OPEN"},
        headers=headers,
    )
    assert t1.status_code == 200
    assert t1.json()["status"] == "REVIEWING"

    # Stale expected_status -> 409
    t_stale = client.patch(
        f"/api/v1/ai/fraud/alerts/{created_alert_id}",
        json={"status": "DISMISSED", "expected_status": "OPEN"},
        headers=headers,
    )
    assert t_stale.status_code == 409

    t2 = client.patch(
        f"/api/v1/ai/fraud/alerts/{created_alert_id}",
        json={"status": "CONFIRMED_FRAUD"},
        headers=headers,
    )
    assert t2.status_code == 200
    assert t2.json()["status"] == "CONFIRMED_FRAUD"

    # Terminal status transition -> 409
    t_term = client.patch(
        f"/api/v1/ai/fraud/alerts/{created_alert_id}",
        json={"status": "REVIEWING"},
        headers=headers,
    )
    assert t_term.status_code == 409

    # Non-existent alert -> 404
    assert (
        client.patch(
            f"/api/v1/ai/fraud/alerts/{uuid4()}",
            json={"status": "REVIEWING"},
            headers=headers,
        ).status_code
        == 404
    )


def test_m5_absa_predict_and_atomic_persist(monkeypatch: pytest.MonkeyPatch) -> None:
    client, pool = _build_client(monkeypatch=monkeypatch)
    headers = {"X-Admin-Secret": ADMIN_SECRET}

    # Unauthorized -> 401
    assert client.post("/api/v1/ai/absa/predict", json={"text": "vải đẹp lắm"}).status_code == 401

    # Dry run (persist=False)
    r_dry = client.post(
        "/api/v1/ai/absa/predict",
        json={"text": "Vải mỏng lắm, đường may xấu nhưng giao hàng nhanh"},
        headers=headers,
    )
    assert r_dry.status_code == 200
    d_dry = r_dry.json()
    assert len(d_dry["aspects"]) == 5
    assert d_dry["qc_summary_updated"] is False
    by_aspect = {a["aspect"]: a for a in d_dry["aspects"]}
    assert by_aspect["chat_lieu"]["sentiment"] == "NEG"
    assert by_aspect["dich_vu"]["sentiment"] == "POS"

    # persist=True without IDs -> 400
    assert (
        client.post(
            "/api/v1/ai/absa/predict",
            json={"text": "Form chuẩn đẹp", "persist": True},
            headers=headers,
        ).status_code
        == 400
    )

    # persist=True with IDs -> atomic transaction (1 review_absa + 5 qc_summary)
    r_persist = client.post(
        "/api/v1/ai/absa/predict",
        json={
            "review_id": str(REVIEW_ID),
            "product_id": str(PRODUCT_A),
            "text": "Vải đẹp dày dặn, giá hợp lý",
            "persist": True,
        },
        headers=headers,
    )
    assert r_persist.status_code == 200
    assert r_persist.json()["qc_summary_updated"] is True
    assert pool.state["tx_count"] == 1
    assert pool.state["absa_upserts"] == 1
    assert pool.state["qc_upserts"] == 5


def test_m2_forecast_requires_admin_or_manager_rbac(monkeypatch: pytest.MonkeyPatch) -> None:
    client, _ = _build_client(state={"has_m2_insight": True}, monkeypatch=monkeypatch)
    assert client.get(f"/api/v1/ai/forecast/{PRODUCT_A}").status_code == 401

    customer = CurrentUser(
        user_id=UUID("88888888-8888-4888-8888-888888888888"),
        email="customer@koma.studio",
        role=UserRole.CUSTOMER,
        branch_id=None,
        warehouse_code=None,
        token_version=1,
    )
    client_customer, _ = _build_client(
        state={"has_m2_insight": True},
        current_user=customer,
        monkeypatch=monkeypatch,
    )
    assert client_customer.get(f"/api/v1/ai/forecast/{PRODUCT_A}").status_code == 403
