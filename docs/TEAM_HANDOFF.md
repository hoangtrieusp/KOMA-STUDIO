# KOMA STUDIO — Team Handoff & Ownership Guide

## 1. Current Verified Baseline (Option C2)
- **Database**: Supabase PostgreSQL 17.12 (`ap-southeast-1`), `pgvector 0.8.2`, `pg_cron 1.6.4`, `pg_trgm`, `unaccent`.
- **Dataset**: 300 active products (`1,684` variants, `733` color-linked WebP images / `2,211` tier files), `51,497` omnichannel orders across `540` days (`2025-06-20` to `2026-12-11`), `11,753` users, `6,706` unique reviews.
- **Free-Tier Budgets ($0/month)**: Supabase `< 500 MB` DB (currently ~146.1 MB) / `< 1 GB` Storage (~97.2 MB) / `5 GB` Cached Egress; Render Free `512 MB` RAM (`max_rss_mb = 380`); Vercel Hobby; Git repo `< 25 MB`.

## 2. File Ownership Matrix (Avoid Merge Conflicts)
| Role | Primary Ownership | Must NOT edit directly without SV1 review |
| :--- | :--- | :--- |
| **SV1 (AI / Data / Infra)** | `scripts/**`, `supabase/migrations/**`, `apps/api/app/core/**`, `apps/api/app/modules/{ai_inference,analytics_bi}/**`, `.github/**`, `render.yaml`, `docs/DECISIONS.md` | UI pages in `apps/web/src/app/**`, SV2 business modules |
| **SV2 (Backend / POS / Checkout)** | `apps/api/app/modules/{auth,catalog,inventory,orders,payments,pos,reviews_cms,admin_ops}/**`, `apps/api/tests/**` | `scripts/data_pipeline/**`, `supabase/migrations/**`, `apps/web/**` |
| **SV3 (Frontend / Admin / UI)** | `apps/web/src/app/**`, `apps/web/src/components/**`, `apps/web/src/lib/**`, `apps/web/public/**` | `apps/api/**`, `scripts/**`, `packages/contracts/openapi.json` (read `api-types.ts` only) |

## 3. Daily Commands (Cross-OS)
1. First-time setup: `npm run setup:local` -> fill `scripts/.env`, `apps/api/.env`, `apps/web/.env.local` -> `npm run preflight`.
2. After SV2 edits FastAPI schemas/routes: `npm run contracts:gen` (commit updated `openapi.json` + `api-types.ts` in the same PR).
3. Before opening any PR: `npm run repo:guard`, `npm run contracts:check`, `npm run web:typecheck`, `npm run web:lint`, `npm run web:build`, `uv run pytest`.

## 4. Non-Negotiable Rules for SV2 & SV3
- **Inventory mutations**: ALWAYS call atomic DB RPCs (`reserve_stock_batch_atomic`, `commit_order_reservations_atomic`, `release_reservation_atomic`, `pos_deduct_stock_batch_atomic`) — never raw `UPDATE inventory_balances`.
- **Auth & Branch Scope**: ALWAYS use `app.core.deps` (`get_current_user`, `require_roles`, `enforce_branch_scope`) — never trust `warehouse_id` from client body for `POS_STAFF` or `STORE_MANAGER`.
- **Frontend API calls**: Use `browserApi` (same-origin `/api/backend` BFF) on client and `createServerApiClient()` on server; wrap dynamic `cookies()`/`headers()` routes (`/admin`, `/pos`, `/checkout`) in `<Suspense>` (Next.js 16.5 `cacheComponents: true`).
- **POS Barcode Scanner**: Import `preparePosBarcodeScanner()` from `@/lib/pos-barcode` so `zxing_reader.wasm` loads locally from `/wasm/` instead of blocked CDN.
