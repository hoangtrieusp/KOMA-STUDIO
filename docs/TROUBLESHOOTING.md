# KOMA STUDIO — Sổ tay Lỗi sai & Bẫy Kỹ thuật (Troubleshooting)

Tổng hợp các lỗi thực tế đã gặp trên Windows/Monorepo/Free-Tier và cách xử lý chuẩn để cả nhóm không dẫm lại.

## 1. Lỗi `ERR_PACKAGE_PATH_NOT_EXPORTED` khi copy `zxing_reader.wasm`
- **Triệu chứng:** `node scripts/dev-ops.mjs sync-wasm` báo lỗi không resolve được `zxing-wasm/package.json` hoặc `./dist/reader/zxing_reader.wasm`.
- **Nguyên nhân:** `zxing-wasm` khóa trường `"exports"` trong `package.json` (chỉ export `"./reader"`).
- **Cách xử lý (đã vá):** `scripts/dev-ops.mjs` trỏ trực tiếp vào `node_modules/zxing-wasm/dist/reader/zxing_reader.wasm` và fallback qua `req.resolve("zxing-wasm/reader")`.

## 2. Lỗi `Cannot find module 'next/dist/compiled/babel/eslint-parser'` khi chạy `eslint`
- **Triệu chứng:** `npm --workspace=apps/web run lint` báo không tìm thấy module của `next`.
- **Nguyên nhân:** Trong `npm workspaces`, `eslint-config-next` bị hoist lên `node_modules/` ở root, còn `next` nằm trong `apps/web/node_modules/`.
- **Cách xử lý (đã vá):** `apps/web/eslint.config.mjs` bổ sung `apps/web/node_modules` vào `NODE_PATH` trước khi nạp `eslint-config-next`.

## 3. Lỗi `ty check` với `os.sysconf` trên Windows
- **Triệu chứng:** `ty` báo `os.sysconf` không tồn tại trên Windows.
- **Cách xử lý (đã vá):** Dùng `getattr(os, "sysconf", lambda _: 4096)("SC_PAGE_SIZE")` trong `apps/api/app/main.py` kèm guard `Path("/proc/self/statm").exists()`.

## 4. Lỗi `onnxruntime-gpu` không có wheel cho macOS ARM64 khi `uv lock`
- **Triệu chứng:** `uv sync` thất bại khi resolve đa nền tảng (`aarch64-apple-darwin`).
- **Cách xử lý (đã vá):** Gắn marker `onnxruntime-gpu; sys_platform != 'darwin'` trong `pyproject.toml`.

## 5. Cảnh báo `EBADENGINE` trên Node `v20.18.0`
- **Triệu chứng:** `npm install` cảnh báo `eslint-visitor-keys@5.0.1` ưu tiên `^20.19.0 || ^22.13.0`.
- **Khuyến nghị:** Build vẫn chạy bình thường, nhưng nên nâng Node lên **22 LTS** (`winget upgrade OpenJS.NodeJS.LTS`) để khớp với CI và Vercel.

## 6. Bẫy Supabase IPv6 & `asyncpg` Prepared Statements
- **Cấm** dùng direct host `db.<project-ref>.supabase.co:5432` (IPv6-only, sẽ timeout trên Render/mạng nội địa).
- **Bắt buộc** dùng **Supavisor IPv4** (`aws-0-<region>.pooler.supabase.com`):
  - Cổng `:5432` (Session Mode) cho `scripts/` (migration & `COPY FREEZE`).
  - Cổng `:6543` (Transaction Mode) kèm `statement_cache_size=0` cho `apps/api` (`asyncpg`).

## 7. Bẫy `.env` bị đẩy lên Git & CRLF trên Windows
- **Tuyệt đối không** `git add -f` các file `.env` thật (`.gitignore` và `repo-guard` chặn cứng).
- Luôn giữ `.gitattributes` ép `eol=lf` để tránh diff ảo giữa Windows và Linux CI.
