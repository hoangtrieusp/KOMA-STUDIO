# KOMA STUDIO — Omnichannel Fashion AI E-Commerce

> Đồ án cuối kỳ môn **Thương mại Điện tử (`ECOM430984`)** · Repository: `hoangtrieusp/KOMA-STUDIO` · Cập nhật: `2026-12-19`

**KOMA STUDIO** là nền tảng bán lẻ thời trang đa kênh tích hợp AI vận hành trên kiến trúc 5 tầng **$0/tháng**, kết nối liền mạch **Web Storefront**, **Web POS**, **BOPIS tại `HCM-TD`** và **Interactive BI Dashboard** cùng **5 mô hình AI production**.

## 1. Mô hình Kinh doanh & Chuỗi giá trị Cốt lõi (Yêu cầu 1 — `ECOM430984`)

Dự án triển khai mô hình **B2C Omnichannel Fashion Retail + AI-Powered Smart Retail** gồm 4 điểm chạm thống nhất trên cùng một nguồn dữ liệu:

| Thành phần | Nội dung triển khai tại KOMA STUDIO |
| :--- | :--- |
| **Mô hình TMĐT** | B2C Omnichannel Fashion Retail kết hợp AI Smart Retail (Web Storefront + Web POS + BOPIS `HCM-TD`) |
| **Đối tượng người dùng** | Khách hàng mua lẻ, Thu ngân tại quầy (`POS_STAFF`), Quản lý chi nhánh (`STORE_MANAGER`), Quản trị viên (`ADMIN` / `SUPER_ADMIN`), Đối tác Affiliate |
| **Dịch vụ TMĐT tích hợp** | Thanh toán **PayOS VietQR Sandbox** + HMAC Webhook, **Chữ ký số hóa đơn & xuất PDF xác thực** (`receipt_signer.py` + `receipt_pdf.py`), **Bản đồ chi nhánh & BOPIS** (Leaflet/OSM), **5 Mô hình AI** (M1–M5), Email Transactional (Brevo HTTP API) |
| **Kênh Tiếp thị số** | Technical & On-page SEO (`robots.ts`, `sitemap.ts`, Product/Organization/Breadcrumb JSON-LD), Event & UTM Tracking 6 điểm phễu, Voucher/Flash Sale, Chương trình **Affiliate/Referral**, Email Marketing chuẩn PDPL 91/2025 |
| **Bài toán Trực quan hóa** | Interactive BI Dashboard (doanh thu đa kênh, biên lợi nhuận chi nhánh, phễu chuyển đổi UTM, dự báo nhu cầu M2, cảnh báo gian lận XAI M4 & QC sản phẩm M5, giám sát an toàn vận hành) |

### Chuỗi giá trị End-to-End

| Bước | Giai đoạn | Thành phần triển khai chính |
| :--- | :--- | :--- |
| `1` | **Thu hút khách** | SEO JSON-LD, theo dõi tham số UTM (`utm_source/medium/campaign`), liên kết Affiliate (`?ref=...`) |
| `2` | **Tìm kiếm & Gợi ý** | **M1** Visual/Semantic Search, **M3** Hybrid RecSys (S1–S4), **M5** ABSA 6-khía cạnh Review Summary |
| `3` | **Đặt hàng & Khuyến mãi** | Giỏ hàng (`Cart`), mã giảm giá (`Voucher`), chọn Giao hàng hoặc BOPIS trên bản đồ (`Ship/BOPIS Map`) |
| `4` | **Thanh toán & Chứng từ** | PayOS VietQR Sandbox + HMAC Webhook + Chữ ký số hóa đơn (`HMAC-SHA256`) & tải **PDF hóa đơn xác thực** |
| `5` | **Hậu mãi & Phân tích** | Đổi trả tại quầy/online, **M2** Forecast, **M4** Fraud XAI, Interactive BI Dashboard & Giám sát an toàn vận hành |

## 2. Kiến trúc 5 Tầng `$0/tháng`

