# SPEC SV1 — Data Pipeline, 5 AI Models, Infra & Interactive Analytics Dashboard (`@hoangtrieusp`)

> **Ánh xạ Rubric đồ án**: Đảm nhận trọn vẹn **Nhóm C (Data & Interactive Analytics Dashboard)** + nền tảng dữ liệu/hạ tầng/5 mô hình AI cho toàn đội.

## 1. Phạm vi sở hữu & Ngân sách $0/tháng
- **Thư mục sở hữu**: `scripts/**`, `supabase/migrations/**`, `apps/api/app/core/**`, `apps/api/app/modules/{ai_inference,analytics_bi}/**`, `apps/web/src/app/admin/analytics/**`, `.github/**`, `render.yaml`, `docs/DECISIONS.md`.
- **Shared review**: `packages/contracts/**`, `apps/api/app/modules/router_registry.py`, lockfiles.
- **Trần hạ tầng $0/tháng**:
  - **Render Free (`apps/api`)**: `512 MB` RAM (`--workers 1`, `libmimalloc2.0`, `max_rss_mb=380`). Cấm tuyệt đối `torch`, `transformers`, `pandas`, `scikit-learn`, `lleaves`, `Local-DIFFI` trong runtime API.
  - **Hugging Face Spaces Free (`16 GB` RAM)**: Chạy online encoder cho Model 1 (`m1_retrieval`) + `pgvector` HNSW trên Supabase.
  - **Supabase Free**: PostgreSQL 17.12 (`ap-southeast-1`), `< 500 MB` DB (~146 MB), `< 1 GB` Storage (~97.2 MB, 2,211 WebP), `5 GB` Cached Egress.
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

## 3. Data Pipeline (ETL nhẹ) & Interactive Analytics Dashboard (Rubric C)
- **ETL nhẹ & Truy vấn phân tích**:
  - 6 BI Materialized Views (`003_bi_6_mvs_watermark.sql` + `006` + `009`, đã trừ `PARTIALLY_REFUNDED` `refund_vnd`) + `mv_conversion_funnel_daily` (Migration `011`: phễu `page_view -> product_view -> add_to_cart -> begin_checkout -> purchase` theo `event_date` & `utm_source`) được làm mới định kỳ qua `pg_cron`.
  - Endpoints phân tích tại `apps/api/app/modules/analytics_bi/router.py`:
    - `GET /api/v1/analytics/overview` (KPI doanh thu thuần, AOV, biên lợi nhuận sau phí sàn 20-25% & thuế 1.5%, lọc theo ngày/chi nhánh/kênh).
    - `GET /api/v1/analytics/funnel` (phễu chuyển đổi theo `utm_source`, `utm_campaign`, `ref_code` affiliate, tính tỉ lệ rơi từng bước).
    - `GET /api/v1/analytics/forecast` (dự báo 28 ngày `q10/q50/q90` từ M2 + cảnh báo tồn kho sắp hết).
    - `GET /api/v1/analytics/security-health` (giám sát an toàn hệ thống: tổng hợp `anomaly_alerts` M4 theo mức rủi ro, trạng thái toàn vẹn hash-chain `audit_events`, bộ nhớ RSS/DB pool từ `/readyz`, tỉ lệ lỗi 4xx/5xx).
- **Interactive Analytics Dashboard (`/admin/analytics`)**:
  - Bộ lọc tương tác đa chiều: khoảng ngày, chi nhánh (`HUB-HCM`, `HCM-Q1`, `HCM-TD`, `HN-CG`), kênh (`WEB`, `POS`, `SHOPEE`, `TIKTOK`), nguồn UTM/Affiliate.
  - 4 góc nhìn ra quyết định: (1) Doanh thu & Biên lợi nhuận đa kênh, (2) Phễu chuyển đổi & Hiệu quả Marketing/Affiliate, (3) Dự báo cầu M2 & Cảnh báo QC M5 (ST6), (4) Trung tâm Giám sát An toàn Hệ thống (M4 Fraud + Audit Hash-Chain + RSS/DB Telemetry).

## 4. Lộ trình PR & Definition of Done (SV1)
- **PR-1 (Done)**: Nâng cấp manifest 52 artifacts (`AI_READY`), `models_registry.py`, `fetch_models.py`, Migration `010` (ABSA/QC) & `011` (UTM/Affiliate/Store Map/Receipt Signature/Funnel MV), `receipt_signer.py`, bộ Spec 3 vai trò & Automated Guards.
- **PR-2 (`ai_inference` — M3/M4/M5 online)**: Triển khai `apps/api/app/modules/ai_inference/router.py` cho M3 (`S1–S4`), M4 (score + Saabas XAI + ghi `anomaly_alerts`), M5 (score review + cập nhật `review_absa_predictions`/`product_aspect_qc_summary`) kèm test RSS `< 380 MB`.
- **PR-3 (`analytics_bi` + M1 HF Space proxy + Interactive Dashboard)**: Triển khai API `overview`/`funnel`/`forecast`/`security-health` + giao diện Interactive Analytics Dashboard tại `/admin/analytics` + proxy tìm kiếm ảnh/text M1 qua HF Spaces Free.
- **DoD bắt buộc**: `npm run guard:all` 100% xanh, `npm run models:verify` 52/52 PASS, `npm run contracts:check` 0 drift, Docker smoke (`--memory=512m`) xanh.
