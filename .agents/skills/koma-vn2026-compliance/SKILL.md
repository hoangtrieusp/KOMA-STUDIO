---
name: koma-vn2026-compliance
description: Vietnam 2026 E-Commerce, AI Transparency, Personal Data Protection, and Tax compliance rules.
---
SSOT Reference: `docs/DECISIONS.md#ADR-05` & `#ADR-06`.
Forbidden Legacy Names: `audit_logs`, `event_logs`, `payments`.

- Law BVDLCN 91/2025: Use `normalize_vn_phone()` + `compute_phone_hmac()` from `koma_contracts.pii` with `PII_HMAC_KEY`.
- `anonymize_user_account(p_user_id)` masks PII on `users` and `orders` shipping snapshot while preserving `consent_logs`, `payment_ledger`, and `audit_events` hash-chain.
- Law 122/2025 & Law AI 134/2025: Disclose AI recommendation criteria in footer policies and label AI outputs from `ai_insights`.
- Marketplace finance: Separate `platform_fee_vnd` (20-25%) and `platform_tax_withheld_vnd` (1.5% NĐ 117/2025). VAT 8%, K80/e-invoice ready (NĐ 254/2026).
