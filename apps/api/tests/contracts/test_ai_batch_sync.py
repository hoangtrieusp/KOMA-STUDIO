"""Offline contract tests for SV1 Chặng 3B AI Batch Sync (M2 atomic swap & M5 backfill)."""

from __future__ import annotations

import importlib.util
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest

_SCRIPT_PATH = Path(__file__).resolve().parents[4] / "scripts" / "ai_batch_sync.py"
_SPEC = importlib.util.spec_from_file_location("ai_batch_sync", _SCRIPT_PATH)
assert _SPEC is not None and _SPEC.loader is not None
_MOD = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MOD)

PRODUCT_1 = UUID("11111111-1111-4111-8111-111111111111")
PRODUCT_2 = UUID("22222222-2222-4222-8222-222222222222")
REVIEW_1 = UUID("33333333-3333-4333-8333-333333333333")


class FakeBatchConnection:
    def __init__(self, *, prev_count: int = 0) -> None:
        self.prev_count = prev_count
        self.tx_count = 0
        self.inserted_m2: list[Any] = []
        self.executed_sql: list[str] = []

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[None, None]:
        self.tx_count += 1
        yield

    async def fetch(self, query: str, *args: Any) -> list[dict[str, Any]]:
        if "FROM public.products p" in query:
            return [
                {"product_id": PRODUCT_1, "units_sold_7d": 14},
                {"product_id": PRODUCT_2, "units_sold_7d": 0},
            ]
        if "FROM public.product_reviews r" in query:
            return [
                {
                    "review_id": REVIEW_1,
                    "product_id": PRODUCT_1,
                    "comment": "Vải đẹp dày dặn nhưng giao hàng chậm",
                }
            ]
        return []

    async def fetchval(self, query: str, *args: Any) -> Any:
        if "COUNT(*)::int" in query:
            return self.prev_count
        if "pg_try_advisory_lock" in query:
            return True
        if "NOW()::text" in query:
            return "2026-12-19 15:00:00+00"
        return None

    async def executemany(self, query: str, args: list[Any]) -> None:
        self.executed_sql.append(query)
        self.inserted_m2.extend(args)

    async def execute(self, query: str, *args: Any) -> str:
        self.executed_sql.append(query)
        return "OK"


@pytest.mark.asyncio
async def test_m2_batch_atomic_swap_and_mv_refresh() -> None:
    conn = FakeBatchConnection(prev_count=2)
    res = await _MOD.run_m2_forecast_batch(conn)
    assert res["written_rows"] == 2
    assert conn.tx_count == 1
    assert len(conn.inserted_m2) == 2
    assert any("SET is_latest = FALSE" in q for q in conn.executed_sql)
    assert any("SET is_latest = TRUE" in q for q in conn.executed_sql)
    assert any("REFRESH MATERIALIZED VIEW CONCURRENTLY" in q for q in conn.executed_sql)
    assert any("pg_advisory_unlock" in q for q in conn.executed_sql)


@pytest.mark.asyncio
async def test_m2_batch_row_count_gate_blocks_shrinkage() -> None:
    conn = FakeBatchConnection(prev_count=100)
    with pytest.raises(RuntimeError, match="M2 row-count gate failed"):
        await _MOD.run_m2_forecast_batch(conn)
    assert len(conn.inserted_m2) == 0


@pytest.mark.asyncio
async def test_m5_backfill_upserts_absa_and_five_qc_aspects() -> None:
    conn = FakeBatchConnection()
    res = await _MOD.run_m5_absa_backfill(conn, batch_size=50)
    assert res["processed_reviews"] == 1
    assert conn.tx_count == 1
    assert sum("review_absa_predictions" in q for q in conn.executed_sql) >= 1
    assert sum("product_aspect_qc_summary" in q for q in conn.executed_sql) == 5


@pytest.mark.asyncio
async def test_m1_embeddings_sync_updates_products_vector(monkeypatch: pytest.MonkeyPatch) -> None:
    conn = FakeBatchConnection()
    unit_vec = [1.0] + [0.0] * 767
    monkeypatch.setattr(
        _MOD,
        "_load_m1_product_embeddings",
        lambda parquet_path=None: {PRODUCT_1: unit_vec, PRODUCT_2: unit_vec},
    )
    res = await _MOD.run_m1_embeddings_sync(conn)
    assert res["updated_products"] == 2
    assert conn.tx_count == 1
    assert any(
        "UPDATE public.products" in q and "embedding = $2::vector" in q for q in conn.executed_sql
    )


@pytest.mark.asyncio
async def test_keepalive_runs_cleanly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("HF_SPACE_M1_URL", raising=False)
    conn = FakeBatchConnection()
    res = await _MOD.run_keepalive(conn)
    assert res["job"] == "keepalive"
    assert res["hf_status"] == "skipped"
