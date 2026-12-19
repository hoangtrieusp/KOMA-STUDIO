# SPEC SV2 — Backend, Services, Security, POS & Omnichannel Checkout (`apps/api`)

> **Ánh xạ Rubric đồ án**: Đảm nhận trọn vẹn **Nhóm A (Backend & Services & Security)** — API hệ thống, cổng thanh toán QR, dịch vụ TMĐT (bản đồ chi nhánh, chữ ký số hóa đơn, email transactional), bảo mật & phân quyền.

## 1. Phạm vi sở hữu
- **Thư mục sở hữu**: `apps/api/app/modules/{auth,catalog,inventory,orders,payments,pos,reviews_cms,admin_ops}/**`, `apps/api/tests/**`.
- **Không tự ý sửa**: `scripts/data_pipeline/**`, `supabase/migrations/**`, `apps/web/**`, `apps/api/app/core/**` (liên hệ SV1 nếu cần bổ sung helper core hoặc migration).
- **Contract-First bắt buộc**: Sau mỗi lần thêm/sửa endpoint hoặc Pydantic schema, chạy `npm run contracts:gen` và commit cả `packages/contracts/openapi.json` + `packages/contracts/src/api-types.ts` trong cùng PR để SV3 tiêu thụ ngay.

## 2. 7 Luật Nghiệp vụ & Bảo mật Bất khả xâm phạm (Bị khóa bởi `test_business_invariants_guard.py`)
Mọi PR vi phạm một trong 7 luật sau sẽ **FAIL CI ngay lập tức**:
1. **Cấm import ML nặng top-level**: Không import `torch`, `transformers`, `pandas`, `scikit-learn`, `lightgbm`, `lleaves`, `Local-DIFFI` trong `apps/api/app/**` (trần RAM Render Free `512 MB`).
2. **Cấm sửa tồn kho trực tiếp**: Tuyệt đối không chạy `UPDATE inventory_balances` hay sửa `stock_ledger` bằng SQL tay. Bắt buộc gọi atomic DB RPCs: `reserve_stock_batch_atomic`, `commit_order_reservations_atomic`, `release_reservation_atomic`, `pos_deduct_stock_batch_atomic`.
3. **Tiền tệ `BIGINT` VND nguyên**: Mọi trường `*_vnd` bắt buộc kiểu `int` (Python). Cấm `float` hoặc `Decimal`.
4. **Chuẩn hóa lỗi `ErrorEnvelope`**: Bắt buộc gọi `raise_api_error(...)` từ `app.core.deps`. Cấm `raise HTTPException(...)` thô.
5. **Cấm hardcode `2000` VND cho payOS demo**: Mọi đơn test/demo payOS dùng mã SKU thật `KOMA-DEMO-15K` (`15000` VND).
6. **Khóa phạm vi chi nhánh (`enforce_branch_scope`)**: Mọi endpoint ghi ở `pos` hoặc `inventory` nhận `warehouse_id`/`branch_id` bắt buộc dùng `enforce_branch_scope`. Tuyệt đối không tin `warehouse_id` từ client body cho role `POS_STAFF` / `STORE_MANAGER`.
7. **Auth & RBAC bắt buộc**: Mọi route bảo vệ bắt buộc khai báo `get_current_user` hoặc `require_roles(...)` từ `app.core.deps`.

## 3. Dịch vụ TMĐT & Bảo mật Bắt buộc (Rubric A — Services & Security)
- **Cổng thanh toán QR (`payments`)**: Tích hợp payOS tạo mã VietQR (`POST /api/v1/payments/payos/create-link`), xác thực chữ ký HMAC webhook (`POST /api/v1/payments/payos/webhook`), idempotent trên `payment_ledger`, tự động chốt tồn qua `commit_order_reservations_atomic`.
- **Chữ ký số hóa đơn & Chứng từ PDF (`app.core.receipt_signer`, `app.core.receipt_pdf`)**: Khi đơn hoàn tất thanh toán (Web/POS/BOPIS), gọi `sign_order_receipt(...)` lưu vào `orders.receipt_signature` (Migration `011`), cung cấp `GET /api/v1/orders/{id}/receipt-verify` gọi `verify_order_receipt(...)`, và cung cấp `GET /api/v1/orders/{id}/receipt.pdf` gọi `render_receipt_pdf(...)` (`Content-Type: application/pdf`) xuất hóa đơn điện tử PDF kèm chữ ký số HMAC-SHA256 & mã xác thực.
- **Dịch vụ Bản đồ chi nhánh & BOPIS (`catalog`)**: Cung cấp `GET /api/v1/catalog/stores` trả danh sách `HUB-HCM`, `HCM-Q1`, `HCM-TD` (hỗ trợ BOPIS), `HN-CG` kèm `address`, `latitude`, `longitude`, `opening_hours` (đã seed ở Migration `011`) và tính khoảng cách Haversine khi truyền `lat`/`lng`.
- **Email Transactional & Marketing (`orders` / `reviews_cms`)**: Dùng HTTP API miễn phí (Brevo HTTP API hoặc webhook) — **tuyệt đối không dùng** Resend Free hay SMTP cổng `25/465/587` (bị chặn trên Render Free).
- **Bảo mật & Phân quyền (Security)**: JWT Access/Refresh + bảng `refresh_tokens` + `token_version` revoke; ẩn danh tài khoản chuẩn Luật BVDLCN 91/2025 (`anonymize_user_account()` + `koma_contracts.pii` HMAC); ghi nhật ký hash-chain `audit_events`; RLS chặn toàn bộ truy cập `anon`/`authenticated` trực tiếp vào DB.

