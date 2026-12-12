from __future__ import annotations

import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg
import pytest
from app.core.config import get_settings
from app.main import create_app
from fastapi.testclient import TestClient


def _resolve_live_dsn() -> str | None:
    dsn = os.environ.get("DATABASE_URL_SESSION") or os.environ.get("DATABASE_URL")
    if dsn and "dummy" not in dsn and "127.0.0.1" not in dsn:
        return dsn
    root_dir = str(Path(__file__).resolve().parents[4])
    if root_dir not in sys.path:
        sys.path.insert(0, root_dir)
    try:
        from scripts.data_pipeline.config import load_env

        env = load_env()
        if env.dsn_session and "dummy" not in env.dsn_session:
            return env.dsn_session
    except Exception:
        pass
    return None


_LIVE_DSN = _resolve_live_dsn()
pytestmark = pytest.mark.skipif(
    _LIVE_DSN is None,
    reason="Live Supabase DSN not configured for integration tests",
)


def test_readyz_live_supabase_db(monkeypatch: pytest.MonkeyPatch) -> None:
    assert _LIVE_DSN is not None
    monkeypatch.setenv("DATABASE_URL", _LIVE_DSN)
    get_settings.cache_clear()
    try:
        with TestClient(create_app()) as client:
            res = client.get("/readyz")
            assert res.status_code == 200
            body = res.json()
            assert body["db_connected"] is True
            assert body["schema_ready"] is True
    finally:
        get_settings.cache_clear()


def test_rls_blocks_anon_and_allows_only_service_role() -> None:
    assert _LIVE_DSN is not None
    with psycopg.connect(_LIVE_DSN) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT count(*) FILTER (WHERE rowsecurity), count(*)
                FROM pg_tables
                WHERE schemaname = 'public'
                """
            )
            row = cur.fetchone()
            assert row is not None and row[0] == row[1] and row[1] >= 26

        conn.commit()
        for tbl in ("public.users", "public.orders", "public.consent_logs", "public.audit_events"):
            with conn.cursor() as cur:
                cur.execute("SET LOCAL ROLE anon")
                with pytest.raises(psycopg.errors.InsufficientPrivilege):
                    cur.execute(f"SELECT count(*) FROM {tbl}")
            conn.rollback()

        with conn.cursor() as cur:
            cur.execute("SET LOCAL ROLE anon")
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute(
                    "SELECT public.reserve_stock_atomic(gen_random_uuid(), gen_random_uuid(), 1)"
                )
        conn.rollback()


def test_atomic_reserve_stock_prevents_oversell_under_concurrency() -> None:
    assert _LIVE_DSN is not None
    with psycopg.connect(_LIVE_DSN) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT b.variant_id, b.warehouse_id
                FROM public.inventory_balances b
                JOIN public.warehouses w ON w.id = b.warehouse_id
                WHERE w.code = 'HCM-Q1' AND b.on_hand = 1 AND b.reserved = 0
                LIMIT 1
                """
            )
            target = cur.fetchone()
            assert target is not None, "Expected HCM-Q1 fixture with available = 1"
            variant_id, warehouse_id = target

    def _attempt_reserve(_idx: int) -> tuple[bool, str]:
        assert _LIVE_DSN is not None
        with psycopg.connect(_LIVE_DSN) as t_conn:
            with t_conn.cursor() as t_cur:
                try:
                    t_cur.execute(
                        "SELECT public.reserve_stock_atomic(%s, %s, 1, NULL, 15)",
                        (variant_id, warehouse_id),
                    )
                    res_row = t_cur.fetchone()
                    t_conn.commit()
                    assert res_row is not None
                    return True, str(res_row[0])
                except psycopg.Error as exc:
                    t_conn.rollback()
                    return False, str(exc)

    reservation_ids: list[str] = []
    try:
        with ThreadPoolExecutor(max_workers=5) as pool:
            outcomes = list(pool.map(_attempt_reserve, range(5)))

        successes = [msg for ok, msg in outcomes if ok]
        failures = [msg for ok, msg in outcomes if not ok]
        reservation_ids.extend(successes)

        assert len(successes) == 1, f"Expected exactly 1 winner, got {outcomes}"
        assert len(failures) == 4
        assert all("INSUFFICIENT_STOCK" in msg for msg in failures)
    finally:
        if reservation_ids:
            with psycopg.connect(_LIVE_DSN) as c_conn:
                with c_conn.cursor() as c_cur:
                    for rid in reservation_ids:
                        c_cur.execute(
                            "SELECT public.release_reservation_atomic(%s, 'TEST_CLEANUP')",
                            (rid,),
                        )
                        c_cur.execute(
                            "DELETE FROM public.inventory_ledger WHERE ref_id = %s",
                            (rid,),
                        )
                        c_cur.execute(
                            "DELETE FROM public.stock_reservations WHERE id = %s",
                            (rid,),
                        )
                c_conn.commit()
