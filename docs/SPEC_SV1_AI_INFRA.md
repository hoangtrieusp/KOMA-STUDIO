# SPEC SV1 — AI (5 Models), Data Platform & Free-Tier Infra (`@hoangtrieusp`)

## 1. Phạm vi sở hữu & Ngân sách $0/tháng
- **Thư mục sở hữu**: `scripts/**`, `supabase/migrations/**`, `apps/api/app/core/**`, `apps/api/app/modules/{ai_inference,analytics_bi}/**`, `.github/**`, `render.yaml`, `docs/DECISIONS.md`.
- **Shared review**: `packages/contracts/**`, `apps/api/app/modules/router_registry.py`, lockfiles.
- **Trần hạ tầng $0/tháng**:
  - **Render Free (`apps/api`)**: `512 MB` RAM (`--workers 1`, `libmimalloc2.0`, `max_rss_mb=380`). Cấm tuyệt đối `torch`, `transformers`, `pandas`, `scikit-learn`, `lleaves`, `Local-DIFFI` trong runtime API.
  - **Hugging Face Spaces Free (`16 GB` RAM)**: Chạy online encoder cho Model 1 (`m1_retrieval`) rồi gọi `pgvector` HNSW trên Supabase.
  - **Supabase Free**: PostgreSQL 17.12 (`ap-southeast-1`), `< 500 MB` DB (hiện ~146.1 MB), `< 1 GB` Storage (~97.2 MB, 2,211 WebP), `5 GB` Cached Egress.
  - **GitHub Actions Free**: CI 5 jobs + cron batch cho Model 2 (`m2_forecast`) & Model 5 (`m5_absa`).

## 2. Kiến trúc 5 Mô hình AI Production (`packages/contracts/artifacts_manifest.json`)
Tất cả **52 file artifacts (`1,504.84 MB`)** được lưu ngoài Git trong `local_artifacts/models/` (`.gitignore`d) và đồng bộ qua `scripts/fetch_models.py` (kiểm SHA-256).

| Slot | Repo HF Hub (`Ty-one/*`) | Runtime & Nơi chạy | Đầu ra DB / API |
| :--- | :--- | :--- | :--- |
| **`m1_retrieval`** | `fashion-multimodal-retrieval` (5 files) | HF Spaces Free (16 GB) + Supabase `pgvector` HNSW `768d halfvec` | `POST /api/v1/ai/visual-search`, `POST /api/v1/ai/semantic-search` |
| **`m2_forecast`** | `hierarchical-demand-forecasting` (11 files, `6.52 MB` bundle) | GitHub Actions batch -> Supabase `ai_insights` (28 ngày, `q10/q50/q90` + Dual-KRR) | `GET /api/v1/analytics/forecast`, `GET /api/v1/ai/forecast/{product_id}` |
| **`m3_recsys`** | `fashion-hybrid-recsys` (15 files, `6.55 MB` bundle, p95 `0.72–6.42 ms`) | Render Free ONNX/NPZ in-memory (`peak RSS 212.57 MB`) | `GET /api/v1/ai/recommendations?surface=S1\|S2\|S3\|S4` |
| **`m4_fraud`** | `fashion-fraud-anomaly-detection` (16 files: 9 bagged ONNX + OOD/Saabas `.npz`) | Render Free `onnxruntime` + Mondrian conformal (`POS=0.1704`, `WEB=0.2292`) | `POST /api/v1/ai/fraud/score` -> `public.anomaly_alerts` + Admin triage |
| **`m5_absa`** | `fashion-review-absa` (5 files: INT8 ONNX `15.16 MB` + pruned tokenizer `507.8 KB`) | Render Free `onnxruntime` (`peak RSS 94.9 MB`, `p95=35.83 ms`, XAI `p99=0.952 ms`) | `POST /api/v1/ai/absa/predict` -> `review_absa_predictions` & `product_aspect_qc_summary` (Migration `010`) |

## 3. Quy tắc vận hành Artifacts & Database
1. **Đồng bộ model cục bộ**:
   - Máy SV1 (có sẵn sibling repos `C:\D\fashion-*`): `npm run models:fetch:local`
   - Máy SV2/SV3 / CI: `npm run models:fetch:hf`
   - Kiểm tra toàn vẹn SHA-256: `npm run models:verify` (phải báo `52/52 artifacts SHA-256 verified`).
2. **Migration & RLS**:
   - Mọi thay đổi schema thêm vào `supabase/migrations/0XX_*.sql` và đăng ký trong `scripts/db_ops.py` (`ALL_MIGRATION_FILES`).
   - Áp dụng bằng `npm run db:migrate:all` (tuyệt đối không chạy `supabase db push` trực tiếp).
   - Mọi bảng mới (`review_absa_predictions`, `product_aspect_qc_summary`, `anomaly_alerts`, ...) bắt buộc `ENABLE ROW LEVEL SECURITY` và `REVOKE ALL FROM anon, authenticated`.
3. **Graceful Boot & Memory Guard**:
   - `apps/api/app/core/models_registry.py` chỉ đánh dấu `status="ready_file_present"` khi file tồn tại trên đĩa và `models_loaded=False` cho đến khi ONNX session được nạp thực sự — giữ `/readyz?strict=true` trả `503` trong `api-docker-smoke` trước khi bật inference online.
   - Luôn đo RSS dưới trần `380 MB` trước khi merge bất kỳ endpoint inference mới nào.

## 4. Lộ trình PR & Definition of Done (SV1)
- **PR-1 (Done)**: Nâng cấp manifest 52 artifacts (`AI_READY`), `models_registry.py`, `fetch_models.py`, Migration `010_review_absa_and_qc_alerts.sql`, bộ Spec 3 vai trò & Automated Guards (`test_business_invariants_guard.py`, `check_web_invariants.mjs`).
- **PR-2 (`ai_inference` — M3/M4/M5 online)**: Triển khai router `apps/api/app/modules/ai_inference/router.py` cho M3 (`S1–S4`), M4 (score + Saabas XAI + ghi `anomaly_alerts`), M5 (score review + cập nhật `review_absa_predictions` / `product_aspect_qc_summary`) kèm test RSS `< 380 MB`.
- **PR-3 (`ai_inference` — M1 HF Space proxy + `analytics_bi`)**: Proxy tìm kiếm ảnh/text qua HF Spaces Free + `pgvector` HNSW; triển khai `analytics_bi` đọc 5 BI Materialized Views & `ai_insights` (M2 forecast 28 ngày).
- **DoD bắt buộc**: `npm run guard:all` 100% xanh, `npm run models:verify` 52/52 PASS, `npm run contracts:check` 0 drift, Docker smoke (`--memory=512m`) xanh.
