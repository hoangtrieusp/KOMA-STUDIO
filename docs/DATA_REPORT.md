# Báo cáo Mô tả Dữ liệu Nghiệp vụ & Hành vi — KOMA STUDIO (`ECOM430984`)

> Tài liệu này tổng hợp đầy đủ 3 thành phần bắt buộc theo tiêu chí chấm điểm dữ liệu: **(1) Sơ đồ quan hệ thực thể (ERD)**, **(2) Nguồn gốc & Quy trình sinh dữ liệu (Data Provenance)** và **(3) Thống kê mô tả dữ liệu thực tế trên Supabase** (có thể tái tạo tự động bằng lệnh `uv run python scripts/export_data_stats.py`).

---

## 1. Kiến trúc Dữ liệu & Sơ đồ Quan hệ Thực thể (ERD)

- **Hệ quản trị CSDL**: PostgreSQL (Supabase Managed, kết nối qua Supavisor/PgBouncer Transaction Mode cổng `:6543`, `statement_cache_size=0`).
- **Quy mô lược đồ**: **37 bảng nghiệp vụ** (chia thành 6 phân hệ: Core & Catalog, Users & Security/RBAC, Inventory & Transfers, Orders/Payments/Returns, Marketing/Reviews/Affiliate, AI & BI Analytics) cùng **7 Materialized Views** phục vụ Dashboard BI tương tác.
- **Sơ đồ ERD chi tiết (Mermaid Crow's Foot + khóa chính/ngoại)**: xem trực tiếp tại [`docs/ERD.md`](./ERD.md).
- **Nguyên tắc toàn vẹn**:
  - Toàn bộ số tiền lưu bằng kiểu nguyên `BIGINT` (đơn vị `VND`), không dùng dấu phẩy động.
  - Toàn bộ mốc thời gian lưu `TIMESTAMPTZ` (UTC) và quy đổi sang múi giờ `Asia/Ho_Chi_Minh (+07:00)` khi tổng hợp theo ngày/tháng trên BI Dashboard.
  - Toàn bộ 37 bảng đều bật Row-Level Security (RLS 100%) và chống âm kho bằng các DB RPC nguyên tử (`reserve_stock_batch_atomic`, `commit_order_reservations_atomic`, `pos_deduct_stock_batch_atomic`).

---

## 2. Nguồn gốc Dữ liệu (Data Provenance — W3C PROV-O)

Dữ liệu trong KOMA STUDIO được xây dựng theo mô hình lai (Hybrid Real-Reference + Omnichannel Simulation + Live Telemetry) với seed tất định (`DATA_SEED = 42`) trong `scripts/data_pipeline/`:

| Nhóm dữ liệu | Bảng chính | Nguồn gốc (`data_origin`) | Chi tiết xây dựng & Kiểm định |
| :--- | :--- | :--- | :--- |
| **Danh mục & Sản phẩm thời trang** | `categories`, `products`, `product_variants`, `product_images` | Tham chiếu **H&M Personalized Fashion Recommendations** (`articles.parquet`, HuggingFace/Kaggle) + Việt hóa & chuẩn hóa SPU/SKU | 8 danh mục, **300 SPU**, **1.684 SKU** (màu/size, mã vạch EAN-13 hợp lệ), 733 ảnh 3-tier WebP lưu trên Supabase Storage. |
| **Giao dịch đa kênh 18 tháng** | `orders`, `order_items`, `payment_attempts`, `payment_ledger`, `inventory_balances`, `inventory_ledger`, `stock_transfers` | Tham chiếu phân phối thời gian thực từ **H&M `transactions_train.parquet`** + Bộ mô phỏng đa kênh (`scripts/data_pipeline/omnichannel_sim.py`) | **51.500 đơn hàng**, **75.875 dòng chi tiết**, chuỗi thời gian **553 ngày** (`2025-06-20` → `2026-12-26`), phân bổ 4 kênh (`WEB`, `SHOPEE`, `POS`, `TIKTOK`), có mùa vụ và đỉnh khuyến mãi. Hỗ trợ `KOMA_DATA_WINDOW_END=today` để tịnh tiến cửa sổ thời gian khi tái nạp. |
| **Đánh giá khách hàng & ABSA QC** | `product_reviews`, `review_absa_predictions`, `product_aspect_qc_summary` | Tham chiếu tập đánh giá tiếng Việt **FashionReviews** (`vinhit220304/FashionReviews` trên HuggingFace) + đánh giá thực từ web | **6.706 đánh giá** gắn đơn hàng thực (`verified_purchase`), phân tích 6 khía cạnh (kích cỡ, đường may, chất liệu, phom dáng, giao hàng, dịch vụ) để phát hiện cảnh báo QC. |
| **Hành vi Web & Tiếp thị số** | `user_events`, `daily_funnel_agg`, `affiliate_partners`, `vouchers`, `newsletter_subscribers` | **Ghi nhận trực tiếp (Live Web Capture)** qua `POST /api/v1/reviews-cms/events` (`sendBeacon`/fetch từ `apps/web/src/lib/tracking.ts`) + lịch sử phễu 540 ngày (`daily_funnel_agg`) | Thu thập đầy đủ `page_view`, `product_view`, `add_to_cart`, `begin_checkout`, `purchase`, kèm `session_id`, `device_type` (`mobile`/`desktop`/`tablet`), `utm_source`, `utm_medium`, `utm_campaign`. |
| **Bảo mật, Kiểm toán & PDPL** | `users`, `consent_logs`, `audit_events`, `anomaly_alerts` | Người dùng mô phỏng ẩn danh (không dùng thông tin công dân thật) + tài khoản thực tế & nhật ký thao tác hash-chain | 11.757 tài khoản phân quyền RBAC (`CUSTOMER`, `STAFF`, `MANAGER`, `ADMIN`), 1.150 sự kiện kiểm toán bất biến `audit_events`, tuân thủ Luật 91/2025/QH15. |

---

## 3. Thống kê Mô tả Dữ liệu Thực tế (Snapshot `2026-12-26 +07:00`)

> Số liệu bên dưới được trích xuất trực tiếp từ cơ sở dữ liệu Supabase production bằng `uv run python scripts/export_data_stats.py`.

### 3.1. Kết quả Cổng Kiểm định Chất lượng Dữ liệu (Data Quality Gates)

| Tiêu chí kiểm định | Ngưỡng yêu cầu | Giá trị thực tế | Kết quả |
| :--- | :--- | :--- | :--- |
| Số lượng sản phẩm (`products`) | ≥ 50–100 sản phẩm | **300 SPU / 1.684 SKU** | **PASS** |
| Số lượng đơn hàng (`orders`) | ≥ 200–500 đơn hàng | **51.500 đơn hàng** | **PASS** |
| Độ dài chuỗi thời gian | ≥ 3–6 tháng (90–180 ngày) | **553 ngày (~18 tháng)** | **PASS** |
| Ghi nhận sự kiện web live (`user_events`) | Có dữ liệu thực tế gần nhất | **688 sự kiện / 7 ngày qua** (mới nhất `2026-12-26`) | **PASS** |
| Toàn vẹn tồn kho (`on_hand >= 0`, `reserved >= 0`) | 0 bản ghi âm kho | **0 bản ghi lỗi** | **PASS** |
| Độ đầy đủ `device_type` | 0 giá trị `NULL`/rỗng | **0 bản ghi rỗng** | **PASS** |

### 3.2. Phân bố Sản phẩm theo 8 Danh mục

| Danh mục | Slug | Số SPU | Tỷ trọng |
| :--- | :--- | ---: | ---: |
| Áo Thun | `ao-thun` | 50 | 16,7% |
| Đầm & Váy | `vay-dam` | 45 | 15,0% |
| Quần Dài & Jeans | `quan-dai` | 40 | 13,3% |
| Áo Sơ Mi | `ao-so-mi` | 35 | 11,7% |
| Đồ Thể Thao & Active | `do-the-thao` | 35 | 11,7% |
| Phụ Kiện & Túi | `phu-kien` | 35 | 11,7% |
| Áo Khoác Nhẹ | `ao-khoac` | 30 | 10,0% |
| Quần Short | `quan-short` | 30 | 10,0% |
| **Tổng cộng** | | **300** | **100,0%** |

### 3.3. Phân bố Đơn hàng theo Kênh bán & Trạng thái (`51.500` đơn)

| Kênh bán | Số đơn | Tỷ trọng | Tổng giá trị (VND) |
| :--- | ---: | ---: | ---: |
| `WEB` | 17.018 | 33,0% | 13.986.887.200 |
| `SHOPEE` | 12.661 | 24,6% | 10.560.571.000 |
| `POS` | 11.499 | 22,3% | 9.346.735.000 |
| `TIKTOK` | 10.322 | 20,0% | 8.681.706.000 |

| Trạng thái đơn | Số đơn | Tỷ trọng | Tổng giá trị (VND) |
| :--- | ---: | ---: | ---: |
| `COMPLETED` | 49.174 | 95,5% | 41.063.979.000 |
| `RETURNED` | 1.664 | 3,2% | 969.948.000 |
| `CANCELLED` | 660 | 1,3% | 540.651.000 |
| `PENDING_PAYMENT` / `CONFIRMED` | 2 | <0,1% | 1.321.200 |

### 3.4. Phân bố Thiết bị (`device_type`) & Nguồn/Chiến dịch (`user_events`)

| Thiết bị (`device_type`) | Lượt sự kiện | Phiên duy nhất | Tỷ trọng |
| :--- | ---: | ---: | ---: |
| `mobile` (Di động) | 3.494 | 3.003 | 57,2% |
| `desktop` (Máy tính) | 2.185 | 1.698 | 35,8% |
| `tablet` (Máy tính bảng) | 427 | 406 | 7,0% |

---

## 4. Lệnh tái tạo Thống kê Trực tiếp trước khi nộp báo cáo / bảo vệ

```bash
# Xuất bảng thống kê Markdown trực tiếp từ Supabase live
uv run python scripts/export_data_stats.py

# Xuất JSON để nhúng vào slide/biểu đồ hoặc kiểm định tự động
uv run python scripts/export_data_stats.py --json

# Khi cần tái nạp dữ liệu với mốc kết thúc là ngày hôm nay
KOMA_DATA_WINDOW_END=today uv run python -m scripts.data_pipeline.run_pipeline
```
