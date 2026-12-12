# KOMA STUDIO — Antigravity Workspace Rules

Mọi AI Agent và lập trình viên làm việc trong workspace `TMDT_Thoi_trang` bắt buộc tuân thủ:

1. **Nguồn sự thật duy nhất (SSOT):** Đọc `AGENTS.md` (gốc), `docs/DECISIONS.md` (ADR-01..09), `docs/STATUS.md`, và `docs/TEAM_HANDOFF.md` trước khi sửa kiến trúc hoặc schema.
2. **Scoped Rules theo thư mục:**
   - Backend API: `apps/api/AGENTS.md`
   - Frontend Next.js 16: `apps/web/AGENTS.md`
   - Data Pipeline & Scripts: `scripts/AGENTS.md`
3. **4 Skills chuyên sâu (`.agents/skills/`):**
   - `koma-pg18-tx` — Supabase PostgreSQL 17.12 (`uuidv7()` polyfill), migrations `001..009`, `BIGINT` VND, `COPY FREEZE`, `bi_refresh_state`.
   - `koma-fastapi-512mb` — Render 512 MB RAM, `--workers 1`, cấm top-level ML imports, Graceful Boot.
   - `koma-nextjs16-ryow` — Next.js 16 `cacheComponents: true`, Static CSP, 3-tier `.webp`, self-hosted WASM.
   - `koma-vn2026-compliance` — Luật BVDLCN 91/2025, `PII_HMAC_KEY`, `IP_HMAC_KEY`, NĐ 117/2025, `KOMA-DEMO-15K`.
4. **Danh mục Cấm tuyệt đối:**
   - Cấm tên bảng/cột cũ: `catalog_skus`, `branch_inventory`, `bi_mv_watermarks`, `ai_forecasts`, `ai_anomaly_scores`, `event_logs`, `audit_logs`, `payments`, vector `512d`.
   - Cấm `torch`/`transformers`/`pandas`/`lleaves`/`Local-DIFFI` trong runtime `apps/api`.
   - Cấm tạo `package-lock.json` phụ trong `apps/web/` hoặc dùng `pnpm`/`yarn`.
   - Cấm commit file `.env` thật, file `> 2 MB`, hoặc để tổng repo vượt `25 MB`.
5. **Proof-First:** Mọi thay đổi phải pass `ruff`, `ty`, `pytest`, `contracts:check`, `web:typecheck/lint/build`, và `repo:guard` trước khi commit.
