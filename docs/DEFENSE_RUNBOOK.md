# Runbook Bảo Vệ & Trực Chiến Production — KOMA STUDIO (`DEFENSE_RUNBOOK`)

> Tài liệu vận hành theo mốc thời gian **T-24h / T-1h / T-15m** trước giờ bảo vệ khóa luận / chấm thi.
> *(Để xem hướng dẫn chuyển đổi tên miền & tài khoản khi bàn giao sang hạ tầng phòng thi, xem thêm `docs/VENUE_RUNBOOK.md`.)*

---

## 1. Lệnh kiểm tra & làm ấm một chạm (`scripts/pre_defense_check.py`)

Chạy được bằng Python 3.11+ chuẩn (không cần cài thêm thư viện ngoài), hoàn toàn **không ghi dữ liệu rác** vào DB production (`persist_alerts=False`, `persist=False`, không tạo đơn PayOS, không gửi mail Brevo):

```bash
# Chạy kiểm tra công khai + làm ấm Vercel, Render, Supabase, M1 CLIP, M3 RecSys
python scripts/pre_defense_check.py

# Bổ sung kiểm tra live M4 Fraud & M5 ABSA (dùng X-Admin-Secret production trên Render)
PROD_ADMIN_SECRET="<prod-admin-secret>" python scripts/pre_defense_check.py

# Kiểm tra đầy đủ cả M2 Demand Forecast (kèm tài khoản SUPER_ADMIN / STORE_MANAGER)
PROD_ADMIN_SECRET="<prod-admin-secret>" \
PROD_ADMIN_EMAIL="<admin-email>" \
PROD_ADMIN_PASSWORD="<admin-password>" \
python scripts/pre_defense_check.py
```

Trên PowerShell Windows:
```powershell
$env:PROD_ADMIN_SECRET="<prod-admin-secret>"
python scripts/pre_defense_check.py
```

---

## 2. Mốc T-24 giờ (1 ngày trước giờ bảo vệ)

1. **Supabase Free (tránh auto-pause 7 ngày)**:
   - Đăng nhập Supabase Dashboard → xác nhận project ở trạng thái **Active**.
   - Chạy `python scripts/pre_defense_check.py` để xác nhận `/catalog/products?q=ao` trả tổng sản phẩm lọc đúng (không còn lỗi 300/300) và `Cache-Control` hoạt động trên `/catalog/categories`.
2. **HuggingFace Space (M1 CLIP)**:
   - Mở trang Space M1 → xác nhận trạng thái **Running** (không bị `Sleeping` sau 48h hoặc `Build error`).
3. **PayOS & Brevo**:
   - Đăng nhập PayOS Dashboard → xác nhận kênh VietQR và Webhook URL vẫn trỏ về `https://koma-api-9wbi.onrender.com/api/v1/payments/payos/webhook`.
   - Đăng nhập Brevo Dashboard → xác nhận còn quota gửi email trong ngày (`300 email/ngày` gói Free) và sender đã xác thực.
4. **Kiểm tra tài khoản demo & số liệu báo cáo**:
   - Chuẩn bị sẵn 1 tài khoản khách hàng demo và 1 tài khoản `SUPER_ADMIN` trong trình duyệt ẩn danh để trình diễn mượt luồng Storefront → Checkout PayOS → Admin BI/AI.
   - Chạy `uv run python scripts/export_data_stats.py` nếu cần ảnh chụp số liệu mới nhất cho slide.

---

## 3. Mốc T-1 giờ (60 phút trước giờ bảo vệ)

1. **Chạy full pre-defense check có xác thực**:
   ```bash
   PROD_ADMIN_SECRET="<prod-admin-secret>" python scripts/pre_defense_check.py
   ```
   - Yêu cầu bắt buộc: **`FAIL=0`**.
   - Kiểm tra độ trễ mục tiêu sau warm-up:
     - **M1 Semantic Search**: `search_mode=vector_pgvector`, `degraded=False`, `~460–500 ms`.
     - **M1 Visual Search**: `degraded=False`, `~870–900 ms`.
     - **M3 Recommendations (`S1–S4`)**: `inference_mode=numpy_bundle`, `degraded=None`, `~180–210 ms`.
     - **Vercel Storefront**: `/` tải `<= 6` font `.woff2` preload, `/sitemap.xml` có `<lastmod>` + `/verify`, trang lỗi trả true `HTTP 404`, `/api/auth/me` có `X-Request-ID` khớp `request_id`.
