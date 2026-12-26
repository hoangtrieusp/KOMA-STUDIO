# Thiết kế Cơ sở dữ liệu, Sơ đồ ERD & Thống kê Mô tả — KOMA STUDIO (`ECOM430984`)

- **Hệ thống:** Omnichannel Fashion AI E-Commerce (`ECOM430984`)
- **Nền tảng CSDL:** PostgreSQL 17.12 trên Supabase (`ap-southeast-1`, schema `public`)
- **Ngày xác minh trực tiếp:** `2026-12-19`
- **Cửa sổ thời gian giao dịch:** `2025-06-20 08:19:58+00` -> `2026-12-11 22:44:39+00` (**540 ngày**)
- **Quy mô xác minh:** **35 bảng `public`** (`378.712+` bản ghi) · **7 Materialized Views** (`5.801` bản ghi) · **54 ràng buộc khóa ngoại (FK)** · **RLS bật 100%** (`35/35` bảng)

## 1. Sơ đồ Thực thể Liên kết (Mermaid `erDiagram`)

> **Quy ước:** `||--o{` là quan hệ 1-nhiều bắt buộc; `|o--o{` là quan hệ 1-nhiều tùy chọn (FK cho phép `NULL`). Các bảng độc lập (`cms_banners`, `audit_events`, `ai_insights`, `daily_funnel_agg`, `bi_refresh_state`) được khai báo đầy đủ để đảm bảo đủ **35/35** bảng.

