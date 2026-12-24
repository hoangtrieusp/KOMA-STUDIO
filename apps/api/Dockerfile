FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS builder
WORKDIR /app
COPY pyproject.toml uv.lock ./
COPY packages/contracts/python ./packages/contracts/python
COPY packages/contracts/artifacts_manifest.json ./packages/contracts/artifacts_manifest.json
COPY apps/api/pyproject.toml ./apps/api/pyproject.toml
RUN uv sync --frozen --no-dev --no-install-project --package koma-api
COPY apps/api/app ./apps/api/app
COPY scripts/fetch_models.py ./scripts/fetch_models.py
RUN uv sync --frozen --no-dev --package koma-api \
    && uv run --no-sync python scripts/fetch_models.py --from-hf --models m3 m4 m5 --artifacts-dir /app/local_artifacts --manifest /app/packages/contracts/artifacts_manifest.json

FROM python:3.12-slim-bookworm AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    libmimalloc2.0 libgomp1 ca-certificates \
    && ln -s "/usr/lib/$(uname -m)-linux-gnu/libmimalloc.so.2" /usr/lib/libmimalloc.so.2 \
    && rm -rf /var/lib/apt/lists/* \
    && adduser --disabled-password --gecos "" --uid 10001 appuser
COPY --from=builder --chown=appuser:appuser /app/.venv /app/.venv
COPY --from=builder --chown=appuser:appuser /app/packages/contracts/python /app/packages/contracts/python
COPY --from=builder --chown=appuser:appuser /app/packages/contracts/artifacts_manifest.json /app/packages/contracts/artifacts_manifest.json
COPY --from=builder --chown=appuser:appuser /app/apps/api/app /app/apps/api/app
COPY --from=builder --chown=appuser:appuser /app/local_artifacts /app/local_artifacts
ENV PATH="/app/.venv/bin:$PATH" \
    LD_PRELOAD=/usr/lib/libmimalloc.so.2 \
    PYTHONMALLOC=malloc \
    MIMALLOC_PURGE_DELAY=100 \
    MIMALLOC_ALLOW_THP=0 \
    MIMALLOC_ARENA_EAGER_COMMIT=0 \
    MALLOC_ARENA_MAX=2 \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8000
WORKDIR /app/apps/api
USER appuser
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --proxy-headers --forwarded-allow-ips='*' --limit-concurrency 64 --timeout-keep-alive 5"]
