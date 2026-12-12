---
description: Chạy toàn bộ cổng kiểm tra Phase 0 (Python, Contracts, Next.js 16, Repo Guard)
---

1. Kiểm tra Python lint, type-check và unit tests:
```powershell
uv run ruff check .
uv run ty check apps/api packages/contracts/python
uv run pytest apps/api/tests tests/test_statistical_fidelity.py tests/test_ai_data_integrity.py -v
```

2. Kiểm tra đồng bộ Contract OpenAPI -> TypeScript (4 gates):
```powershell
npm run contracts:check
```

3. Kiểm tra Frontend Next.js 16 + WASM:
```powershell
npm run web:typecheck
npm run web:lint
npm run web:build
```

4. Kiểm tra Repo Guard 2 lớp (dung lượng, bí mật, lịch sử Git):
```powershell
npm run repo:guard
```
