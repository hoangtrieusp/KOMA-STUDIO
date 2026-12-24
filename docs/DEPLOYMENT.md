# KOMA STUDIO — Hướng dẫn Deploy 5 Tầng ($0/tháng)

Kiến trúc triển khai chính thức của **KOMA STUDIO** (nền tảng thương mại điện tử thời trang đa kênh) vận hành hoàn toàn trên gói miễn phí (`$0/tháng`). Thực hiện đúng thứ tự 5 tầng dưới đây để tránh lỗi phụ thuộc chéo biến môi trường, CORS hoặc cookie phiên.

## 1. Thứ tự Deploy 5 Tầng

| Thứ tự | Tầng hạ tầng | Vai trò & Cấu hình chốt | Lưu ý sống còn |
| :--- | :--- | :--- | :--- |
| **1** | **Supabase Free** (`ap-southeast-1`) | PostgreSQL 17.12 (`001..016`), `pgvector`, `pg_cron`, Storage `koma-products` (`2,211` WebP) | Luôn dùng **Supavisor IPv4**: `:6543` (Transaction) cho `apps/api`, `:5432` (Session) cho `scripts/db_ops.py`. Không dùng direct host `db.<ref>.supabase.co` (IPv6-only). |
| **2** | **Hugging Face Spaces Free** (`16 GB` RAM, Docker) | Host riêng **Model 1 (`m1_retrieval`)** ONNX vision/text encoder | Bảo vệ bằng header `X-M1-Shared-Secret`; trả vector `768d` để `apps/api` truy vấn `pgvector` HNSW trên Supabase. |
| **3** | **Render Free** (`512 MB` RAM, Singapore) | `apps/api/Dockerfile` (`--workers 1`, `libmimalloc2.0`, `PORT=10000`, `max_rss_mb=380`) + M3/M4/M5 ONNX | Health check trỏ `/healthz`; `JWT_SECRET` phải khác `ADMIN_SECRET` (`>= 32` ký tự); `CORS_ORIGINS` đặt đúng domain Vercel (cấm `*`). |
| **4** | **Vercel Hobby** (Root Directory: `apps/web`) | Next.js 16.5 Storefront + Web POS + Admin + Same-Origin BFF `/api/backend/*` | Trình duyệt chỉ gọi `/api/backend/*`, server Vercel proxy sang Render qua `INTERNAL_API_BASE_URL` để không bị chặn third-party cookie. |
| **5** | **GitHub Actions Free** | CI 5 jobs + Cron batch **Model 2** (28 ngày -> `ai_insights`) & **Model 5** (ABSA -> `product_aspect_qc_summary`) | Chỉ bật cron ping `/healthz` (14 phút/lần) trong ngày demo/bảo vệ đồ án để tránh cold-start 30–50s của Render Free mà không vượt trần 750 giờ/tháng. |

## 2. Biến Môi Trường Production (Tuyệt đối không commit vào Git)

### Render (`apps/api`)
- `ENVIRONMENT=production`
- `DATABASE_URL` (Supavisor Transaction Pooler `:6543`, IPv4)
- `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET=koma-products`
- `PII_HMAC_KEY`, `IP_HMAC_KEY` (khớp SHA-256 fingerprint với `scripts/.env`)
- `ADMIN_SECRET`, `JWT_SECRET` (khác nhau, mỗi khóa `>= 32` ký tự ngẫu nhiên)
- `CORS_ORIGINS=https://<domain-vercel>`
- `M1_ENCODER_URL`, `M1_SHARED_SECRET`
- `PAYMENT_MODE=PAYOS` (hoặc `MOCK_GATEWAY` khi demo chưa gắn tài khoản ngân hàng)
- `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`
- `BREVO_API_KEY` (gửi Email transactional qua HTTP API; cấm Resend Free & SMTP `25/465/587`)

### Vercel (`apps/web`)
- `INTERNAL_API_BASE_URL=https://<service>.onrender.com` *(server-only cho BFF, không có prefix `NEXT_PUBLIC_`)*
- `NEXT_PUBLIC_API_URL=https://<service>.onrender.com`
- `NEXT_PUBLIC_SITE_URL=https://<domain-vercel>`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_STORAGE_BUCKET=koma-products`
- `NEXT_PUBLIC_BFF_BASE_URL=/api/backend`

### GitHub Repository Secrets (Actions)
- `DATABASE_URL_SESSION` (Supavisor Session Pooler `:5432`, IPv4)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `PII_HMAC_KEY`, `IP_HMAC_KEY`
- `RENDER_HEALTHZ_URL` *(chỉ bật trong ngày demo/bảo vệ)*

## 3. Quy trình Nhánh & Phát hành (Branching & Release Flow)
1. **Nhánh tính năng**: SV1/SV2/SV3 tạo nhánh `feat/sv1-*`, `feat/sv2-*`, `feat/sv3-*` từ `main`.
2. **Pull Request vào `main`**:
   - Chạy `npm run guard:all` ở local trước khi mở PR.
   - GitHub Actions chạy đủ 5 jobs (`repo-guard`, `api-lint-test`, `api-docker-smoke`, `web-lint-build`, `contract-drift-gate`).
   - Vercel tự động tạo Preview URL để test UI/UX trực tiếp trên PR.
   - `.github/CODEOWNERS` tự động gắn `@hoangtrieusp` (SV1) review nếu PR đụng `supabase/migrations/`, `packages/contracts/`, `apps/api/app/core/`, hoặc `.github/`.
3. **Merge `main`**: Tự động kích hoạt deploy Production trên Render (`apps/api`) và Vercel (`apps/web`).

## 4. Checklist Smoke Test ngay sau khi Deploy Production
Chạy nhanh toàn bộ kiểm tra chỉ-đọc bằng lệnh:
```bash
npm run smoke:prod -- --api-url https://<service>.onrender.com --web-url https://<domain-vercel>
```
1. `GET https://<render>/healthz` trả `200`, `GET https://<render>/readyz` báo `db_connected: true`, `schema_ready: true`, `rss_mb < 380`.
2. `GET https://<vercel>/api/backend/api/v1/catalog/stores` trả `200` đủ 4 chi nhánh (`HUB-HCM`, `HCM-Q1`, `HCM-TD`, `HN-CG`) kèm tọa độ.
3. Mở `https://<vercel>/stores`, `/robots.txt`, `/sitemap.xml` trả `200`; mở `/pos` kiểm tra `/wasm/zxing_reader.wasm` tải `200` và 0 lỗi CSP trong DevTools Console.
4. Kiểm tra đăng nhập lưu cookie `HttpOnly` trên cùng domain Vercel; thử mở `/?utm_source=demo&ref=test` và xác nhận sự kiện ghi vào `user_events`.
5. Test 1 đơn thanh toán `KOMA-DEMO-15K` (`15.000 ₫`) qua payOS webhook, xác nhận trừ tồn kho atomic và kiểm tra `receipt_signature` hợp lệ.
