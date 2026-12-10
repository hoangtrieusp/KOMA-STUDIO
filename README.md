# KOMA STUDIO — Omnichannel Fashion AI E-Commerce

Monorepo cho hệ thống thương mại điện tử thời trang đa kênh **KOMA STUDIO** (`ECOM430984`), vận hành 100% Free-Tier (`$0/tháng`): **Vercel Hobby** (`apps/web`) + **Render Free 512 MB** (`apps/api`, `--workers 1`) + **Supabase Free** (PostgreSQL 18, 500 MB DB / 1 GB Storage).

## Tài liệu cốt lõi trong Repo

- **Đặc tả Setup Phase 0:** [`docs/PHASE0_SETUP_MASTER.md`](docs/PHASE0_SETUP_MASTER.md)
- **Quyết định Kiến trúc (ADR-01..08):** [`docs/DECISIONS.md`](docs/DECISIONS.md)
- **Trạng thái & Cổng kiểm duyệt:** [`docs/STATUS.md`](docs/STATUS.md)
- **Sổ tay Lỗi sai & Bẫy kỹ thuật:** [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md)
- **Rules & Skills cho AI IDE (Antigravity):** `AGENTS.md`, `.agent/rules/koma-studio.md`, `.agent/workflows/setup-check.md`, `.agents/skills/koma-*/SKILL.md`

## Khởi tạo nhanh cho thành viên (Zero-Docker)

Yêu cầu cài sẵn: **Git**, **Node.js 22 LTS** (tối thiểu `>= 20.18`), và **`uv`**.

```powershell
git clone <url-repo> TMDT_Thoi_trang
cd TMDT_Thoi_trang
npm run setup:local
```

Sau đó copy 3 file mẫu `.env.example` thành:
1. `scripts/.env`
2. `apps/api/.env`
3. `apps/web/.env.local`

Điền thông tin Supabase (dùng **Supavisor IPv4** `aws-0-<region>.pooler.supabase.com` cổng `:5432` cho Session và `:6543` cho Transaction, **không** dùng `db.<ref>.supabase.co` IPv6), rồi chạy:

```powershell
uv run python scripts/preflight_check.py
npm run db:migrate:pre
npm run db:verify:pre
```

## Các lệnh kiểm tra thường dùng

| Mục đích | Lệnh |
| :--- | :--- |
| Sinh & kiểm tra Contract OpenAPI -> TS | `npm run contracts:gen` / `npm run contracts:check` |
| Lint + Typecheck + Test API | `uv run ruff check apps/api packages/contracts scripts && uv run ty check apps/api && uv run pytest apps/api/tests` |
| Typecheck + Lint + Build Web | `npm run web:typecheck && npm run web:lint && npm run web:build` |
| Kiểm tra Repo Guard 2 lớp | `npm run repo:guard` |
| Chạy API local (Zero-Docker) | `cd apps/api && uv run --package koma-api uvicorn app.main:app --reload --port 8000` |
| Chạy Web local | `npm --workspace=apps/web run dev` |
