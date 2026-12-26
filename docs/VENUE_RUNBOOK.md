# Sổ tay Vận hành & Bàn giao Phòng thi — KOMA STUDIO (`VENUE_RUNBOOK`)

> Checklist thực chiến cho ngày bảo vệ / bàn giao chấm thi — đảm bảo không gặp lỗi Cold Start, tạm dừng DB, lệch tên miền hay nghẽn mạng phòng thi.

---

## 1. Kiểm tra trước giờ thi (T-24h & T-15 phút)

### T-24 giờ (1 ngày trước khi thi)
1. **Supabase Free 7-day auto-pause**: Đăng nhập Supabase Dashboard xác nhận project đang ở trạng thái **Active** (không bị pause sau 7 ngày không hoạt động).
2. **Xuất ảnh chụp số liệu mới nhất cho báo cáo / slide**:
   ```bash
   uv run python scripts/export_data_stats.py
   ```
   Xác nhận 8/8 Data Quality Gates đều `PASS`.
3. **Kiểm tra quota Render Free & HuggingFace Space**: Đảm bảo còn giờ miễn phí và M1 Space không ở trạng thái lỗi build.

### T-15 phút (trước khi bước vào phòng bảo vệ)
Chạy lệnh đánh thức đồng thời Render API (ngủ sau 15 phút không có traffic), HuggingFace Space (ngủ sau 48 giờ) và Vercel:
```bash
# Đánh thức Render API (lần đầu có thể mất 20–45 giây)
curl -fsS https://koma-api-9wbi.onrender.com/healthz
curl -fsS https://koma-api-9wbi.onrender.com/readyz

# Kiểm tra Storefront + Sitemap
curl -fsSI https://koma-studio-gold.vercel.app/
curl -fsSI https://koma-studio-gold.vercel.app/products
```
*(Gợi ý: mở sẵn tab trình duyệt để `<BackendWarmupBanner />` tự giữ ấm phiên làm việc.)*

---

## 2. Checklist Chuyển Tên miền / Tài khoản khi Truyền sang Chỗ thi

Hệ thống đã gỡ toàn bộ hardcode URL sang biến môi trường. Khi triển khai sang tên miền hoặc tài khoản mới, chỉ cần cập nhật đúng **5 nhóm cấu hình**:

| Nền tảng | Biến / Mục cần cập nhật | Giá trị mẫu |
| :--- | :--- | :--- |
| **Vercel (Frontend)** | `NEXT_PUBLIC_SITE_URL` | `https://<ten-mien-moi>.vercel.app` |
| **Vercel (Frontend)** | `INTERNAL_API_BASE_URL` & `NEXT_PUBLIC_API_URL` | `https://<api-moi>.onrender.com` |
| **Vercel (Frontend)** | `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` (tự động cấp quyền CSP) |
| **Render (Backend)** | `APP_BASE_URL` & `CORS_ORIGINS` | `https://<ten-mien-moi>.vercel.app` (không có `/` ở cuối, không dùng `*`) |
| **Render (Backend)** | `PAYOS_RETURN_URL` & `PAYOS_CANCEL_URL` | `https://<ten-mien-moi>.vercel.app/checkout/success` và `/checkout/cancel` |
| **PayOS Portal** | Webhook URL (`my.payos.vn`) | `https://<api-moi>.onrender.com/api/v1/payments/payos/webhook` |
| **Supabase Auth** | Site URL & Redirect URLs Allow List | `https://<ten-mien-moi>.vercel.app/**` |

---

## 3. Phương án Dự phòng Offline / Wi-Fi Phòng thi bị chặn cổng

Nếu Wi-Fi phòng thi chặn cổng `5432`/`6543` hoặc mất kết nối internet:
1. Chạy toàn bộ stack cục bộ bằng Docker Compose (Postgres 16 + FastAPI + Next.js):
   ```bash
   docker compose up --build
   ```
2. Mở trình duyệt tại `http://localhost:3000` (API tại `http://localhost:8000/healthz`).
3. Để mô phỏng thanh toán không cần chuyển khoản ngân hàng thật tại phòng thi, đặt `PAYMENT_MODE=MOCK_GATEWAY` trong `apps/api/.env`.
4. Khi cần tái nạp dữ liệu mẫu có mốc thời gian khớp đúng ngày thi:
   ```bash
   KOMA_DATA_WINDOW_END=today uv run python -m scripts.data_pipeline.run_pipeline
   ```

---

## 4. Kịch bản Demo 5 phút cho Hội đồng Giám khảo

1. **Storefront & Tìm kiếm AI** (`/products` -> `/products/ao-thun-therese-tee-002`):
   - Lọc đa chọn size/màu, sắp xếp bán chạy, xem bảng chọn size & tồn kho theo từng chi nhánh (`HCM-Q1`, `HCM-TD`, `HN-CG`).
   - Thử tìm kiếm ngữ nghĩa tiếng Việt trên `/search` (ví dụ: *"áo thun trắng đi làm"*).
2. **Checkout VietQR / COD & Xác thực Hóa đơn** (`/checkout` -> `/verify`):
   - Đặt hàng thử, hiển thị mã VietQR quét trực tiếp hoặc COD, tra cứu chứng từ điện tử trên `/verify` (theo NĐ 254/2026/NĐ-CP).
3. **POS tại quầy** (`/pos`):
   - Quét/nhập mã vạch EAN-13 (`8938500000096`), gắn SĐT khách hàng, chốt đơn tại chi nhánh.
4. **BI Dashboard & Quản trị AI** (`/admin/analytics`, `/admin/fraud`, `/admin/qc`):
   - Xem doanh thu đa kênh 4 nguồn (`WEB`, `SHOPEE`, `POS`, `TIKTOK`), Phễu chuyển đổi + Phân bố thiết bị (`device_type`) + Hiệu quả chiến dịch (`utm_campaign`), Cảnh báo gian lận XAI và Kiểm soát chất lượng ABSA.
5. **Báo cáo Dữ liệu & Tuân thủ Pháp lý**:
   - Trình bày [`docs/ERD.md`](./ERD.md) (37 bảng), [`docs/DATA_REPORT.md`](./DATA_REPORT.md) (Provenance & Thống kê mô tả live) và trang `/privacy`, `/terms` (Luật 91/2025/QH15).