```mermaid
erDiagram
    %% 1. CORE & CATALOG (6 tables)
    categories {
        fk parent_id
    }
    products {
        fk category_id
    }
    product_variants {
        fk product_id
    }
    product_images {
        fk product_id
        fk variant_id
    }
    warehouses {
        note rows_9
    }
    cms_banners {
        note standalone_rows_3
    }

    %% 2. USERS & SECURITY (4 tables)
    users {
        fk branch_id
    }
    consent_logs {
        fk user_id
    }
    refresh_tokens {
        fk user_id
    }
    audit_events {
        note standalone_rows_1143
    }

    %% 3. INVENTORY & TRANSFERS (6 tables)
    inventory_balances {
        fk variant_id
        fk warehouse_id
    }
    inventory_ledger {
        fk variant_id
        fk warehouse_id
    }
    stock_reservations {
        fk order_id
        fk variant_id
        fk warehouse_id
    }
    stock_transfers {
        fk from_warehouse_id
        fk to_warehouse_id
    }
    stock_transfer_items {
        fk transfer_id
        fk variant_id
    }
    transfer_discrepancies {
        fk transfer_id
        fk variant_id
    }

    %% 4. ORDERS, PAYMENTS & RETURNS (9 tables)
    carts {
        fk user_id
    }
    vouchers {
        note rows_3
    }
    orders {
        fk cashier_id
        fk user_id
        fk voucher_id
        fk warehouse_id
    }
    order_items {
        fk order_id
        fk variant_id
    }
    payment_attempts {
        fk order_id
    }
    payment_ledger {
        fk attempt_id
        fk order_id
    }
    returns_exchanges {
        fk branch_warehouse_id
        fk order_id
        fk processed_by
    }
    return_exchange_items {
        fk exchange_variant_id
        fk order_item_id
        fk return_exchange_id
        fk variant_id
    }
    voucher_redemptions {
        fk order_id
        fk user_id
        fk voucher_id
    }

    %% 5. MARKETING, REVIEWS & AFFILIATE (4 tables)
    product_reviews {
        fk order_id
        fk product_id
        fk user_id
    }
    user_events {
        fk user_id
        fk variant_id
    }
    affiliate_partners {
        fk user_id
    }
    affiliate_attributions {
        fk order_id
        fk partner_id
    }

    %% 6. AI & BI ANALYTICS (6 tables)
    review_absa_predictions {
        fk product_id
        fk review_id
    }
    product_aspect_qc_summary {
        fk product_id
    }
    ai_insights {
        note standalone_rows_0
    }
    anomaly_alerts {
        fk reviewed_by
        fk warehouse_id
    }
    daily_funnel_agg {
        note standalone_rows_540
    }
    bi_refresh_state {
        note standalone_rows_6
    }

    %% FOREIGN KEY RELATIONSHIPS (54 verified constraints)
    categories |o--o{ categories : "parent_id"
    categories ||--o{ products : "category_id"
    products ||--o{ product_variants : "product_id"
    products ||--o{ product_images : "product_id"
    product_variants |o--o{ product_images : "variant_id"

    warehouses |o--o{ users : "branch_id"
    users ||--o{ consent_logs : "user_id"
    users ||--o{ refresh_tokens : "user_id"

    product_variants ||--o{ inventory_balances : "variant_id"
    warehouses ||--o{ inventory_balances : "warehouse_id"
    product_variants ||--o{ inventory_ledger : "variant_id"
    warehouses ||--o{ inventory_ledger : "warehouse_id"
    orders ||--o{ stock_reservations : "order_id"
    product_variants ||--o{ stock_reservations : "variant_id"
    warehouses ||--o{ stock_reservations : "warehouse_id"
    warehouses ||--o{ stock_transfers : "from_warehouse_id"
    warehouses ||--o{ stock_transfers : "to_warehouse_id"
    stock_transfers ||--o{ stock_transfer_items : "transfer_id"
    product_variants ||--o{ stock_transfer_items : "variant_id"
    stock_transfers ||--o{ transfer_discrepancies : "transfer_id"
    product_variants ||--o{ transfer_discrepancies : "variant_id"

    users ||--o{ carts : "user_id"
    users |o--o{ orders : "cashier_id"
    users |o--o{ orders : "user_id"
    vouchers |o--o{ orders : "voucher_id"
    warehouses ||--o{ orders : "warehouse_id"
    orders ||--o{ order_items : "order_id"
    product_variants ||--o{ order_items : "variant_id"
    orders ||--o{ payment_attempts : "order_id"
    payment_attempts ||--o{ payment_ledger : "attempt_id"
    orders ||--o{ payment_ledger : "order_id"
    warehouses ||--o{ returns_exchanges : "branch_warehouse_id"
    orders ||--o{ returns_exchanges : "order_id"
    users |o--o{ returns_exchanges : "processed_by"
    product_variants |o--o{ return_exchange_items : "exchange_variant_id"
    order_items ||--o{ return_exchange_items : "order_item_id"
    returns_exchanges ||--o{ return_exchange_items : "return_exchange_id"
    product_variants ||--o{ return_exchange_items : "variant_id"
    orders ||--o{ voucher_redemptions : "order_id"
    users ||--o{ voucher_redemptions : "user_id"
    vouchers ||--o{ voucher_redemptions : "voucher_id"

    orders ||--o{ product_reviews : "order_id"
    products ||--o{ product_reviews : "product_id"
    users ||--o{ product_reviews : "user_id"
    users |o--o{ user_events : "user_id"
    product_variants |o--o{ user_events : "variant_id"
    users ||--o{ affiliate_partners : "user_id"
    orders ||--o{ affiliate_attributions : "order_id"
    affiliate_partners ||--o{ affiliate_attributions : "partner_id"

    warehouses ||--o{ inventory_adjustments : "warehouse_id"
    product_variants ||--o{ inventory_adjustments : "variant_id"
    users |o--o{ inventory_adjustments : "created_by"

    products ||--o{ review_absa_predictions : "product_id"
    product_reviews ||--o{ review_absa_predictions : "review_id"
    products ||--o{ product_aspect_qc_summary : "product_id"
    users |o--o{ anomaly_alerts : "reviewed_by"
    warehouses ||--o{ anomaly_alerts : "warehouse_id"
```

## 2. Danh mục 37 Bảng theo 6 Phân hệ & 7 Materialized Views (Cập nhật Migration 017 — 26/12/2026)

