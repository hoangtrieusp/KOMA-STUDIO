"""Wave 12 regression tests: catalog search/sort/cache & M1-M5 AI upgrades."""

from __future__ import annotations

import importlib.util
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from app.modules.ai_inference import service as ai_service
from app.modules.ai_inference.engines import (
    _VN_TZ,
    normalize_vi_review_text,
    predict_absa_fallback_lexicon,
)
from app.modules.ai_inference.schemas import SemanticSearchRequest
from app.modules.catalog import repo as catalog_repo
from app.modules.catalog import router as catalog_router
from app.modules.catalog import service as catalog_service
from fastapi import Response
from PIL import Image


class _AcquireCtx:
    def __init__(self, conn: object) -> None:
        self._conn = conn

    async def __aenter__(self) -> object:
        return self._conn

    async def __aexit__(self, *args: object) -> None:
        return None


class _FakePool:
    def __init__(self, conn: object) -> None:
        self._conn = conn

    def acquire(self) -> _AcquireCtx:
        return _AcquireCtx(self._conn)


@pytest.mark.asyncio
async def test_catalog_categories_sets_cache_control() -> None:
    conn = AsyncMock()
    conn.fetch.return_value = []
    pool = _FakePool(conn)
    resp = Response()
    result = await catalog_router.list_categories(resp, pool)  # type: ignore[arg-type]
    assert result == []
    assert "max-age=300" in resp.headers["Cache-Control"]
    assert "stale-while-revalidate=600" in resp.headers["Cache-Control"]


@pytest.mark.asyncio
async def test_catalog_short_query_uses_word_boundary_and_best_selling_uses_mv() -> None:
    conn = AsyncMock()
    conn.fetch.return_value = []
    await catalog_repo.list_products(
        conn,
        q="áo",
        categories=None,
        colors=None,
        sizes=None,
        min_price_vnd=None,
        max_price_vnd=None,
        sort="best_selling",
        limit=12,
        offset=0,
    )
    sql = conn.fetch.call_args.args[0]
    assert "~*" in sql
    assert "p.description" not in sql
    assert "mv_sku_velocity_7d" in sql
    assert "WHEN extensions.unaccent(p.name)" in sql


@pytest.mark.asyncio
async def test_catalog_list_products_ttl_cache_dedupes_identical_queries() -> None:
    catalog_service.clear_catalog_cache()
    conn = AsyncMock()
    conn.fetch.return_value = []
    pool = _FakePool(conn)
    await catalog_service.list_products(
        pool,  # type: ignore[arg-type]
        q=None,
        category=None,
        color=None,
        size=None,
        min_price_vnd=None,
        max_price_vnd=None,
        sort="rating_desc",
        page=1,
        page_size=12,
    )
    await catalog_service.list_products(
        pool,  # type: ignore[arg-type]
        q=None,
        category=None,
        color=None,
        size=None,
        min_price_vnd=None,
        max_price_vnd=None,
        sort="rating_desc",
        page=1,
        page_size=12,
    )
    assert conn.fetch.await_count == 1
    catalog_service.clear_catalog_cache()


def test_m1_query_normalization_and_rrf_filters_gibberish() -> None:
    # NFD decomposed "áo" + teencode
    nfd_query = "a\u0301o sm ko nhăn sz L"
    assert ai_service.normalize_vi_search_query(nfd_query) == "áo sơ mi không nhăn size L"

    gibberish_vec = [
        {
            "product_id": uuid4(),
            "name": "Kính Mát",
            "slug": "kinh-mat",
            "category_slug": "phu-kien",
            "price_vnd": 250000,
            "similarity": 0.051,
            "thumbnail_url": None,
        }
    ]
    hits = ai_service._fuse_rrf_hits(gibberish_vec, [], limit=12)
    assert hits == []

    p1 = uuid4()
    p2 = uuid4()
    vec_rows = [
        {
            "product_id": p1,
            "name": "Áo Blazer",
            "slug": "ao-blazer",
            "category_slug": "ao-khoac",
            "price_vnd": 890000,
            "similarity": 0.095,
            "thumbnail_url": None,
        },
        {
            "product_id": p2,
            "name": "Áo Khoác Đen",
            "slug": "ao-khoac-den",
            "category_slug": "ao-khoac",
            "price_vnd": 790000,
            "similarity": 0.092,
            "thumbnail_url": None,
        },
    ]
    lex_rows = [
        {
            "product_id": p2,
            "name": "Áo Khoác Đen",
            "slug": "ao-khoac-den",
            "category_slug": "ao-khoac",
            "price_vnd": 790000,
            "similarity": 0.85,
            "thumbnail_url": None,
        }
    ]
    fused = ai_service._fuse_rrf_hits(vec_rows, lex_rows, limit=12)
    assert fused[0].product_id == p2


