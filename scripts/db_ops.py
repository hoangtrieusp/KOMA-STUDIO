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


def _get_dsn() -> str:
    env = dotenv_values(ROOT / "scripts" / ".env")
    dsn = env.get("DATABASE_URL_SESSION") or os.environ.get("DATABASE_URL_SESSION")
    if not dsn or "<project-ref>" in dsn:
        raise SystemExit("Missing valid DATABASE_URL_SESSION in scripts/.env")
    return dsn


def migrate_pre() -> None:
    with psycopg.connect(_get_dsn(), autocommit=False) as conn:
        with conn.cursor() as cur:
            for rel in PRE_DATA_FILES:
                sql = (ROOT / rel).read_text(encoding="utf-8")
                cur.execute(sql)
                print(f"APPLIED: {rel}")
        conn.commit()
    print("DB_MIGRATE_PRE_DATA_OK")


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
    elif cmd == "verify-pre":
        verify_pre()
    else:
        raise SystemExit("Usage: python scripts/db_ops.py [migrate-pre|verify-pre]")
