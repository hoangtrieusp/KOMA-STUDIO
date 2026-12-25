"""Static hygiene tests for SQL migration files under supabase/migrations/."""

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[4]
MIGRATIONS_DIR = REPO_ROOT / "supabase" / "migrations"
MIGRATION_NAME_RE = re.compile(r"^(?P<prefix>\d{3}[a-z]?)_[a-z0-9_]+\.sql$")


def _migration_files() -> list[Path]:
    return sorted(MIGRATIONS_DIR.glob("*.sql"))


def test_migrations_directory_has_expected_sql_files() -> None:
    files = _migration_files()
    assert len(files) >= 14, f"Expected at least 14 migration files, found {len(files)}"


def test_migrations_have_clean_utf8_and_no_bom_or_nul() -> None:
    for path in _migration_files():
        raw = path.read_bytes()
        assert not raw.startswith(b"\xef\xbb\xbf"), (
            f"{path.name} starts with a UTF-8 BOM, which breaks psql execution"
        )
        assert b"\x00" not in raw, f"{path.name} contains NUL bytes"
        text = raw.decode("utf-8")
        assert text.strip(), f"{path.name} is empty"


def test_migration_filenames_follow_unique_prefix_convention() -> None:
    seen_prefixes: dict[str, str] = {}
    for path in _migration_files():
        match = MIGRATION_NAME_RE.match(path.name)
        assert match is not None, (
            f"{path.name} does not match '<NNN[a-z]>_<snake_case>.sql' convention"
        )
        prefix = match.group("prefix")
        assert prefix not in seen_prefixes, (
            f"Duplicate migration prefix '{prefix}': {seen_prefixes[prefix]} and {path.name}"
        )
        seen_prefixes[prefix] = path.name


def test_migration_014_payos_qr_is_idempotent() -> None:
    target = MIGRATIONS_DIR / "014_payment_attempts_payos_qr.sql"
    assert target.exists(), "Migration 014_payment_attempts_payos_qr.sql is missing"
    sql = target.read_text(encoding="utf-8")
    assert "ADD COLUMN IF NOT EXISTS checkout_url" in sql
    assert "ADD COLUMN IF NOT EXISTS qr_code" in sql
    assert "CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_attempts_provider_tx_id" in sql


def test_migration_017_device_type_and_fk_indexes_is_idempotent() -> None:
    target = MIGRATIONS_DIR / "017_device_type_and_fk_indexes.sql"
    assert target.exists(), "Migration 017_device_type_and_fk_indexes.sql is missing"
    sql = target.read_text(encoding="utf-8")
    assert "ADD COLUMN IF NOT EXISTS device_type" in sql
    assert "DROP INDEX IF EXISTS public.idx_refresh_tokens_user_active" in sql
    assert "CREATE INDEX IF NOT EXISTS idx_stock_reservations_variant_id" in sql
