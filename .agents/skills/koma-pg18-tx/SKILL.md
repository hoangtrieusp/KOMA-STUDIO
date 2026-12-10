---
name: koma-pg18-tx
description: PostgreSQL 18 SSOT transactions, lock ordering, BIGINT VND, and hash-chain rules for KOMA STUDIO.
---
SSOT Reference: `docs/DECISIONS.md#ADR-05` & `supabase/migrations/001_ssot_25_tables.sql`.
Forbidden Legacy Names: `catalog_skus`, `branch_inventory`, `bi_mv_watermarks`, `ai_forecasts`, `ai_anomaly_scores`, `event_logs`, `audit_logs`, `payments`.

- Lock inventory rows in deterministic order: `ORDER BY variant_id ASC, warehouse_id ASC FOR UPDATE`.
- Use `inventory_balances` + append-only `inventory_ledger` (`available GENERATED ALWAYS AS (on_hand - reserved) STORED`).
- Use `uuidv7()`, `BIGINT` VND, `fillfactor=75` on hot tables (`inventory_balances`, `orders`), `payment_attempts` + append-only `payment_ledger`, and `audit_events` hash-chain with `pg_advisory_xact_lock(hashtext('koma_audit_chain'))`.
- Schema-qualify `extensions.vector(768)` and `extensions.digest(...)`; set `search_path = public, extensions` in functions.
