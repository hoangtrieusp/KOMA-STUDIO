---
name: koma-fastapi-512mb
description: FastAPI 512 MB RAM optimization, Graceful Boot, and AI serving rules on Render Free.
---
SSOT Reference: `docs/DECISIONS.md#ADR-05`.
Forbidden Legacy Names: `ai_forecasts`, `ai_anomaly_scores`, `512d`, `payments`, `audit_logs`.

- Keep peak RAM `< 360 MB`: `--workers 1`, `asyncpg` (`statement_cache_size=0` on `:6543`), `libmimalloc2.0`, `PYTHONMALLOC=malloc`.
- Lazy-import `onnxruntime`, `lightgbm`, `sklearn`, `numpy`, `PIL` only inside model loader.
- Model 1 (`768d` ONNX INT8) uses `Semaphore(1)` + `enable_cpu_mem_arena=False`; Model 2/3 use `lightgbm.Booster(num_threads=1)` (`np.float32`, no Pandas); Model 4 reads/writes `ai_insights` (`insight_type`, `is_latest`).
- Reconcile payOS webhooks against `payment_attempts.payos_order_code` (`BIGINT`) and append to `payment_ledger` inside 1 transaction.
