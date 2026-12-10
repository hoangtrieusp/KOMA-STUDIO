# KOMA STUDIO — Status & Setup-to-Data Gate

## Phase 0: Pre-Data Foundation Telemetry
- **Schema Migration Hash:** `PRE_DATA_READY`
- **Data Seed Contract:** `seed=42 | 2026-06-12 -> 2026-12-08 | 114 SP / 418 SKU`
- **Data Invariants Gate:** `0/18 (Pending Phase 1 Data Pipeline)`
- **Supabase DB Size Budget:** `0 MB / 220 MB ceiling`

## Setup-to-Data Gate (10/10 PASS required before Data Pipeline)
- [ ] 1. `uv sync --group data --group dev && npm ci && node -v`
- [ ] 2. `uv run python scripts/preflight_check.py` (requires Phase 1 `.env`)
- [ ] 3. `node scripts/dev-ops.mjs db-migrate-pre-data && node scripts/dev-ops.mjs db-verify-pre-data`
- [ ] 4. `uv run python scripts/contracts.py generate && uv run python scripts/contracts.py check`
- [ ] 5. `uv run ruff check apps/api packages/contracts scripts && uv run ty check apps/api && uv run pytest apps/api/tests`
- [ ] 6. Zero-Docker API Graceful Boot (`/healthz` 200)
- [ ] 7. `/readyz` (`models_loaded: false`) & `/readyz?strict=true` (`503`)
- [ ] 8. `npm --workspace=apps/web run typecheck && npm --workspace=apps/web run lint && npm --workspace=apps/web run build`
- [ ] 9. `node scripts/dev-ops.mjs repo-guard` (`< 2 MB/file`, `<= 25 MB` tracked)
- [ ] 10. GitHub Actions CI 5/5 jobs green on `main`

## Active Drift & Known Traps
1. Direct host `db.<ref>.supabase.co:5432` is IPv6-only -> always use Supavisor IPv4 `:5432`/`:6543`.
2. `npm ci` must run at Monorepo Root (single `package-lock.json`).
3. Never run `supabase db push` (runs Post-Data SQL prematurely).