| Phân hệ (Domain) | Bảng (`số dòng`) | Mục đích nghiệp vụ | Bảo mật & RLS |
| :--- | :--- | :--- | :--- |
| **1. Core & Catalog** *(6)* | `categories` (8), `products` (300), `product_variants` (1.684), `product_images` (733), `warehouses` (9), `cms_banners` (3) | Danh mục đa cấp, sản phẩm, SKU màu/size, ảnh 3-tier WebP, mạng lưới 9 kho/chi nhánh và banner CMS | RLS 100%; đọc qua Backend FastAPI, ghi giới hạn quản trị |
| **2. Users & Security** *(4)* | `users` (11.757), `consent_logs` (11.753+), `refresh_tokens`, `audit_events` (1.150, có `hash_version`) | Hồ sơ người dùng/nhân viên gắn `branch_id`, đồng thuận PDPL 91/2025, xoay vòng token và nhật ký hash-chain | RLS 100%; chặn `anon`/`authenticated` trực tiếp; `audit_events` append-only |
| **3. Inventory & Transfers** *(7)* | `inventory_balances` (7.469), `inventory_ledger` (94.676+), `stock_reservations`, `stock_transfers` (154, có `transfer_code`, `dispatched_by`, `received_by`, `idempotency_key`), `stock_transfer_items` (`qty_damaged`), `transfer_discrepancies` (155), `inventory_adjustments` (12) | Tồn kho theo `(variant_id, warehouse_id)`, sổ cái tồn kho bất biến, giữ chỗ checkout, điều chuyển liên kho và phiếu kiểm/điều chỉnh kho | RLS 100%; cấm `UPDATE` thô — bắt buộc gọi atomic DB RPCs |
| **4. Orders, Payments & Returns** *(9)* | `carts`, `orders` (51.500), `order_items` (75.875), `payment_attempts` (51.500, có `checkout_url`, `qr_code` VietQR), `payment_ledger`, `returns_exchanges`, `return_exchange_items`, `vouchers` (4), `voucher_redemptions` | Vòng đời đơn đa kênh, thanh toán PayOS VietQR/COD, sổ cái thanh toán, chữ ký số `receipt_signature`, hoàn/đổi trả và voucher | RLS 100%; tiền `BIGINT` VND nguyên; `payment_ledger` idempotent |
| **5. Marketing, Reviews & Affiliate** *(5)* | `product_reviews` (6.706), `user_events` (6.106+, có `device_type`, `utm_source`, `utm_campaign`), `affiliate_partners` (3), `affiliate_attributions`, `newsletter_subscribers` (16) | Đánh giá gắn đơn thực, log sự kiện phễu UTM/thiết bị/clickstream, đối tác Affiliate và đăng ký bản tin (opt-in/unsubscribe) | RLS 100%; dữ liệu hoa hồng chỉ mở cho đối tác sở hữu và Admin |
| **6. AI & BI Analytics** *(6)* | `review_absa_predictions`, `product_aspect_qc_summary`, `ai_insights`, `anomaly_alerts` (16), `daily_funnel_agg` (540), `bi_refresh_state` (6) | Dự đoán ABSA 6 khía cạnh, tổng hợp QC sản phẩm, cảnh báo gian lận M4/an toàn vận hành và phễu ngày | RLS 100%; chỉ đọc bởi Dashboard Admin/BI và ghi từ AI pipeline |

### 7 Materialized Views (Tầng OLAP / Interactive BI Dashboard)

