# KOMA STUDIO — Status & Gate Telemetry

## Phase 1, AI Data & 5-Model Team-Ready Upgrade Telemetry (2026-12-19)
- **Database Engine:** Supabase PostgreSQL 17.12 (`ap-southeast-1`), `pgvector 0.8.2`, `pg_cron 1.6.4`, `pg_trgm`, `unaccent`, migrations `001..016` (including Model 5 ABSA/QC, UTM/Affiliate, Store Map, Receipt Signature, Inventory Transfers, payOS QR attempts, Audit Chain & Newsletter Subscribers with strict RLS).
- **Data Seed Contract:** `Option C2 Smart Hybrid | seed=42 | 2025-06-20 -> 2026-12-11 (540d) | 300 SP / 1,684 SKU / 51,497 orders / 6,706 unique reviews`
- **Data Invariants Gate:** `23/23 PASS` operational invariants + `8/8 GREEN` statistical fidelity gates (zero-leakage temporal Gate 6: `ROC-AUC=0.9733`, `PR-AUC=0.6490`, `hard_neg FP@50=0`; `C2ST=0.5052`).
- **5 Production AI Models (`packages/contracts/artifacts_manifest.json`):** `stage="AI_READY"`, `52/52` artifacts (`1,504.84 MB`) synced into gitignored `local_artifacts/models/` & SHA-256 verified (`m1_retrieval`, `m2_forecast`, `m3_recsys`, `m4_fraud`, `m5_absa`).
- **Supabase Free-Tier Usage:** `~146.11 MB / 500 MB` DB (`< 235 MB` target), `97.21 MB / 1,024 MB` Storage (`2,211` WebP objects).

## Setup-to-Handoff Gate (12/12 PASS)
- [x] 1. `uv sync --all-packages --group data --group dev` & `npm ci` (`Node >= 20.19 < 25`)
- [x] 2. `npm run preflight` (verifies `scripts/.env`, `apps/api/.env`, `apps/web/.env.local`, `PII_HMAC_KEY`, `IP_HMAC_KEY`, and local 5-model status)
- [x] 3. `npm run db:migrate:all` (applies `001..016` in deterministic order)
- [x] 4. `npm run contracts:gen` & `npm run contracts:check`
- [x] 5. `uv run ruff check apps/api packages/contracts scripts tests` & `uv run ty check apps/api packages/contracts/python`
- [x] 6. `uv run pytest` (195 passed — includes P0/P1/P2 coverage and 7 automated SV2 business invariant guards in `test_business_invariants_guard.py`)
- [x] 7. Zero-Docker API Graceful Boot (`/healthz` 200) & `/readyz?strict=true` (`503` until live ONNX inference sessions loaded)
- [x] 8. `npm run web:guard` (6 automated SV3 frontend invariant guards in `scripts/check_web_invariants.mjs`)
- [x] 9. `npm run web:typecheck`, `npm run web:lint`, `npm run web:build` (Next.js 16 + Tailwind v4 + BFF `/api/backend`)
- [x] 10. `npm run models:verify` (`52/52` artifacts SHA-256 verified, 100% gitignored)
- [x] 11. `npm run repo:guard` (`< 2 MB/file`, `<= 25 MB` tracked, `<= 28 MB` git objects) & `.dockerignore` blocks secrets
- [x] 12. Team Specs ready (`docs/SPEC_SV1_AI_INFRA.md`, `docs/SPEC_SV2_BACKEND.md`, `docs/SPEC_SV3_FRONTEND.md`) + GitHub collaborators (`@fat95`, `@PViii-206`) invited

## Active Operational Notes
1. Direct host `db.<ref>.supabase.co:5432` is IPv6-only -> always use Supavisor IPv4 `:5432`/`:6543`.
2. `npm ci` must run at Monorepo Root (single `package-lock.json`).
3. Never run `supabase db push` directly — use `npm run db:migrate:all`.
4. Before every PR, run `npm run guard:all`. See `docs/TEAM_HANDOFF.md` & `docs/SPEC_SV*.md`.
