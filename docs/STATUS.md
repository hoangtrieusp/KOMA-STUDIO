# KOMA STUDIO — Status & Gate Telemetry

## Phase 1 & AI Data Upgrade Telemetry (2026-12-13)
- **Database Engine:** Supabase PostgreSQL 17.12 (`ap-southeast-1`), `pgvector 0.8.2`, `pg_cron 1.6.4`, `pg_trgm`, `unaccent`, migrations `001..009`.
- **Data Seed Contract:** `Option C2 Smart Hybrid | seed=42 | 2025-06-20 -> 2026-12-11 (540d) | 300 SP / 1,684 SKU / 51,497 orders / 6,706 unique reviews`
- **Data Invariants Gate:** `23/23 PASS` operational invariants + `8/8 GREEN` statistical fidelity gates (zero-leakage temporal Gate 6: `ROC-AUC=0.9733`, `PR-AUC=0.6490`, `hard_neg FP@50=0`; `C2ST=0.5052`).
- **Supabase Free-Tier Usage:** `~146.11 MB / 500 MB` DB (`< 235 MB` target), `97.21 MB / 1,024 MB` Storage (`2,211` WebP objects).

## Setup-to-Handoff Gate (10/10 PASS)
- [x] 1. `uv sync --all-packages --group data --group dev` & `npm ci` (`Node >= 20.19 < 25`)
- [x] 2. `npm run preflight` (verifies `scripts/.env`, `apps/api/.env`, `apps/web/.env.local`, `PII_HMAC_KEY` & `IP_HMAC_KEY`)
- [x] 3. `npm run db:migrate:all` (applies `001..009` in deterministic order)
- [x] 4. `npm run contracts:gen` & `npm run contracts:check`
- [x] 5. `uv run ruff check .`, `uv run ty check apps/api packages/contracts/python`, `uv run pytest`
- [x] 6. Zero-Docker API Graceful Boot (`/healthz` 200) & `ErrorEnvelope` verified
- [x] 7. `/readyz` (`db_connected: true`, `schema_ready: true`) & `/readyz?strict=true` (`503` pre-AI)
- [x] 8. `npm run web:typecheck`, `npm run web:lint`, `npm run web:build` (Tailwind v4 + `server-only` + BFF `/api/backend`)
- [x] 9. `npm run repo:guard` (`< 2 MB/file`, `<= 25 MB` tracked) & `.dockerignore` blocks secrets
- [x] 10. GitHub Actions CI 5/5 jobs green on `main`

## Active Operational Notes
1. Direct host `db.<ref>.supabase.co:5432` is IPv6-only -> always use Supavisor IPv4 `:5432`/`:6543`.
2. `npm ci` must run at Monorepo Root (single `package-lock.json`).
3. Never run `supabase db push` directly — use `npm run db:migrate:all`.
4. See `docs/TEAM_HANDOFF.md` for SV1/SV2/SV3 ownership boundaries.
