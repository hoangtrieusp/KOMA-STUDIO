# SPEC SV3 — Frontend Storefront, Web POS & Admin Dashboard (`apps/web`)

## 1. Phạm vi sở hữu & Ngăn xếp khóa cứng
- **Thư mục sở hữu**: `apps/web/src/app/**`, `apps/web/src/components/**`, `apps/web/src/lib/**`, `apps/web/public/**`.
- **Không sửa**: `apps/api/**`, `scripts/**`, `packages/contracts/openapi.json` (chỉ import type sinh tự động từ `@koma/contracts` / `packages/contracts/src/api-types.ts`).
- **Stack**: Next.js `16.2.5` (App Router, `cacheComponents: true`), React `19`, Tailwind CSS `v4`, `zxing-wasm` (`2.1.0`, self-host tại `/wasm/zxing_reader.wasm`), Same-Origin BFF `/api/backend/*`.

## 2. 6 Luật Frontend Bất khả xâm phạm (Bị khóa bởi `scripts/check_web_invariants.mjs`)
Chạy `npm run web:guard` (đã gắn vào CI `web-lint-build` và `npm run guard:all`):
1. **Cấm `export const dynamic` / `revalidate` cũ**: Next.js 16 bật `cacheComponents: true`; mọi trang đọc `cookies()`/`headers()` (`/admin`, `/pos`, `/checkout`, `/account`) bắt buộc bọc bằng `<Suspense>` và dùng `"use cache"` khi cần cache.
2. **Cấm import root `zxing-wasm`**: Chỉ import `zxing-wasm/reader` thông qua helper `@/lib/pos-barcode` (`preparePosBarcodeScanner()`), tuyệt đối không kéo full bundle hay CDN WASM.
3. **Cấm lộ secret vào client**: Không bao giờ tham chiếu `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `PII_HMAC_KEY`, `IP_HMAC_KEY`, `ADMIN_SECRET`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` trong `apps/web/src/**`.
4. **Cấm gọi trực tiếp `*.onrender.com` từ browser**: Client component bắt buộc gọi qua `browserApi` (same-origin `/api/backend/*` BFF) để cookie phiên hoạt động ổn định, không bị chặn cross-site. Server component dùng `createServerApiClient()`.
5. **Tuân thủ PDPL 2026 (Luật BVDLCN 91/2025)**: Checkbox đồng ý thu thập/xử lý dữ liệu cá nhân ở form Đăng ký & Checkout **tuyệt đối không được `defaultChecked={true}` hay `checked={true}` mặc định** — khách hàng phải chủ động tích chọn.
6. **Tối ưu ảnh sản phẩm & Egress Supabase**: Sử dụng helper chuyển `image_key` -> 3-tier `.webp` (`sm` `384x512` cho grid/card, `md` `768x1024` cho PDP, `lg` `1200x1600` cho zoom) thay vì thẻ `<img>` thô chưa chọn tier để giữ dưới trần `5 GB` Cached Egress.

## 3. Sơ đồ Route & Bề mặt Ứng dụng (`apps/web/src/app/`)

