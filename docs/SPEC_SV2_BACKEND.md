# SPEC SV2 — Backend, POS & Omnichannel Checkout (`apps/api`)

## 1. Phạm vi sở hữu
- **Thư mục sở hữu**: `apps/api/app/modules/{auth,catalog,inventory,orders,payments,pos,reviews_cms,admin_ops}/**`, `apps/api/tests/**`.
- **Không tự ý sửa**: `scripts/data_pipeline/**`, `supabase/migrations/**`, `apps/web/**`, `apps/api/app/core/**` (liên hệ SV1 nếu cần bổ sung helper core hoặc migration).
- **Contract-First bắt buộc**: Sau mỗi lần thêm/sửa endpoint hoặc Pydantic schema, chạy `npm run contracts:gen` và commit cả `packages/contracts/openapi.json` + `packages/contracts/src/api-types.ts` trong cùng PR để SV3 tiêu thụ ngay.

## 2. 7 Luật Nghiệp vụ Bất khả xâm phạm (Bị khóa bởi `test_business_invariants_guard.py`)
Mọi PR vi phạm một trong 7 luật sau sẽ **FAIL CI ngay lập tức**:
1. **Cấm import ML nặng top-level**: Không import `torch`, `transformers`, `pandas`, `scikit-learn`, `lightgbm`, `lleaves`, `Local-DIFFI` trong `apps/api/app/**` (trần RAM Render Free `512 MB`).
2. **Cấm sửa tồn kho trực tiếp**: Tuyệt đối không chạy `UPDATE inventory_balances` hay sửa `stock_ledger` bằng SQL tay. Bắt buộc gọi atomic DB RPCs:
   - `reserve_stock_batch_atomic` (giữ hàng có `expires_at`, lock order `(variant_id, warehouse_id)` chống deadlock)
   - `commit_order_reservations_atomic` (chốt trừ tồn khi thanh toán/xác nhận đơn)
   - `release_reservation_atomic` (nhả tồn khi hủy đơn/hết hạn)
   - `pos_deduct_stock_batch_atomic` (trừ tồn trực tiếp tại quầy POS, idempotent theo `idempotency_key`)
3. **Tiền tệ `BIGINT` VND nguyên**: Mọi trường `*_vnd` (giá, tổng đơn, giảm giá, hoàn tiền, phí sàn, thuế khấu trừ) bắt buộc kiểu `int` (Python). Cấm `float` hoặc `Decimal`.
4. **Chuẩn hóa lỗi `ErrorEnvelope`**: Bắt buộc gọi `raise_api_error(status_code, code, message, details=...)` từ `app.core.errors`. Cấm `raise HTTPException(...)` thô.
5. **Cấm hardcode `2000` VND cho payOS demo**: Mọi đơn test/demo payOS phải dùng mã SKU thật `KOMA-DEMO-15K` (`15000` VND).
6. **Khóa phạm vi chi nhánh (`enforce_branch_scope`)**: Mọi endpoint ghi ở `pos` hoặc `inventory` nhận `warehouse_id`/`branch_id` bắt buộc dùng `enforce_branch_scope` từ `app.core.deps`. Tuyệt đối không tin `warehouse_id` từ client body cho role `POS_STAFF` / `STORE_MANAGER`.
7. **Auth & RBAC bắt buộc**: Mọi route không thuộc danh sách public (`/healthz`, `/readyz`, `/ping`, `/auth/login`, `/auth/register`, `/auth/refresh`, `/catalog/**` GET, `/payments/payos/webhook`) bắt buộc khai báo dependency `get_current_user` hoặc `require_roles(...)` từ `app.core.deps`.

## 3. Đặc tả Endpoint 8 Module Backend

