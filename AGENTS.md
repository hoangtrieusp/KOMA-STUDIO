# KOMA STUDIO — Root AI Agent Guide (<= 150 lines)

- **Project:** Omnichannel Fashion AI (`Storefront` + `Web POS` + `Shopee/TikTok`), 1 Hub (`HUB-HCM`) + 3 branches (`HCM-Q1`, `HCM-TD`, `HN-CG`) + virtual warehouses (`IN-TRANSIT`, `*-QUARANTINE`), **300 SP / 1,684 SKU**, **540 days** history (`2025-06-20` -> `2026-12-11`), Option C2 Smart Hybrid.
- **Free-Tier Hard Ceiling (`$0/month`):** Vercel Hobby (`apps/web`) + Render Free `512 MB` (`apps/api`, `--workers 1`, `libmimalloc2.0`, `max_rss_mb=380`) + HF Spaces Free (`16 GB` M1 encoder) + Supabase Free (`500 MB` PostgreSQL 17.12 with `uuidv7()` polyfill / `1 GB` Storage / `5 GB` Cached Egress).
- **5 Production AI Models (`packages/contracts/artifacts_manifest.json`, 52 files gitignored):**
  - `m1_retrieval` (FashionSigLIP WiSE-FT + Silhouette Adapter -> HF Spaces + `pgvector`), `m2_forecast` (LightGBM Tweedie/Quantile + Dual-KRR batch -> `ai_insights`), `m3_recsys` (4-surface hybrid bundle), `m4_fraud` (9 bagged ONNX + OOD + Saabas XAI + Mondrian conformal -> `anomaly_alerts`), `m5_absa` (Distilled INT8 ONNX 6-aspect ABSA -> `review_absa_predictions` & `product_aspect_qc_summary`).
- **Locked Stack & Invariants:**
  - Currency: `BIGINT` VND (`int` Python, `number` TS). No `float`/`Decimal`.
  - Forbidden in API runtime: `lleaves`, `Local-DIFFI`, `torch`, `transformers`, `pandas`, `scikit-learn` (use `onnxruntime`), Redis/Celery, Resend Free, SMTP `25/465/587`, `2.000 VND` payOS demo (use `KOMA-DEMO-15K` `15.000 VND`), raw IP hash, obsolete `model4_isoforest.joblib`.
  - Forbidden in Model 4 features: `is_cod`, `orders.status`, `orders.payment_status`, `transfer_discrepancies`, `ml_eval.*` (must use temporal split + per-class PR-AUC).
  - Automated Guards: `npm run guard:all` runs `repo:guard`, `contracts:check`, `ruff`, `ty`, `pytest` (incl. `test_business_invariants_guard.py`), `web:guard` (`check_web_invariants.mjs`), `web:typecheck`, `web:lint`, `web:build`.
  - Encoding: UTF-8 No BOM, LF (`eol=lf`).

## Ownership Boundaries (SV1 / SV2 / SV3 — Rubric A/B/C Mapped)
- **SV1 (AI / Data / Infra & Interactive Dashboard — Rubric C):** `scripts/**`, `supabase/migrations/**`, `apps/api/app/core/**`, `apps/api/app/modules/{ai_inference,analytics_bi}/**`, `apps/web/src/app/admin/analytics/**`, `.github/**`, `render.yaml`, `docs/DECISIONS.md`.
- **SV2 (Backend, Services & Security / POS / Checkout — Rubric A):** `apps/api/app/modules/{auth,catalog,inventory,orders,payments,pos,reviews_cms,admin_ops}/**`, `apps/api/tests/**`.
- **SV3 (Frontend & Digital Marketing / UI/UX — Rubric B):** `apps/web/src/**` (except `admin/analytics`), `apps/web/public/**`.
- **Shared (SV1 review):** `packages/contracts/**`, `apps/api/app/modules/router_registry.py`, lockfiles.

## Scoped Rules & Team Specs Navigation
- Team Handoff & Daily Workflow: `docs/TEAM_HANDOFF.md`
- SV1 Spec (AI 5 Models / Data / Infra): `docs/SPEC_SV1_AI_INFRA.md`
- SV2 Spec (Backend / POS / Checkout): `docs/SPEC_SV2_BACKEND.md`
- SV3 Spec (Frontend / Storefront / POS / Admin): `docs/SPEC_SV3_FRONTEND.md`
- Data Pipeline & Invariants: `scripts/AGENTS.md`
- FastAPI Backend (512 MB RAM): `apps/api/AGENTS.md`
- Next.js 16 Storefront / POS / Admin: `apps/web/AGENTS.md`
- Architecture Decision Records (SSOT): `docs/DECISIONS.md`
- Deployment Guide ($0/month 5-Tier): `docs/DEPLOYMENT.md`
- Gate & Progress Telemetry: `docs/STATUS.md`