def test_m1_hf_space_preprocess_composites_rgba_white_and_letterboxes() -> None:
    app_path = Path(__file__).resolve().parents[3] / "deploy" / "hf_space_m1" / "app.py"
    spec = importlib.util.spec_from_file_location("hf_space_m1_app", app_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    # Tall 100x200 transparent RGBA image with a centered dark garment bar.
    img = Image.new("RGBA", (100, 200), (0, 0, 0, 0))
    for x in range(30, 70):
        for y in range(20, 180):
            img.putpixel((x, y), (20, 20, 20, 255))
    buf = BytesIO()
    img.save(buf, format="PNG")
    tensor = mod._preprocess_image(buf.getvalue(), image_size=(64, 64))
    assert tensor.shape == (1, 3, 64, 64)
    # Corner pixel (transparent source + letterbox margin) must be pure white (+1.0).
    assert float(tensor[0, 0, 0, 0]) == pytest.approx(1.0, abs=1e-3)


@pytest.mark.asyncio
async def test_m2_cold_start_uses_category_median_and_marks_stale() -> None:
    pid = uuid4()
    cat_id = uuid4()
    conn = AsyncMock()
    conn.fetchrow.side_effect = [
        {"id": pid, "name": "Áo Mới", "category_id": cat_id, "base_price_vnd": 350000},
        None,
        {"units_sold_7d": 0},
    ]
    conn.fetchval.return_value = 14
    pool = _FakePool(conn)
    res = await ai_service.get_product_forecast(pool, product_id=pid)  # type: ignore[arg-type]
    assert res.is_fallback is True
    assert res.forecast_28d_q50 > 0
    assert res.explanation["method"] == "category_median_hierarchy_fallback"
    assert res.explanation["category_median_units_7d"] == 14

    # Batch insight older than 48h must be flagged as stale.
    conn2 = AsyncMock()
    conn2.fetchrow.side_effect = [
        {"id": pid, "name": "Áo Cũ", "category_id": cat_id, "base_price_vnd": 350000},
        {
            "payload": {"q10": 10, "q50": 20, "q90": 35},
            "model_version": "m2:v1",
            "scored_at": datetime.now(UTC) - timedelta(hours=72),
            "explanation_json": {},
        },
        {"units_sold_7d": 5},
    ]
    res2 = await ai_service.get_product_forecast(_FakePool(conn2), product_id=pid)  # type: ignore[arg-type]
    assert res2.explanation["is_stale"] is True


def test_m4_vietnam_timezone_is_utc_plus_7() -> None:
    assert _VN_TZ.utcoffset(None) == timedelta(hours=7)


def test_m5_vietnamese_teencode_and_negation_scope() -> None:
    assert normalize_vi_review_text("Vải ko đẹp, sz hơi nhỏ, giao hàng đc") == (
        "Vải không đẹp, size hơi nhỏ, giao hàng được"
    )
    preds, _ = predict_absa_fallback_lexicon("Vải ko đẹp nhưng không mỏng, mặc hơi chật")
    by_aspect = {p.aspect: p for p in preds}
    assert by_aspect["kieu_dang"].sentiment == "NEG"
    assert by_aspect["chat_lieu"].sentiment == "POS"
    assert by_aspect["kich_co"].sentiment == "NEG"


@pytest.mark.asyncio
async def test_m1_semantic_search_request_uses_normalized_query() -> None:
    hf = AsyncMock()
    hf.encode_text.return_value = [0.01] * 768
    conn = AsyncMock()
    conn.fetch.side_effect = [[], []]
    resp = await ai_service.run_semantic_search(
        _FakePool(conn),  # type: ignore[arg-type]
        hf,
        SemanticSearchRequest(query="a\u0301o sm trang", limit=8),
    )
    hf.encode_text.assert_awaited_once_with("áo sơ mi trang")
    assert resp.items == []