| Module | Prefix | Endpoint cốt lõi cần triển khai | Ghi chú nghiệp vụ & DB |
| :--- | :--- | :--- | :--- |
| **`auth`** | `/api/v1/auth` | `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`, `POST /anonymize` | Access/Refresh JWT lưu bảng `refresh_tokens`, `token_version` revoke; `POST /anonymize` gọi RPC `anonymize_user_account()` (Luật BVDLCN 91/2025), hash PII qua `koma_contracts.pii`. |
| **`catalog`** | `/api/v1/catalog` | `GET /products` (filter, sort, `pg_trgm`/`unaccent` VN search), `GET /products/{slug}`, `GET /categories`, `GET /variants/{ean13}` | Trả `image_key` (không trả full URL hardcoded); tồn kho khả dụng tổng hợp theo kho (`available = on_hand - reserved`). |
| **`inventory`** | `/api/v1/inventory` | `GET /balances`, `POST /transfers`, `POST /transfers/{id}/dispatch`, `POST /transfers/{id}/receive`, `POST /adjustments` | Bắt buộc `require_roles` + `enforce_branch_scope`; luân chuyển giữa `HUB-HCM`, `HCM-Q1`, `HCM-TD`, `HN-CG` qua kho ảo `IN-TRANSIT` / `*-QUARANTINE`. |
| **`orders`** | `/api/v1/orders` | `GET /cart`, `PUT /cart/items`, `POST /checkout`, `GET /orders`, `GET /orders/{id}`, `POST /orders/{id}/cancel`, `POST /orders/{id}/return` | Checkout: validate voucher (`voucher_redemptions`, chống race), gọi `reserve_stock_batch_atomic`, hỗ trợ Ship-to-Home & BOPIS (`HCM-TD`), trả `Idempotency-Key` an toàn. |
| **`payments`** | `/api/v1/payments` | `POST /payos/create-link`, `POST /payos/webhook`, `GET /orders/{id}/status` | Xác thực chữ ký HMAC webhook payOS, idempotent trên `payment_ledger`, khi paid -> gọi `commit_order_reservations_atomic`; hỗ trợ COD & tiền mặt/QR tại POS. |
| **`pos`** | `/api/v1/pos` | `GET /scan/{barcode}` (EAN-13 `893`), `POST /orders`, `POST /orders/{id}/exchange`, `GET /shift-summary` | Bắt buộc `require_roles("POS_STAFF", "STORE_MANAGER", "ADMIN")` + `enforce_branch_scope`; gọi `pos_deduct_stock_batch_atomic`; hỗ trợ đổi/trả hàng tại quầy (`return_exchange_items`). |
| **`reviews_cms`** | `/api/v1/reviews` | `GET /products/{product_id}/reviews`, `POST /products/{product_id}/reviews`, `GET /products/{product_id}/aspect-summary` | Chỉ cho phép khách đã mua đơn hoàn tất viết đánh giá (`verified_purchase`); đọc tổng hợp 6 khía cạnh ABSA từ `product_aspect_qc_summary`. |
| **`admin_ops`** | `/api/v1/admin` | `GET /anomaly-alerts`, `PATCH /anomaly-alerts/{id}/triage`, `GET /qc-alerts`, `GET /audit-events`, `POST /vouchers` | Triage cảnh báo gian lận Model 4 (`OPEN` -> `CONFIRMED_FRAUD` / `FALSE_POSITIVE`), xem cảnh báo QC Model 5 (ST6), tra cứu `audit_events` phân trang theo `idx_audit_events_created_id_desc`. |

## 4. Lộ trình PR đề xuất (SV2)
- **PR-1 (`auth` + `catalog`)**: JWT auth/refresh/anonymize + Catalog listing/detail/Vietnamese search + EAN-13 lookup + pytest.
- **PR-2 (`orders` + `inventory`)**: Cart + Checkout (Ship & BOPIS) + Voucher redemption + Atomic reserve/release + Inventory transfers + concurrency pytest.
- **PR-3 (`payments`)**: payOS create link (`KOMA-DEMO-15K` verified) + idempotent HMAC webhook + commit reservation + refund/partial refund ledger.
- **PR-4 (`pos`)**: POS barcode scan + quầy thanh toán (`pos_deduct_stock_batch_atomic`) + đổi trả tại quầy + branch scope isolation tests.
- **PR-5 (`reviews_cms` + `admin_ops`)**: Verified reviews + ABSA aspect summary + Fraud triage + Audit log viewer.

## 5. Checklist trước khi mở PR (DoD)
1. Chạy `npm run contracts:gen` (nếu có đổi route/schema) và kiểm `npm run contracts:check`.
2. Chạy `npm run guard:all` — bắt buộc xanh 100% (bao gồm `test_business_invariants_guard.py`, `ruff`, `ty`, `pytest`).
3. Không commit file `.env`, không vượt giới hạn `repo:guard`.