| Bề mặt | Routes chính | Chức năng cốt lõi | Tích hợp AI & Quy tắc UX |
| :--- | :--- | :--- | :--- |
| **Storefront** | `/`, `/products`, `/products/[slug]`, `/search`, `/cart`, `/checkout`, `/account` | Trang chủ editorial thời trang, bộ lọc danh mục/size/màu, chi tiết SP, giỏ hàng, thanh toán (COD / payOS QR / BOPIS nhận tại `HCM-TD`), lịch sử đơn & nút ẩn danh tài khoản (PDPL). | **M1** (tìm kiếm bằng ảnh & ngữ nghĩa tiếng Việt), **M3** (gợi ý S1 trang chủ, S2 trang SP, S3 giỏ hàng, S4 cá nhân hóa), **M5** (tóm tắt điểm 6 khía cạnh Fit/Vải/Đường may/Màu/Đóng gói/Giao hàng trên trang SP). |
| **Web POS** | `/pos` (bọc `<Suspense>`) | Quét mã vạch EAN-13 (`893`) bằng camera (`preparePosBarcodeScanner`) hoặc máy quét USB, giỏ quầy nhanh, áp voucher, thanh toán tiền mặt/QR, in hóa đơn & đổi trả tại quầy. | Tự động khóa theo chi nhánh của `POS_STAFF`/`STORE_MANAGER`; hiển thị cảnh báo mềm nếu **M4** gắn cờ giảm giá bất thường. |
| **Admin & BI** | `/admin`, `/admin/inventory`, `/admin/orders`, `/admin/fraud`, `/admin/forecast`, `/admin/qc` (bọc `<Suspense>`) | KPI doanh thu thuần (đã trừ `PARTIALLY_REFUNDED`), quản lý tồn kho & luân chuyển `HUB-HCM <-> 3 chi nhánh`, duyệt cảnh báo gian lận **M4** (Saabas XAI + nút `Confirmed Fraud` / `False Positive`), biểu đồ dự báo nhu cầu 28 ngày **M2** (`q10/q50/q90`), bảng cảnh báo QC sản phẩm **M5 (ST6)**. | Chỉ role `ADMIN`/`STORE_MANAGER`; hiển thị badge giải thích XAI dễ hiểu cho nhân viên vận hành. |

## 4. Helper dùng chung chuẩn hóa (`apps/web/src/lib/`)
- `formatVnd(amount: number): string` — Format `BIGINT` VND theo `vi-VN` (ví dụ `450.000 ₫`), không làm tròn sai số thập phân.
- `getProductImageUrl(imageKey: string, tier: "sm" | "md" | "lg"): string` — Tạo URL Supabase Storage công khai đúng 3 tier `.webp`.
- `browserApi` & `createServerApiClient()` — Typed client dựa trên `packages/contracts/src/api-types.ts`.
- `preparePosBarcodeScanner()` — Tự khởi tạo `zxing-wasm/reader` trỏ về `/wasm/zxing_reader.wasm`.

## 5. Lộ trình PR đề xuất (SV3)
- **PR-1 (Design System & Shell)**: Layout Storefront + Header/Footer + `formatVnd` + `getProductImageUrl` + trang chủ `/` editorial KOMA STUDIO.
- **PR-2 (Catalog & M1 Search)**: `/products` (filter/sort/VN search) + `/products/[slug]` (chọn màu/size, tồn kho từng chi nhánh, tóm tắt ABSA M5) + modal tìm kiếm bằng ảnh M1.
- **PR-3 (Cart, Checkout & Account)**: `/cart` + `/checkout` (Ship-to-Home / BOPIS `HCM-TD`, payOS QR + COD, checkbox PDPL không tick sẵn) + `/account` (đơn hàng, ẩn danh tài khoản).
- **PR-4 (Web POS)**: `/pos` với `preparePosBarcodeScanner()`, giỏ quầy, tính tiền nhanh, đổi/trả hàng tại quầy.
- **PR-5 (Admin BI & M2/M4/M5 Ops)**: `/admin` KPI + `/admin/forecast` (M2 28 ngày) + `/admin/fraud` (triage M4 + Saabas XAI) + `/admin/qc` (ST6 ABSA M5) + `/admin/inventory`.

## 6. Checklist trước khi mở PR (DoD)
1. Chạy `npm run guard:all` (tối thiểu `npm run web:guard && npm run web:typecheck && npm run web:lint && npm run web:build`).
2. Kiểm tra responsive Mobile (`375px`) & Desktop (`1440px`), không có console error / hydration mismatch.
3. Không sửa tay `packages/contracts/openapi.json`; nếu thiếu API field, tạo issue hoặc báo SV2 chạy `npm run contracts:gen`.
