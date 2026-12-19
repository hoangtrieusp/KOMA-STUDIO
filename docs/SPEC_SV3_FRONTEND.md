# SPEC SV3 — Frontend Storefront, Web POS, Admin UI & Digital Marketing (`apps/web`)

> **Ánh xạ Rubric đồ án**: Đảm nhận trọn vẹn **Nhóm B (Frontend & Digital Marketing)** — UI/UX đa kênh, SEO kỹ thuật, hệ thống tracking sự kiện & UTM, công cụ khuyến mãi / Email / Affiliate.

## 1. Phạm vi sở hữu & Ngăn xếp khóa cứng
- **Thư mục sở hữu**: `apps/web/src/app/**`, `apps/web/src/components/**`, `apps/web/src/lib/**`, `apps/web/public/**` (phối hợp với SV1 tại `/admin/analytics`).
- **Không sửa**: `apps/api/**`, `scripts/**`, `packages/contracts/openapi.json` (chỉ import type sinh tự động từ `packages/contracts/src/api-types.ts`).
- **Stack**: Next.js `16.5` (App Router, `cacheComponents: true`), React `19`, Tailwind CSS `v4`, `zxing-wasm` (`2.1.0`, self-host `/wasm/zxing_reader.wasm`), Same-Origin BFF `/api/backend/*`.