## 4. Đặc tả Endpoint 8 Module Backend

| Module | Prefix | Endpoint cốt lõi cần triển khai | Ghi chú nghiệp vụ, Services & Security |
| :--- | :--- | :--- | :--- |
| **`auth`** | `/api/v1/auth` | `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`, `POST /anonymize` | JWT + `refresh_tokens` + `token_version`; `POST /anonymize` gọi RPC `anonymize_user_account()` (Luật 91/2025). |
| **`catalog`** | `/api/v1/catalog` | `GET /products`, `GET /products/{slug}`, `GET /categories`, `GET /variants/{ean13}`, `GET /stores` | `pg_trgm`/`unaccent` VN search; trả `image_key` (3 tier `.webp`); `/stores` trả tọa độ bản đồ chi nhánh & BOPIS. |
| **`inventory`** | `/api/v1/inventory` | `GET /balances`, `POST /transfers`, `POST /transfers/{id}/dispatch`, `POST /transfers/{id}/receive`, `POST /adjustments` | `require_roles` + `enforce_branch_scope`; luân chuyển qua kho ảo `IN-TRANSIT` / `*-QUARANTINE`. |
| **`orders`** | `/api/v1/orders` | `GET /cart`, `PUT /cart/items`, `POST /checkout`, `GET /orders`, `GET /orders/{id}`, `GET /orders/{id}/receipt-verify`, `POST /orders/{id}/cancel`, `POST /orders/{id}/return` | Validate voucher (`voucher_redemptions`), gắn `utm_*` & `ref_code` (Affiliate), gọi `reserve_stock_batch_atomic`, hỗ trợ Ship & BOPIS `HCM-TD`, ký số hóa đơn bằng `sign_order_receipt`. |
| **`payments`** | `/api/v1/payments` | `POST /payos/create-link`, `POST /payos/webhook`, `GET /orders/{id}/status` | HMAC webhook payOS + `payment_ledger` idempotency + `commit_order_reservations_atomic` + COD/POS QR. |
| **`pos`** | `/api/v1/pos` | `GET /scan/{barcode}` (EAN-13 `893`), `POST /orders`, `POST /orders/{id}/exchange`, `GET /shift-summary` | `require_roles` + `enforce_branch_scope`; `pos_deduct_stock_batch_atomic`; ký số hóa đơn quầy + đổi trả. |
| **`reviews_cms`** | `/api/v1/reviews-cms` | `GET /products/{id}/reviews`, `POST /products/{id}/reviews`, `GET /products/{id}/aspect-summary`, `POST /events`, `GET /affiliates/me` | `POST /events` nhận sự kiện tracking + UTM/ref ghi `user_events` (nuôi Funnel & M3); quản lý mã giới thiệu `affiliate_partners` & `affiliate_attributions`. |
| **`admin_ops`** | `/api/v1/admin` | `GET /anomaly-alerts`, `PATCH /anomaly-alerts/{id}/triage`, `GET /qc-alerts`, `GET /audit-events`, `POST /vouchers`, `POST /affiliates` | Triage gian lận M4, cảnh báo QC M5 (ST6), tra cứu `audit_events` phân trang, tạo mã khuyến mãi & đối tác Affiliate. |

## 5. Lộ trình PR đề xuất & DoD (SV2)
- **PR-1 (`auth` + `catalog`)**: Auth/RBAC/PDPL anonymize + Catalog VN search + `/stores` map API + pytest.
- **PR-2 (`orders` + `inventory`)**: Cart + Checkout (UTM/Affiliate + Ship/BOPIS + voucher + atomic reserve) + receipt signature + transfers.
- **PR-3 (`payments`)**: payOS QR (`KOMA-DEMO-15K`) + HMAC webhook + commit reservation + refund ledger.
- **PR-4 (`pos`)**: POS scan + `pos_deduct_stock_batch_atomic` + đổi trả quầy + branch scope tests.
- **PR-5 (`reviews_cms` + `admin_ops`)**: Tracking `/events` + Affiliate + Verified reviews/ABSA + Fraud triage + Audit logs.
- **DoD**: Chạy `npm run contracts:gen` (khi đổi route/schema) + `npm run guard:all` xanh 100%.