| Tầng | Nền tảng | Cấu hình & Quy mô đã xác minh |
| :--- | :--- | :--- |
| **Database & Security** | Supabase Free | PostgreSQL `17.12` · `35` bảng (bật **RLS 100%**) · `7` Materialized Views · `51.497` đơn hàng / `540` ngày · `300` sản phẩm / `1.684` biến thể · `11.753` người dùng · `6.706` đánh giá |
| **AI Encoder Service** | Hugging Face Spaces Free | `16 GB RAM` phục vụ **M1** encoder (bảo vệ bằng shared-secret header) |
| **Backend API** | Render Free | FastAPI · `512 MB RAM` · `--workers 1` · `libmimalloc2.0` · bounded LRU rate-limiter |
| **Frontend & BFF** | Vercel Hobby | Next.js `16.5` App Router (`cacheComponents: true`) · Same-Origin BFF `/api/backend/*` |
| **CI/CD & Batch** | GitHub Actions Free | `5` jobs CI bắt buộc + batch ML cron + demo-only `/healthz` keepalive |

## 3. Hệ sinh thái 5 Mô hình AI Production

Toàn bộ **`52` artifacts** với tổng dung lượng **`1,504.84 MB`** được lưu trữ ngoài Git (gitignored) tại `local_artifacts/models/` để giữ repo nhẹ `< 25 MB`. Tính toàn vẹn của mọi file mô hình được khóa bằng mã băm SHA-256 trong `packages/contracts/artifacts_manifest.json`.

| Mã | Tên mô hình | Nhiệm vụ chính |
| :--- | :--- | :--- |
| **M1** | Retrieval | Tìm kiếm sản phẩm bằng hình ảnh và ngữ nghĩa (Visual/Semantic Search) |
| **M2** | Forecast | Dự báo nhu cầu phân cấp SKU/danh mục hỗ trợ tồn kho & nhập hàng |
| **M3** | RecSys | Gợi ý sản phẩm lai đa bề mặt (S1 Trang chủ, S2 Tương tự, S3 Phối đồ, S4 Trending) |
| **M4** | Fraud XAI | Phát hiện gian lận đơn hàng & thất thoát kho kèm giải thích Saabas XAI |
| **M5** | ABSA/QC | Phân tích cảm xúc đánh giá theo khía cạnh & cảnh báo chất lượng sản phẩm (ST6) |

## 4. Phân công Nhóm, Ánh xạ Rubric & Quản lý Nhánh

| Thành viên | Tài khoản GitHub | Nhánh chính | Phạm vi phụ trách (Rubric `ECOM430984`) | Tài liệu đặc tả |
| :--- | :--- | :--- | :--- | :--- |
| **SV1** | `@hoangtrieusp` | `sv1` | **Nhóm C**: Data, AI, Infra & Interactive Dashboard | [`docs/SPEC_SV1_AI_INFRA.md`](docs/SPEC_SV1_AI_INFRA.md) |
| **SV2** | `@fat95` / `@PViii-206` | `sv2` | **Nhóm A**: Backend, Services (PayOS QR, Map, PDF/Chữ ký số) & Security | [`docs/SPEC_SV2_BACKEND.md`](docs/SPEC_SV2_BACKEND.md) |
| **SV3** | `@PViii-206` / `@fat95` | `sv3` | **Nhóm B**: Frontend Storefront/POS/Admin & Digital Marketing (SEO, UTM, Affiliate) | [`docs/SPEC_SV3_FRONTEND.md`](docs/SPEC_SV3_FRONTEND.md) |

## 5. Khởi chạy Nhanh Local (Zero-Docker)

Yêu cầu môi trường: **Git**, **Node.js `22` LTS** (`>= 20.18 < 25`) và **`uv`** (không cần cài Docker).

> **Lưu ý quan trọng về Database:** Cả nhóm dùng chung **1 database Supabase live duy nhất (`koma-studio`)** thông qua file `.env`. Không tự tạo Supabase mới và không chạy lại toàn bộ migration trừ khi chủ động thêm file migration mới.

### Bước 1: Clone repository & chuyển sang nhánh vai trò
```bash
git clone https://github.com/hoangtrieusp/KOMA-STUDIO.git
cd KOMA-STUDIO
git checkout sv1   # hoặc sv2 | sv3
```

