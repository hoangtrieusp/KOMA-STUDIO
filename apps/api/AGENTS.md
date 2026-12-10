# apps/api/AGENTS.md — FastAPI 512 MB Rules

- **Graceful Boot:** `lifespan` must boot cleanly even when `local_artifacts/` has no `.onnx`/`.npz`/`.txt` files (`models_loaded: false` on `/readyz`, `503 MODEL_NOT_LOADED` on `/api/v1/ai/*`).
- **RAM Budget (`< 360 MB` peak):** Never top-level import `onnxruntime`, `lightgbm`, `sklearn`, `numpy`, or `PIL`. Use `asyncpg` only (`statement_cache_size=0` on `:6543`), `--workers 1`, `Semaphore(1)` for ONNX.
- **Contracts & PII:** All enums/money/error envelopes live in `koma_contracts`. Import `normalize_vn_phone` & `compute_phone_hmac` from `koma_contracts.pii`. Never log raw phone/email/tokens.
