# KOMA STUDIO

Nền tảng thương mại điện tử thời trang đa kênh (Omnichannel Fashion E-Commerce) kết hợp **Web Storefront**, **Web POS**, **BOPIS**, **BI Dashboard** và **5 mô hình AI**.

- **Web Storefront**: `https://koma-studio-gold.vercel.app`
- **Web POS**: `https://koma-studio-gold.vercel.app/pos`
- **Admin & BI Dashboard**: `https://koma-studio-gold.vercel.app/admin`

## Tính năng chính

- **Cửa hàng trực tuyến (Storefront)**: Danh mục, lọc sản phẩm, tìm kiếm ngữ nghĩa & hình ảnh, giỏ hàng, mã giảm giá, thanh toán VietQR / COD, bản đồ cửa hàng & nhận tại quầy (BOPIS), tra cứu đơn và xác thực hoá đơn PDF có chữ ký số (`HMAC-SHA256`).
- **Bán hàng tại quầy (Web POS)**: Quét mã vạch EAN-13 (USB/Camera), tìm & chọn nhanh sản phẩm tồn kho theo chi nhánh, thu tiền (`CASH` / `POS_QR`), in hoá đơn 80mm, đổi/trả tại quầy và tổng hợp ca bán hàng.
- **5 mô hình AI**:
  - **M1 (Retrieval)**: Tìm kiếm sản phẩm bằng hình ảnh và văn bản.
  - **M2 (Forecast)**: Dự báo nhu cầu bán hàng theo SKU/danh mục.
  - **M3 (RecSys)**: Gợi ý sản phẩm cá nhân hoá và phối đồ.
  - **M4 (Fraud XAI)**: Phát hiện gian lận đơn hàng kèm giải thích đặc trưng.
  - **M5 (ABSA / QC)**: Phân tích cảm xúc đánh giá theo khía cạnh và cảnh báo chất lượng.
- **Quản trị & Phân tích (Admin / BI)**: Doanh thu đa kênh (`WEB`, `POS`, `SHOPEE`, `TIKTOK`), biên lợi nhuận chi nhánh, đối soát sàn, phễu chuyển đổi UTM, cohort LTV, tồn kho và quản lý chiến dịch Marketing (SEO, SEM, Voucher, Affiliate, Newsletter).

## Kiến trúc & Công nghệ

| Thành phần | Công nghệ | Triển khai |
| :--- | :--- | :--- |
| **Frontend & BFF** | Next.js 16 (App Router), TypeScript, Tailwind CSS | Vercel |
| **Backend API** | Python 3.12, FastAPI, asyncpg | Render |
| **Database & BI** | PostgreSQL 17, RLS, Materialized Views, `pg_cron` | Supabase |
| **AI Encoder (M1)** | Embedding & Visual Retrieval Service | Hugging Face Spaces |

## Cấu trúc thư mục

- `apps/web`: Ứng dụng Next.js (Storefront, POS, Admin & BI).
- `apps/api`: Backend FastAPI (Catalog, Orders, Payments, POS, Inventory, Analytics BI, AI Inference, Reviews/CMS, Admin Ops).
- `packages/contracts`: OpenAPI schema và TypeScript types dùng chung.
- `supabase/migrations`: Các file migration CSDL, Materialized Views và lịch `pg_cron`.

## Khởi chạy cục bộ

Yêu cầu: **Node.js 22 LTS** và **`uv`**.

```bash
# 1. Cài đặt dependencies
npm run setup:local

# 2. Cấu hình biến môi trường (.env)
# - apps/api/.env
# - apps/web/.env.local

# 3. Khởi chạy Backend (cổng 8000)
uv run --package koma-api uvicorn app.main:app --app-dir apps/api --reload --port 8000

# 4. Khởi chạy Frontend (cổng 3000)
npm --workspace=apps/web run dev
```

## Lệnh kiểm tra nhanh

```bash
npm run contracts:gen   # Sinh lại OpenAPI & TypeScript types
npm run guard:all       # Chạy kiểm tra lint, typecheck và bảo mật
```
