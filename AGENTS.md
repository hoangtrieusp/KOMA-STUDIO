# KOMA STUDIO — Root AI Agent Guide (<= 150 lines)

- **Project:** Omnichannel Fashion AI (`Storefront` + `Web POS` + `Shopee/TikTok`), 1 Hub (`HUB-HCM`) + 3 branches (`HCM-Q1`, `HCM-TD`, `HN-CG`), `114 SP / 418 SKU`, 180 days history.
- **Free-Tier Hard Ceiling (`$0/month`):** Vercel Hobby (`apps/web`) + Render Free `512 MB` (`apps/api`, `--workers 1`) + Supabase Free (`500 MB` PG 18 / `1 GB` Storage).
- **Locked Stack & Invariants:**
  - Currency: `BIGINT` VND (`int` Python, `number` TS). No floats.
  - Vectors: `768d` (`Marqo/marqo-fashionSigLIP` Vision-only ONNX INT8), Partial HNSW `WHERE available > 0`.
  - Forbidden: `lleaves`, `Local-DIFFI`, `torch`/`transformers`/`pandas` in API runtime, Redis/Celery, Resend Free, SMTP `25/465/587`, `2.000 VND` payOS demo (use `KOMA-DEMO-15K` `15.000 VND`), raw IP hash.
  - Encoding: UTF-8 No BOM, LF (`eol=lf`).

## Scoped Rules Navigation
- Data Pipeline & Invariants: `scripts/AGENTS.md`
- FastAPI Backend (512 MB RAM): `apps/api/AGENTS.md`
- Next.js 16 Storefront / POS / Admin: `apps/web/AGENTS.md`
- Architecture Decision Records (SSOT): `docs/DECISIONS.md`
- Gate & Progress Telemetry: `docs/STATUS.md`