| Materialized View | Số dòng | Vai trò phân tích |
| :--- | ---: | :--- |
| `mv_daily_channel_revenue` | 2.164 | Doanh thu theo ngày & 4 kênh bán (WEB, SHOPEE, POS, TIKTOK) |
| `mv_branch_margin_daily` | 2.161 | Biên lợi nhuận theo ngày & từng chi nhánh/kho |
| `mv_marketplace_payout_daily` | 1.082 | Đối soát doanh thu / payout sàn TMĐT theo ngày |
| `mv_sku_velocity_7d` | 317 | Tốc độ bán từng SKU trong cửa sổ 7 ngày |
| `mv_conversion_funnel_daily` | 54 | Phễu chuyển đổi hằng ngày từ UTM & sự kiện hành vi |
| `mv_customer_cohort_monthly` | 19 | Giữ chân khách hàng theo cohort tháng |
| `mv_inventory_health_daily` | 4 | Chỉ số sức khỏe tồn kho & cảnh báo thiếu hàng |

## 3. Thống kê Mô tả Dữ liệu Trực tiếp (Phục vụ Báo cáo Mục 2.3 — `ECOM430984`)

### 3.1. Phân bố Đơn hàng theo Kênh & Trạng thái (`51.497` đơn · `540` ngày)

| Kênh bán hàng | Số đơn hàng | Tỷ trọng | Trạng thái đơn hàng | Số đơn hàng | Tỷ trọng |
| :--- | ---: | ---: | :--- | ---: | ---: |
| `WEB` | 17.015 | 33,0% | `COMPLETED` | 49.175 | 95,5% |
| `SHOPEE` | 12.661 | 24,6% | `RETURNED` | 1.663 | 3,2% |
| `POS` | 11.499 | 22,3% | `CANCELLED` | 659 | 1,3% |
| `TIKTOK` | 10.322 | 20,0% | **Tổng cộng** | **51.497** | **100,0%** |

### 3.2. Phân bố Sản phẩm theo 8 Danh mục (`300` SPU · `1.684` SKU)

| Danh mục | Số SPU | Danh mục | Số SPU |
| :--- | ---: | :--- | ---: |
| Áo Thun | 50 | Đồ Thể Thao & Active | 35 |
| Đầm & Váy | 45 | Phụ Kiện & Túi | 35 |
| Quần Dài & Jeans | 40 | Áo Khoác Nhẹ | 30 |
| Áo Sơ Mi | 35 | Quần Short | 30 |

### 3.3. Mạng lưới 9 Kho & Chi nhánh (4 Điểm vật lý có tọa độ bản đồ + 5 Kho ảo)

| Mã kho | Tên kho / chi nhánh | Tọa độ (`lat, lng`) | Địa chỉ |
| :--- | :--- | :--- | :--- |
| `HUB-HCM` | Kho Tổng Thủ Đức (Hub) | `10.8411, 106.8099` | Khu Công Nghệ Cao, TP. Thủ Đức, TP. HCM |
| `HCM-Q1` | Chi nhánh Quận 1 | `10.7744, 106.7034` | 68 Nguyễn Huệ, Quận 1, TP. HCM |
| `HCM-TD` | Chi nhánh Thủ Đức (BOPIS) | `10.8506, 106.7654` | 216 Võ Văn Ngân, TP. Thủ Đức, TP. HCM |
| `HN-CG` | Chi nhánh Cầu Giấy | `21.0369, 105.7826` | 241 Xuân Thủy, Cầu Giấy, Hà Nội |
| `IN-TRANSIT` & `*-QUARANTINE` (5 kho ảo) | Kho Luân chuyển & 4 Kho Cách ly hàng lỗi | *(Ảo)* | Phục vụ kiểm toán thất thoát kho & đổi trả |

### 3.4. Kiến trúc Toàn vẹn & Bảo mật Dữ liệu
- **Atomic DB RPCs**: Toàn bộ thao tác giữ chỗ/trừ tồn kho đóng gói trong `reserve_stock_batch_atomic`, `commit_order_reservations_atomic`, `release_reservation_atomic`, `pos_deduct_stock_batch_atomic` để chống âm kho và deadlock.
- **RLS 100% + PDPL 91/2025**: Toàn bộ 35 bảng bật RLS (`REVOKE ALL FROM anon, authenticated`), kết hợp `consent_logs` (11.753 dòng), `anonymize_user_account()` và `audit_events` hash-chain.
