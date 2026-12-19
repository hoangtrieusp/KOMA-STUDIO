import os
import sys
from pathlib import Path

import psycopg
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
PRE_DATA_FILES = (
    "supabase/migrations/001_ssot_25_tables.sql",
    "supabase/migrations/001b_static_seed.sql",
    "supabase/migrations/002a_functions_core.sql",
)
ALL_MIGRATION_FILES = (
    "supabase/migrations/001_ssot_25_tables.sql",
    "supabase/migrations/001b_static_seed.sql",
    "supabase/migrations/002a_functions_core.sql",
    "supabase/migrations/002b_triggers_and_indexes.sql",
    "supabase/migrations/003_bi_6_mvs_watermark.sql",
    "supabase/migrations/004_pg_cron_ttl.sql",
    "supabase/migrations/005_option_c2_compat.sql",
    "supabase/migrations/006_security_indexes_mv_hardening.sql",
    "supabase/migrations/007_atomic_inventory_and_idempotency_rpcs.sql",
    "supabase/migrations/008_phase2_hardening_and_e2e_schema.sql",
    "supabase/migrations/009_final_hardening_and_indexes.sql",
    "supabase/migrations/010_review_absa_and_qc_alerts.sql",
    "supabase/migrations/011_marketing_utm_affiliate_and_security.sql",
)


def _get_dsn() -> str:
    env = dotenv_values(ROOT / "scripts" / ".env")
    dsn = env.get("DATABASE_URL_SESSION") or os.environ.get("DATABASE_URL_SESSION")
    if not dsn or "<project-ref>" in dsn:
        raise SystemExit("Missing valid DATABASE_URL_SESSION in scripts/.env")
    return dsn


def _apply_files(files: tuple[str, ...], label: str) -> None:
    with psycopg.connect(_get_dsn(), autocommit=True) as conn:
        with conn.cursor() as cur:
            for rel in files:
                sql = (ROOT / rel).read_text(encoding="utf-8")
                cur.execute(sql)
                print(f"APPLIED: {rel}")
    print(label)


def migrate_pre() -> None:
    _apply_files(PRE_DATA_FILES, "DB_MIGRATE_PRE_DATA_OK")


def migrate_all() -> None:
    _apply_files(ALL_MIGRATION_FILES, "DB_MIGRATE_ALL_OK")


def verify_pre() -> None:
    with psycopg.connect(_get_dsn()) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT count(*) FROM information_schema.tables "
                "WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
            )
            table_count = cur.fetchone()[0]
            cur.execute("SELECT count(*) FROM public.warehouses")
            wh_count = cur.fetchone()[0]
            cur.execute("SELECT refreshed_until_date FROM public.bi_refresh_state LIMIT 1")
            wm = cur.fetchone()
    if table_count < 25 or wh_count < 4 or not wm or wm[0] is None:
        raise SystemExit(
            f"VERIFY_FAILED: tables={table_count}, warehouses={wh_count}, watermark={wm}"
        )
    print(f"DB_VERIFY_PRE_DATA_OK: tables={table_count}, warehouses={wh_count}, watermark={wm[0]}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "migrate-pre":
        migrate_pre()
    elif cmd == "migrate-all":
        migrate_all()
    elif cmd == "verify-pre":
        verify_pre()
    else:
        raise SystemExit("Usage: python scripts/db_ops.py [migrate-pre|migrate-all|verify-pre]")
