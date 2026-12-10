import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from koma_contracts import (
    ErrorCode,
    ErrorDetail,
    ErrorEnvelope,
    FulfillmentMethod,
    KomaSseEvent,
    OrderChannel,
    OrderPaymentStatus,
    OrderStatus,
    PaymentAttemptStatus,
    SignedVndAmount,
    UserRole,
    WarehouseCode,
)
from pydantic import BaseModel, TypeAdapter

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.core.models_registry import ModelRegistry
from app.db.pool import init_pool
from app.modules.router_registry import api_v1_router


class HealthResponse(BaseModel):
    status: str = "ok"
    rss_mb: float | None = None
    cgroup_mb: float | None = None


class ReadyResponse(BaseModel):
    status: str
    db_connected: bool
    schema_ready: bool
    models_loaded: bool
    models: dict[str, str]
    error: str | None = None


def read_memory_mb() -> dict[str, float | None]:
    rss_mb = cgroup_mb = None
    statm = Path("/proc/self/statm")
    if statm.exists():
        rss_pages = int(statm.read_text().split()[1])
        page_size = int(getattr(os, "sysconf", lambda _: 4096)("SC_PAGE_SIZE"))
        rss_mb = round(rss_pages * page_size / (1024 * 1024), 2)
    cg = Path("/sys/fs/cgroup/memory.current")
    if cg.exists():
        cgroup_mb = round(int(cg.read_text().strip()) / (1024 * 1024), 2)
    return {"rss_mb": rss_mb, "cgroup_mb": cgroup_mb}


def create_app(enable_lifespan: bool = True) -> FastAPI:
    configure_logging()
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        pool, db_err = await init_pool(settings.database_url.get_secret_value())
        app.state.pool = pool
        app.state.db_error = db_err
        registry = ModelRegistry(settings.model_artifacts_dir)
        await registry.try_load_all()
        app.state.models = registry
        yield
        if app.state.pool is not None:
            await app.state.pool.close()

    app = FastAPI(
        title="KOMA STUDIO API",
        version="0.1.0",
        lifespan=lifespan if enable_lifespan else None,
        generate_unique_id_function=lambda r: f"{r.tags[0]}_{r.name}" if r.tags else r.name,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(api_v1_router)

    @app.exception_handler(HTTPException)
    async def _http_exc(_: Request, exc: HTTPException) -> JSONResponse:
        env = ErrorEnvelope(
            code=ErrorCode.MODEL_NOT_LOADED if exc.status_code == 503 else ErrorCode.INTERNAL_ERROR,
            message=str(exc.detail),
            request_id=str(uuid4()),
        )
        return JSONResponse(status_code=exc.status_code, content=env.model_dump())

    @app.exception_handler(RequestValidationError)
    async def _val_exc(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = [
            ErrorDetail(field=".".join(map(str, e["loc"])), reason=e["msg"]) for e in exc.errors()
        ]
        env = ErrorEnvelope(
            code=ErrorCode.VALIDATION_ERROR,
            message="Invalid request payload",
            request_id=str(uuid4()),
            details=details,
        )
        return JSONResponse(status_code=422, content=env.model_dump())

    @app.get("/healthz", response_model=HealthResponse, tags=["ops"])
    async def healthz() -> HealthResponse:
        return HealthResponse(status="ok", **read_memory_mb())

    @app.get("/readyz", response_model=ReadyResponse, tags=["ops"])
    async def readyz(strict: bool = Query(default=False)) -> JSONResponse:
        pool = getattr(app.state, "pool", None)
        registry: ModelRegistry | None = getattr(app.state, "models", None)
        db_ok = schema_ok = False
        err = getattr(app.state, "db_error", None)
        if pool is not None:
            try:
                async with pool.acquire() as conn:
                    await conn.fetchval("SELECT 1")
                    db_ok = True
                    schema_ok = bool(
                        await conn.fetchval("SELECT to_regclass('public.products') IS NOT NULL")
                    )
            except Exception as exc:
                err = str(exc)
        models_loaded = registry.models_loaded if registry else False
        payload = ReadyResponse(
            status="ready"
            if (db_ok and models_loaded)
            else ("degraded_pre_ai" if db_ok else "unavailable"),
            db_connected=db_ok,
            schema_ready=schema_ok,
            models_loaded=models_loaded,
            models=registry.status if registry else {},
            error=err,
        )
        code = 200 if (db_ok and (not strict or models_loaded)) else 503
        return JSONResponse(status_code=code, content=payload.model_dump())

    def custom_openapi() -> dict[str, Any]:
        if app.openapi_schema:
            return app.openapi_schema
        schema = FastAPI.openapi(app)
        comps = schema.setdefault("components", {}).setdefault("schemas", {})
        for extra_type in (
            ErrorEnvelope,
            KomaSseEvent,
            SignedVndAmount,
            WarehouseCode,
            UserRole,
            OrderChannel,
            FulfillmentMethod,
            OrderStatus,
            OrderPaymentStatus,
            PaymentAttemptStatus,
        ):
            adapter_schema = TypeAdapter(extra_type).json_schema(
                ref_template="#/components/schemas/{model}"
            )
            for def_name, def_body in adapter_schema.pop("$defs", {}).items():
                comps.setdefault(def_name, def_body)
            title = adapter_schema.get("title")
            if title:
                comps.setdefault(title, adapter_schema)
        app.openapi_schema = schema
        return app.openapi_schema

    app.openapi = custom_openapi  # type: ignore[method-assign]
    return app


app = create_app(enable_lifespan=os.environ.get("KOMA_OPENAPI_EXPORT") != "1")
