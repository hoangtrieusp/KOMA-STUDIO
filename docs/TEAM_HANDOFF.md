# KOMA STUDIO — Team Handoff & Ownership Guide

## 1. Current Verified Baseline (Option C2 + 5 AI Models Ready)
- **Database**: Supabase PostgreSQL 17.12 (`ap-southeast-1`), `pgvector 0.8.2`, `pg_cron 1.6.4`, `pg_trgm`, `unaccent`, migrations `001..010` (including Model 5 ABSA & ST6 QC tables).
- **Dataset**: 300 active products (`1,684` variants, `733` color-linked WebP images / `2,211` tier files), `51,497` omnichannel orders across `540` days (`2025-06-20` to `2026-12-11`), `11,753` users, `6,706` unique reviews.
- **5 AI Models (52 artifacts, `1,504.84 MB` gitignored, SHA-256 verified)**: `m1_retrieval`, `m2_forecast`, `m3_recsys`, `m4_fraud`, `m5_absa` pinned in `packages/contracts/artifacts_manifest.json`.
- **Free-Tier Budgets ($0/month)**: Supabase `< 500 MB` DB (~146.1 MB) / `< 1 GB` Storage (~97.2 MB) / `5 GB` Cached Egress; Render Free `512 MB` RAM (`max_rss_mb = 380`); HF Spaces Free (`16 GB` M1 encoder); Vercel Hobby; Git repo `< 25 MB`.

## 2. Team Roster & File Ownership Matrix (Avoid Merge Conflicts)
| Role & GitHub | Spec File | Primary Ownership | Must NOT edit directly without SV1 review |
| :--- | :--- | :--- | :--- |
| **SV1 — AI / Data / Infra** (`@hoangtrieusp`) | `docs/SPEC_SV1_AI_INFRA.md` | `scripts/**`, `supabase/migrations/**`, `apps/api/app/core/**`, `apps/api/app/modules/{ai_inference,analytics_bi}/**`, `.github/**`, `render.yaml`, `docs/DECISIONS.md` | UI pages in `apps/web/src/app/**`, SV2 business modules |
| **SV2 — Backend / POS / Checkout** (`@fat95` / `@PViii-206`) | `docs/SPEC_SV2_BACKEND.md` | `apps/api/app/modules/{auth,catalog,inventory,orders,payments,pos,reviews_cms,admin_ops}/**`, `apps/api/tests/**` | `scripts/data_pipeline/**`, `supabase/migrations/**`, `apps/web/**` |
| **SV3 — Frontend / Admin / UI** (`@PViii-206` / `@fat95`) | `docs/SPEC_SV3_FRONTEND.md` | `apps/web/src/app/**`, `apps/web/src/components/**`, `apps/web/src/lib/**`, `apps/web/public/**` | `apps/api/**`, `scripts/**`, `packages/contracts/openapi.json` (read `api-types.ts` only) |

> **Chốt phân công**: `@fat95` (Võ Tấn Phát) và `@PViii-206` (Phạm Vĩ) đều đã có quyền Write trên `hoangtrieusp/KOMA-STUDIO`. Mỗi thành viên đọc đúng file `docs/SPEC_SV*.md` của vai trò mình trước khi mở PR đầu tiên.

## 3. Quick-Start & Daily Commands (Cross-OS)
1. **First-time setup**:
   ```bash
   npm run setup:local
   # Copy & fill scripts/.env, apps/api/.env, apps/web/.env.local from *.env.example
   npm run preflight
   ```
2. **Pull 5 AI models locally (gitignored, SHA-256 verified)**:
   - Từ Hugging Face Hub (SV2/SV3): `npm run models:fetch:hf`
   - Từ thư mục sibling trên máy SV1 (`C:\D\fashion-*`): `npm run models:fetch:local`
   - Kiểm tra lại checksum: `npm run models:verify`
3. **Contract sync (sau khi SV2 thêm/sửa route hoặc schema FastAPI)**:
   ```bash
   npm run contracts:gen
   ```
   Commit cả `packages/contracts/openapi.json` và `packages/contracts/src/api-types.ts` trong cùng PR.
4. **1-command Pre-PR Gate (bắt buộc chạy trước khi push / mở PR)**:
   ```bash
   npm run guard:all
   ```
   Lệnh này chạy tuần tự: `repo:guard` -> `contracts:check` -> `ruff` -> `ty` -> `pytest` (bao gồm 7 business invariant guards) -> `web:guard` (6 frontend invariant guards) -> `web:typecheck` -> `web:lint` -> `web:build`.

## 4. Non-Negotiable Rules for SV2 & SV3
- **Inventory mutations**: ALWAYS call atomic DB RPCs (`reserve_stock_batch_atomic`, `commit_order_reservations_atomic`, `release_reservation_atomic`, `pos_deduct_stock_batch_atomic`) — never raw `UPDATE inventory_balances` (bị chặn tự động bởi `test_business_invariants_guard.py`).
- **Currency (`BIGINT` VND)**: Mọi trường `*_vnd` dùng `int` (Python) / `number` (TS), tuyệt đối không dùng `float`/`Decimal` và không hardcode `2000` VND cho payOS demo (dùng `KOMA-DEMO-15K` = `15000` VND).
- **Auth & Branch Scope**: ALWAYS use `app.core.deps` (`get_current_user`, `require_roles`, `enforce_branch_scope`) — never trust `warehouse_id` from client body for `POS_STAFF` or `STORE_MANAGER`.
- **Frontend API calls**: Use `browserApi` (same-origin `/api/backend` BFF) on client and `createServerApiClient()` on server; never `fetch` directly to `*.onrender.com`; wrap dynamic `cookies()`/`headers()` routes (`/admin`, `/pos`, `/checkout`) in `<Suspense>` (Next.js 16 `cacheComponents: true`).
- **POS Barcode Scanner**: Import `preparePosBarcodeScanner()` from `@/lib/pos-barcode` (`zxing-wasm/reader` only) so `zxing_reader.wasm` loads locally from `/wasm/` instead of blocked CDN.
