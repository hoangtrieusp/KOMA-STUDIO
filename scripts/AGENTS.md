# scripts/AGENTS.md — Data Pipeline & Invariants Rules (<= 120 lines)

1. **Determinism (`SEED = 42`):** Use `np.random.default_rng(42)` and deterministic `UUIDv7` generation. Never use `uuid.uuid4()` or unseeded `random`.
2. **Money (`BIGINT` VND) & Hamilton Proration:** All prices/fees/taxes are Python `int` -> PG `BIGINT`. Allocate `order_items.voucher_discount_allocated` via Largest Remainder so `SUM == orders.discount_amount` (0 VND drift).
3. **Marketplace Finance (Late-2026):** Platform fee `20-25%` + separate `1.5%` tax withheld (`platform_tax_withheld_vnd`, NĐ 117/2025).
4. **Barcodes (`EAN-13`):** Prefix `893` with valid GS1 Mod-10 check digit, globally unique across **1,684 SKUs** (300 SPUs).
5. **PII Compliance (Law 91/2025):** Import `normalize_vn_phone` & `compute_phone_hmac` from `koma_contracts.pii` with `os.environ["PII_HMAC_KEY"]` and `IP_HMAC_KEY` (Fail-Fast if missing).
6. **Vector & Media:** `768d` `halfvec` embeddings on `product_images.embedding_half` (`733` swatch-linked WebPs / `2,211` tier files).
7. **4 Mandatory Demo Fixtures:** (a) `KOMA-DEMO-15K` (`15000` VND, in stock); (b) 1 SKU with `available = 1` at `HCM-Q1`; (c) >=1 BOPIS order `READY_FOR_PICKUP` at `HCM-TD`; (d) 5-10 products with `0` reviews (SEO `aggregateRating` omission check).
8. **Bulk Load & Gate:** Set `SET LOCAL app.allow_audit_truncate = 'on'` before `TRUNCATE`, load via `psycopg` `COPY`, then pass `18 Data Invariants` (`< 235 MB` DB) + `8 Statistical Fidelity Gates` (temporal PR-AUC without `is_cancel`/`is_cod` leakage).
