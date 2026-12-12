## Summary
- Scope: `[SV1-AI/Data/Infra | SV2-Backend | SV3-Frontend]`
- Branch naming: `feat/sv2-<scope>`, `feat/sv3-<scope>`, `fix/sv1-<scope>`

## Mandatory Pre-Merge Checklist
- [ ] `npm run repo:guard` passed (no `.env`, no file > 2 MB, no nested `apps/web/package-lock.json`)
- [ ] If API routes/schemas changed: ran `npm run contracts:gen` and `npm run contracts:check` passed
- [ ] Backend checks passed (`uv run ruff check .`, `uv run ty check apps/api packages/contracts/python`, `uv run pytest`)
- [ ] Frontend checks passed (`npm run web:typecheck`, `npm run web:lint`, `npm run web:build`)
- [ ] No hardcoded secrets, no direct edits to `ml_eval.*` in app code, no raw SQL bypassing atomic inventory RPCs

## If Touching AI / Model 4
- [ ] Temporal split enforced (`train < 2026-07-03`, `val < 2026-09-22`, `test >= 2026-09-22`)
- [ ] Zero post-outcome leakage features (`is_cod`, `status`, `payment_status`, `transfer_discrepancies`, `ml_eval.*`)
- [ ] Reported per-class `PR-AUC` + `hard_negative_legit_spike` false positive rate
