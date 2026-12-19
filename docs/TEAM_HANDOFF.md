# KOMA STUDIO — Team Handoff & Ownership Guide

## 1. Current Verified Baseline (Option C2 + 5 AI Models + Full Rubric A/B/C)
- **Database**: Supabase PostgreSQL 17.12 (`ap-southeast-1`), `pgvector 0.8.2`, `pg_cron 1.6.4`, `pg_trgm`, `unaccent`, migrations `001..011` (gồm Model 5 ABSA/QC, UTM/Affiliate, Store Map, Receipt Signature & `mv_conversion_funnel_daily`).
- **Dataset**: 300 active products (`1,684` variants, `733` color-linked WebP images / `2,211` tier files), `51,497` omnichannel orders across `540` days (`2025-06-20` to `2026-12-11`), `11,753` users, `6,706` unique reviews.
- **5 AI Models (52 artifacts, `1,504.84 MB` gitignored, SHA-256 verified)**: `m1_retrieval`, `m2_forecast`, `m3_recsys`, `m4_fraud`, `m5_absa` pinned in `packages/contracts/artifacts_manifest.json`.
- **Free-Tier Budgets ($0/month)**: Supabase `< 500 MB` DB (~146 MB) / `< 1 GB` Storage (~97.2 MB) / `5 GB` Cached Egress; Render Free `512 MB` RAM (`max_rss_mb = 380`); HF Spaces Free (`16 GB` M1 encoder); Vercel Hobby; Git repo `< 25 MB`.

## 2. Team Roster, Rubric Mapping & File Ownership Matrix
| Vai trò & GitHub | Khớp Rubric đề bài | Spec File | Primary Ownership |
| :--- | :--- | :--- | :--- |
| **SV1 — AI / Data / Infra & Interactive Dashboard** (`@hoangtrieusp`) | **Nhóm C — Data & Interactive Dashboard** (+ DB/AI/Infra) | `docs/SPEC_SV1_AI_INFRA.md` | `scripts/**`, `supabase/migrations/**`, `apps/api/app/core/**`, `apps/api/app/modules/{ai_inference,analytics_bi}/**`, `apps/web/src/app/admin/analytics/**`, `.github/**`, `render.yaml`, `docs/DECISIONS.md` |
| **SV2 — Backend, Services & Security** (`@fat95` / `@PViii-206`) | **Nhóm A — Backend & Services & Security** (QR, Map, Chữ ký số, RBAC) | `docs/SPEC_SV2_BACKEND.md` | `apps/api/app/modules/{auth,catalog,inventory,orders,payments,pos,reviews_cms,admin_ops}/**`, `apps/api/tests/**` |
| **SV3 — Frontend & Digital Marketing** (`@PViii-206` / `@fat95`) | **Nhóm B — Frontend & Digital Marketing** (UI/UX, SEO, Tracking/UTM, Email/Affiliate) | `docs/SPEC_SV3_FRONTEND.md` | `apps/web/src/app/**` (trừ `admin/analytics`), `apps/web/src/components/**`, `apps/web/src/lib/**`, `apps/web/public/**` |

> **Chốt phân công**: `@fat95` (Võ Tấn Phát) và `@PViii-206` (Phạm Vĩ) đều đã có quyền Write trên `hoangtrieusp/KOMA-STUDIO`. Mỗi thành viên đọc đúng file `docs/SPEC_SV*.md` của vai trò mình trước khi mở PR đầu tiên; xem hướng dẫn triển khai `$0/tháng` tại `docs/DEPLOYMENT.md` và quy tắc Git/Commit/Hook bắt buộc tại `docs/GIT_WORKFLOW.md`.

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
   Chạy tuần tự: `repo:guard` -> `contracts:check` -> `ruff` -> `ty` -> `pytest` (gồm 7 business/security guards + receipt signer test) -> `web:guard` (7 frontend/SEO/PDPL guards) -> `web:typecheck` -> `web:lint` -> `web:build`.

## 4. Non-Negotiable Rules for SV2 & SV3
- **Inventory mutations**: ALWAYS call atomic DB RPCs (`reserve_stock_batch_atomic`, `commit_order_reservations_atomic`, `release_reservation_atomic`, `pos_deduct_stock_batch_atomic`) — never raw `UPDATE inventory_balances`.
- **Currency & Receipt Security**: Mọi `*_vnd` dùng `int` (Python) / `number` (TS); payOS demo dùng `KOMA-DEMO-15K` (`15000` VND); mọi đơn đã thanh toán ký số bằng `app.core.receipt_signer.sign_order_receipt`.
- **Auth & Branch Scope**: ALWAYS use `app.core.deps` (`get_current_user`, `require_roles`, `enforce_branch_scope`).
- **Frontend API, SEO & Tracking**: Gọi API qua `browserApi` (`/api/backend/*`), dùng `@/lib/seo` (JSON-LD), `@/lib/tracking` (UTM/Affiliate + 6 event phễu), giữ `robots.ts`/`sitemap.ts`, bọc `/admin`, `/pos`, `/checkout` bằng `<Suspense>`, không tick sẵn checkbox PDPL/Email opt-in.
- **POS Barcode Scanner**: Import `preparePosBarcodeScanner()` from `@/lib/pos-barcode` (`zxing-wasm/reader` only).
