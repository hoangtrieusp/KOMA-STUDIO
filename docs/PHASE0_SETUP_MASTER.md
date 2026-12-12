# KOMA STUDIO — Đặc tả Setup Phase 0 (Pre-Data Foundation)

> **ARCHIVED (Phase 0 Historical Spec):** Tài liệu này chỉ lưu trữ đặc tả khởi tạo Phase 0. Nguồn sự thật hiện hành (PostgreSQL 17.12, migrations `001..009`, Option C2 Smart Hybrid, 23 invariants) nằm tại `docs/DECISIONS.md`, `docs/STATUS.md` và `docs/TEAM_HANDOFF.md`.

**Phiên bản:** v1.1 (Đồng bộ chuẩn 10 mảng)
**Hạ tầng mục tiêu (`$0/tháng`):** Vercel Hobby (`apps/web`) + Render Free `512 MB` (`apps/api`, Singapore, `--workers 1`) + Supabase Free (`500 MB` PG 18 / `1 GB` Storage).

## 1. Ràng buộc Kiến trúc Bất biến
- **CSDL SSOT:** 25 bảng SSOT + 6 Materialized Views (`bi_refresh_state.refreshed_until_date` atomic rollover) + `pg_cron` TTL (`< 220 MB`). Dùng `BIGINT` VND, native `uuidv7()`, `extensions.vector(768)`.
- **4 Model AI (`Peak < 360 MB`):** (1) `Marqo/marqo-fashionSigLIP` Vision ONNX INT8 (`768d`); (2) `LightGBM Tweedie` offline batch; (3) `Item-CF` `.npz < 1 MB` + Visual KNN + `LightGBM LambdaRank` (`num_threads=1`); (4) `IsolationForest(n_jobs=1)` + 5 Hard Rules + MAD Z-score XAI.
- **Danh mục Cấm:** `lleaves`, `Local-DIFFI`, `torch`/`transformers`/`pandas` trong runtime API, Redis/Celery, SMTP `25/465/587` (dùng Brevo HTTPS REST), demo payOS `2.000 VND` (bắt buộc `KOMA-DEMO-15K` `15.000 VND`), hash IP thô (dùng `HMAC-SHA256` trên `/24` hoặc `/48`).

## 2. Toolchain & Monorepo
- **JS/TS:** `npm workspaces` với **1 `package-lock.json` duy nhất ở Root**. Cấm `pnpm`/`yarn` hoặc `package-lock.json` con.
- **Python:** Python `3.12` + `uv` workspace (`apps/api`, `packages/contracts/python`) + PEP 735 `[dependency-groups]` (`dev`, `data`, `ml-cpu`, `ml-cu128`). Runtime chỉ cài `asyncpg`; `psycopg[binary]` nằm ở `data`/`dev`.
- **Entrypoint Cross-OS:** `package.json` + `scripts/dev-ops.mjs` (UTF-8 trên Windows, tự copy `zxing_reader.wasm`, Repo Guard 2 lớp `< 2 MB/file`, `<= 25 MB` tracked, `<= 28 MB` git objects).

## 3. Lộ trình Migration Supabase (Pre-Data vs Post-Data)
1. **Pre-Data (`npm run db:migrate:pre` qua Supavisor IPv4 `:5432`):** `001_ssot_25_tables.sql` -> `001b_static_seed.sql` -> `002a_functions_core.sql`.
2. **Pha Data:** `COPY ... WITH (FREEZE)` -> `setval()` -> `VACUUM ANALYZE`.
3. **Post-Data:** `002b_triggers_and_indexes.sql` -> `003_bi_6_mvs_watermark.sql` -> `test_18_invariants.py` -> `004_pg_cron_ttl.sql`.

## 4. Hợp đồng Ảnh 3-Tier `.webp` & Next.js 16
- Bucket `koma-products` (`public = true`, `5 MB`, `image/webp`).
- 3 kích thước `3:4`: `sm` (`384x512`), `md` (`768x1024`), `lg` (`1200x1600`); key DB `products/{slug}/{seq}-{hash8}`.
- `next.config.ts`: `cacheComponents: true`, `partialPrefetching: true`, Static CSP (có `'wasm-unsafe-eval'`, cấm nonce động), `Permissions-Policy: camera=(self)`.
- 3 API clients: `server-client.ts`, `browser-client.ts`, `sse-client.ts`; `<KomaImage>` giữ `aspect-[3/4]`, `crossOrigin="anonymous"`, fallback `/images/placeholder-product.webp`.

## 5. Cổng Nghiệm thu Setup-to-Data Gate (10/10)
1. `uv sync --all-packages --group data --group dev` & `npm ci`
2. `uv run python scripts/preflight_check.py` (khi có `.env` Supabase)
3. `npm run db:migrate:pre` & `npm run db:verify:pre` (khi có `.env` Supabase)
4. `npm run contracts:gen` & `npm run contracts:check` (4 gates)
5. `uv run ruff check ...` + `uv run ty check apps/api` + `uv run pytest apps/api/tests`
6. Zero-Docker API Graceful Boot (`/healthz` 200, `/readyz`, `/readyz?strict=true` 503)
7. `npm run web:typecheck` + `npm run web:lint` + `npm run web:build`
8. `npm run repo:guard` (2 lớp)
9. Git commit sạch + push GitHub
10. GitHub Actions CI xanh 5/5 job (`repo-guard`, `api-lint-test`, `api-docker-smoke`, `web-lint-build`, `contract-drift-gate`)