## 2. 7 Luật Frontend & SEO Bất khả xâm phạm (Bị khóa bởi `scripts/check_web_invariants.mjs`)
Chạy `npm run web:guard` (đã gắn vào CI `web-lint-build` và `npm run guard:all`):
1. **Cấm `export const dynamic` / `revalidate` cũ**: Bọc mọi route đọc `cookies()`/`headers()` (`/admin`, `/pos`, `/checkout`, `/account`) bằng `<Suspense>`.
2. **Cấm import root `zxing-wasm`**: Chỉ import `zxing-wasm/reader` qua `preparePosBarcodeScanner()` (`@/lib/pos-barcode`).
3. **Cấm lộ secret vào client**: Không tham chiếu `ADMIN_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, v.v. trong client code.
4. **Cấm gọi trực tiếp `*.onrender.com` từ browser**: Bắt buộc qua same-origin BFF `/api/backend/*` (`browserApi`).
5. **Tuân thủ PDPL 2026 (Luật BVDLCN 91/2025)**: Mọi checkbox đồng ý dữ liệu cá nhân / đăng ký nhận Email marketing **tuyệt đối không được `defaultChecked={true}` hay `checked={true}` mặc định**.
6. **Bắt buộc có SEO kỹ thuật gốc**: `apps/web/src/app/robots.ts` và `apps/web/src/app/sitemap.ts` (đã dựng sẵn, bị CI kiểm tự động).
7. **Tối ưu ảnh sản phẩm & Egress Supabase**: Dùng `<KomaImage>` + 3-tier `.webp` (`sm` `384x512`, `md` `768x1024`, `lg` `1200x1600`).

## 3. Hệ thống Digital Marketing Bắt buộc (Rubric B)
- **SEO kỹ thuật (`apps/web/src/lib/seo.ts`, `robots.ts`, `sitemap.ts`)**:
  - Dùng `generateMetadata()` cho `/products`, `/products/[slug]` (title, description tiếng Việt chuẩn, canonical URL, OpenGraph/Twitter card với ảnh `md.webp`).
  - Nhúng JSON-LD có sẵn từ `@/lib/seo`: `buildOrganizationJsonLd()` ở layout, `buildProductJsonLd()` + `buildBreadcrumbJsonLd()` ở trang chi tiết SP.
- **Event Tracking & UTM Attribution (`apps/web/src/lib/tracking.ts`)**:
  - Gọi `captureAttributionFromUrl(window.location.search)` khi người dùng vào trang để lưu `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, và `ref_code` (`?ref=...`).
  - Bắn `trackMarketingEvent(...)` qua BFF ở đủ 6 điểm phễu: `page_view`, `product_view`, `click` (banner/gợi ý M3), `add_to_cart`, `begin_checkout`, `purchase` — dữ liệu chảy thẳng vào `user_events` & `mv_conversion_funnel_daily` cho Interactive Dashboard của SV1.
- **Công cụ Khuyến mãi / Email / Affiliate**:
  - Giao diện áp mã giảm giá & flash-sale theo thời gian thực tại `/cart` & `/checkout`, kèm gợi ý mã công khai.
  - Form đăng ký nhận bản tin Email khuyến mãi (checkbox opt-in chuẩn PDPL không tick sẵn) + hiển thị trạng thái xác nhận email đơn hàng.
  - Trang/mục **Affiliate** trong `/account/affiliate` cho phép lấy link giới thiệu (`/?ref=<code_cua_ban>&utm_source=affiliate`), sao chép 1 chạm và xem thống kê lượt đơn/hoa hồng `BIGINT` VND.
- **Bản đồ chi nhánh & BOPIS**: Hiển thị bản đồ vị trí 3 cửa hàng (`HCM-Q1`, `HCM-TD` hỗ trợ BOPIS, `HN-CG`) bằng Leaflet/OpenStreetMap miễn phí (không tốn phí Google Maps API) kết nối `GET /api/v1/catalog/stores`.

## 4. Sơ đồ Route & Tích hợp 5 Mô hình AI (`apps/web/src/app/`)

| Bề mặt | Routes chính | Chức năng cốt lõi | Tích hợp AI & Marketing |
| :--- | :--- | :--- | :--- |
| **Storefront & Marketing** | `/`, `/products`, `/products/[slug]`, `/search`, `/stores`, `/cart`, `/checkout`, `/account`, `/account/affiliate` | Editorial thời trang, lọc danh mục/size/màu, bản đồ cửa hàng + BOPIS `HCM-TD`, thanh toán payOS QR/COD, xác thực chữ ký số hóa đơn, lấy link Affiliate & nút ẩn danh PDPL. | **M1** (tìm ảnh & ngữ nghĩa), **M3** (gợi ý S1–S4), **M5** (tóm tắt 6 khía cạnh ABSA), **SEO JSON-LD** + **Event/UTM Tracking**. |
| **Web POS** | `/pos` (bọc `<Suspense>`) | Quét mã vạch EAN-13 (`893`) qua `preparePosBarcodeScanner`, giỏ quầy nhanh, áp voucher, thanh toán tiền mặt/QR, in hóa đơn có chữ ký số & đổi trả. | Tự khóa theo chi nhánh; cảnh báo mềm nếu **M4** gắn cờ giảm giá bất thường. |
| **Admin UI** | `/admin`, `/admin/inventory`, `/admin/orders`, `/admin/fraud`, `/admin/qc`, `/admin/marketing` (bọc `<Suspense>`) | Quản lý tồn kho/luân chuyển, duyệt cảnh báo gian lận **M4** (Saabas XAI), xử lý QC **M5 (ST6)**, tạo voucher & quản lý đối tác Affiliate. (Phối hợp `/admin/analytics` với SV1). | Chỉ role `ADMIN`/`STORE_MANAGER`; hiển thị XAI trực quan. |

## 5. Lộ trình PR đề xuất & DoD (SV3)
- **PR-1 (Design System, SEO & Tracking)**: Layout Storefront + `formatVnd` + `Organization` JSON-LD + `captureAttributionFromUrl` + trang chủ `/`.
- **PR-2 (Catalog, PDP, M1 Search & Store Map)**: `/products`, `/products/[slug]` (Product JSON-LD, ABSA M5, M3 S2), tìm ảnh M1, bản đồ `/stores`.
- **PR-3 (Cart, Checkout, Email Opt-in & Affiliate)**: `/cart`, `/checkout` (BOPIS, payOS QR, PDPL unchecked, gửi `utm_*`/`ref_code`), `/account/affiliate`, nút kiểm tra chữ ký số và nút **"Tải hóa đơn PDF có chữ ký số"** gọi qua Same-Origin BFF `/api/backend/api/v1/orders/{id}/receipt.pdf`.
- **PR-4 (Web POS)**: `/pos` với `preparePosBarcodeScanner()`, đổi/trả hàng tại quầy.
- **PR-5 (Admin Ops & Marketing UI)**: `/admin/fraud`, `/admin/qc`, `/admin/inventory`, `/admin/marketing` (voucher/affiliate).
- **DoD**: `npm run guard:all` xanh 100%, responsive Mobile (`375px`) & Desktop (`1440px`), 0 hydration/console error.