### Bước 2: Cài đặt môi trường & kích hoạt Git Hooks tự động
```bash
npm run setup:local
```
*(Lệnh này tự cài dependencies Python/Node, đồng bộ `zxing_reader.wasm` và tự kích hoạt `.githooks/` kiểm tra Conventional Commits, chặn rò rỉ `.env` và chặn commit trực tiếp lên `main`.)*

### Bước 3: Dán file biến môi trường `.env` do nhóm chia sẻ riêng
- `apps/api/.env` (bắt buộc cho Backend FastAPI)
- `apps/web/.env.local` (bắt buộc cho Frontend Next.js)
- `.env` hoặc `scripts/.env` (chỉ cần khi chạy migration/script dữ liệu)

### Bước 4: Kiểm tra môi trường, tải 5 model AI & chạy Pre-PR Gate
```bash
npm run preflight
npm run models:fetch:hf      # hoặc: npm run models:fetch:local (máy SV1)
npm run guard:all
```

### Bước 5: Tạo nhánh tính năng chuẩn & khởi chạy dev server
```bash
# Tạo nhánh mới chuẩn tên từ origin/main
npm run git:branch -- sv2 feat auth-login

# Terminal 1 — Backend API (FastAPI, cổng 8000)
uv run --package koma-api uvicorn app.main:app --app-dir apps/api --reload --port 8000

# Terminal 2 — Frontend Web (Next.js, cổng 3000)
npm --workspace=apps/web run dev
```

## 6. Bảng Lệnh Thường Dùng

| Mục đích | Lệnh |
| :--- | :--- |
| Kích hoạt Git hooks & template commit | `npm run git:install-hooks` |
| Tạo nhánh tính năng chuẩn từ `origin/main` | `npm run git:branch -- <sv1\|sv2\|sv3> <type> <slug>` |
| Kiểm tra môi trường toàn repo | `npm run preflight` |
| Đồng bộ & xác thực 52 artifacts AI (SHA-256) | `npm run models:fetch:hf` / `npm run models:verify` |
| Sinh & kiểm tra Contract OpenAPI -> TS | `npm run contracts:gen` / `npm run contracts:check` |
| Chạy toàn bộ cổng kiểm duyệt trước PR | `npm run guard:all` |
| Kiểm tra kích thước repo & chống lộ bí mật | `npm run repo:guard` |

## 7. Bản đồ Tài liệu Dự án (`docs/`)

| Tài liệu | Nội dung chính |
| :--- | :--- |
| [`docs/TEAM_HANDOFF.md`](docs/TEAM_HANDOFF.md) | Phân công sở hữu file, luật bất khả xâm phạm và lệnh hằng ngày cho nhóm |
| [`docs/ERD.md`](docs/ERD.md) | Sơ đồ thực thể liên kết (ERD 35 bảng, 54 khóa ngoại, 7 MVs) & thống kê mô tả dữ liệu |
| [`docs/GIT_WORKFLOW.md`](docs/GIT_WORKFLOW.md) | Quy tắc Git, Conventional Commits, hooks tự động và xử lý conflict |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Hướng dẫn triển khai 5 tầng `$0/tháng` (Supabase, HF Spaces, Render, Vercel, CI) |
| [`docs/SPEC_SV1_AI_INFRA.md`](docs/SPEC_SV1_AI_INFRA.md) | Đặc tả Nhóm C: AI, Data, Infra & Interactive Dashboard |
| [`docs/SPEC_SV2_BACKEND.md`](docs/SPEC_SV2_BACKEND.md) | Đặc tả Nhóm A: Backend 8 modules, PayOS QR, Bản đồ, PDF Chữ ký số & Security |
| [`docs/SPEC_SV3_FRONTEND.md`](docs/SPEC_SV3_FRONTEND.md) | Đặc tả Nhóm B: Storefront, Web POS, Admin UI, SEO, UTM Tracking & Affiliate |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Nhật ký các quyết định kiến trúc (ADR) |
| [`docs/STATUS.md`](docs/STATUS.md) | Trạng thái dự án và các cổng kiểm duyệt |
| [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) | Sổ tay xử lý lỗi thường gặp khi cài đặt và vận hành |