2. **Kiểm tra mạng dự phòng**:
   - Chuẩn bị sẵn điểm phát sóng 4G/5G từ điện thoại phòng trường hợp Wi-Fi phòng thi chặn port hoặc chậm DNS.
3. **Chuẩn bị sẵn 2 ảnh test M1 Visual Search**:
   - Lưu sẵn 1 ảnh áo thun/sơ mi và 1 ảnh quần/áo khoác (`.jpg`, dung lượng `< 1 MB`) ngay trên Desktop để kéo-thả nhanh khi hội đồng yêu cầu thử tìm kiếm bằng hình ảnh.

---

## 4. Mốc T-15 phút (trước khi bước vào phòng bảo vệ)

1. **Làm ấm đồng loạt Render Free (ngủ sau 15 phút) + HF Space + TTL cache**:
   ```bash
   python scripts/pre_defense_check.py
   ```
2. **Giữ ấm liên tục trong lúc chờ đến lượt** (chỉ mở sẵn 1 tab Storefront `https://koma-studio-gold.vercel.app/` — component `<BackendWarmupBanner />` tự động ping giữ ấm; nếu phải chờ quá 12 phút, chạy lại `python scripts/pre_defense_check.py --skip-visual` một lần ngay trước khi lên trình bày).
3. **Mở sẵn 4 tab trình duyệt theo đúng trình tự demo**:
   - Tab 1: Trang chủ Storefront (`https://koma-studio-gold.vercel.app/`) — demo tìm kiếm ngữ nghĩa M1 (`"áo sơ mi trắng"`, `"áo sm trang"`), tìm kiếm bằng ảnh và gợi ý M3.
   - Tab 2: Chi tiết sản phẩm (PDP) — demo bảng chọn size (`Size Guide`), gợi ý tương tự `S2` & phối đồ chéo danh mục `S3`.
   - Tab 3: Giỏ hàng & Thanh toán (`/checkout`) — demo địa chỉ 34 tỉnh/thành theo NQ 202/2025/QH15 và QR PayOS.
   - Tab 4: Trang quản trị (`/admin/analytics`) — demo biểu đồ BI, xuất báo cáo CSV/XLSX an toàn, dự báo nhu cầu M2, điểm gian lận M4 và phân tích cảm xúc 5 khía cạnh M5 ABSA.

---

## 5. Phương án xử lý nhanh sự cố trong phòng thi (Contingency)

| Sự cố có thể gặp | Triệu chứng | Cách xử lý trong < 15 giây |
|---|---|---|
| **Render Free vừa ngủ** | Request đầu tiên mất `20–45s` | Giải thích kiến trúc Free-tier sleep và để `<BackendWarmupBanner />` hoàn tất; từ request thứ 2 độ trễ trở về `< 500 ms`. |
| **HF Space M1 chậm / timeout** | M1 vượt quá `25s` hoặc mở cầu dao sau 3 lỗi (`cooldown 60s`) | Hệ thống tự động hạ cấp sang `lexical_fallback` (`degraded=True`, vẫn trả HTTP 200) — chủ động chỉ cho hội đồng thấy cơ chế Circuit Breaker & Graceful Degradation thực tế. |
| **Mạng phòng thi chập chờn** | Tải ảnh chậm hoặc timeout | Chuyển ngay sang hotspot 4G/5G đã chuẩn bị ở bước T-1h. |
| **Không nhận được OTP/email Brevo** | Hết quota Free 300 mail/ngày hoặc mail vào Spam | Kiểm tra thư mục Spam/Promotions; dùng tài khoản demo đã xác thực sẵn từ T-24h. |
