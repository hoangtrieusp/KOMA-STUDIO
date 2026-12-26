import logging
import os
import re
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from koma_contracts import (
    AiResponseMeta,
    ArtifactsManifest,
    ErrorCode,
    ErrorDetail,
    ErrorEnvelope,
    FulfillmentMethod,
    KomaSseEvent,
    OrderChannel,
    OrderPaymentStatus,
    OrderStatus,
    PaymentAttemptStatus,
    PhysicalWarehouseCode,
    SignedVndAmount,
    SortOrder,
    UserRole,
    WarehouseCode,
)
from pydantic import BaseModel, TypeAdapter

from app.core.config import get_settings
from app.core.logging import configure_logging, redact_text, request_id_ctx
from app.core.models_registry import ModelRegistry
from app.db.pool import init_pool
from app.modules.ai_inference.circuit_breaker import AsyncCircuitBreaker
from app.modules.analytics_bi.service import AnalyticsProblemError
from app.modules.router_registry import api_v1_router

logger = logging.getLogger(__name__)
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

_STATUS_TO_ERROR_CODE: dict[int, ErrorCode] = {
    400: ErrorCode.BAD_REQUEST,
    401: ErrorCode.UNAUTHORIZED,
    403: ErrorCode.FORBIDDEN,
    404: ErrorCode.NOT_FOUND,
    409: ErrorCode.CONFLICT,
    422: ErrorCode.VALIDATION_ERROR,
    429: ErrorCode.RATE_LIMITED,
    503: ErrorCode.SERVICE_UNAVAILABLE,
}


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


def _resolve_manifest_path() -> Path | None:
    for candidate in (
        Path("packages/contracts/artifacts_manifest.json"),
        Path("../../packages/contracts/artifacts_manifest.json"),
    ):
        if candidate.exists():
            return candidate
    return None


def _get_request_id(request: Request) -> str:
    return str(getattr(request.state, "request_id", None) or uuid4())


def create_app(enable_lifespan: bool = True) -> FastAPI:
    configure_logging()
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        pool, db_err = await init_pool(settings.database_url.get_secret_value())
        app.state.pool = pool
        app.state.db_error = db_err
        registry = ModelRegistry(
            settings.model_artifacts_dir,
            manifest_path=_resolve_manifest_path(),
        )
        await registry.try_load_all()
        await registry.refresh_runtime_readiness(pool, settings.hf_space_m1_url)
        app.state.models = registry
        app.state.ai_http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(
                timeout=settings.hf_space_timeout_sec,
                connect=settings.hf_space_connect_timeout_sec,
            ),
            follow_redirects=False,
        )
        app.state.ai_breaker = AsyncCircuitBreaker(
            failure_threshold=settings.ai_circuit_breaker_failures,
            cooldown_sec=settings.ai_circuit_breaker_cooldown_sec,
        )
        yield
        await app.state.ai_http_client.aclose()
        if app.state.pool is not None:
            await app.state.pool.close()

    is_prod = settings.environment == "production"
    app = FastAPI(
        title="KOMA STUDIO API",
        version="0.1.0",
        lifespan=lifespan if enable_lifespan else None,
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
        generate_unique_id_function=lambda r: f"{r.tags[0]}_{r.name}" if r.tags else r.name,
    )

    _CSRF_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
    _CSRF_EXEMPT_PREFIXES = (
        "/api/v1/payments/payos/webhook",
        "/api/v1/admin/marketplace/webhooks/",
    )
    _NO_STORE_PREFIXES = (
        "/api/v1/auth/",
        "/api/v1/admin/",
        "/api/v1/orders/",
        "/api/v1/payments/",
    )
    _ALLOWED_CSRF_ORIGINS = {o.rstrip("/").lower() for o in settings.cors_origin_list}

    def _extract_origin(raw: str | None) -> str | None:
        if not raw:
            return None
        parsed = urlparse(raw.strip())
        if parsed.scheme in {"http", "https"} and parsed.netloc:
            return f"{parsed.scheme}://{parsed.netloc}".lower()
        return None

    def _apply_security_headers(response: Response, path: str, req_id: str) -> None:
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Cross-Origin-Resource-Policy"] = "same-site"
        response.headers["Permissions-Policy"] = "()"
        if not path.startswith(("/docs", "/redoc")):
            response.headers["Content-Security-Policy"] = (
                "default-src 'none'; frame-ancestors 'none'"
            )
        if path.startswith(_NO_STORE_PREFIXES) and "cache-control" not in response.headers:
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"
        existing_vary = response.headers.get("Vary", "")
        vary_tokens = {t.strip().lower() for t in existing_vary.split(",") if t.strip()}
        if "sec-fetch-site" not in vary_tokens:
            existing_vary = (
                f"{existing_vary}, Sec-Fetch-Site" if existing_vary else "Sec-Fetch-Site"
            )
        response.headers["Vary"] = existing_vary
        if is_prod:
            response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"

    @app.middleware("http")
    async def _request_context_and_security_headers(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        raw_req_id = request.headers.get("x-request-id", "").strip()
        req_id = raw_req_id if _REQUEST_ID_RE.match(raw_req_id) else str(uuid4())
        request.state.request_id = req_id
        token = request_id_ctx.set(req_id)
        try:
            # Defense-in-depth CSRF Fetch Metadata + Origin/Referer validation for cookie mutations.
            has_session_cookie = bool(
                request.cookies.get("koma_access_token")
                or request.cookies.get("koma_refresh_token")
            )
            has_bearer = request.headers.get("authorization", "").lower().startswith("bearer ")
            if (
                request.method in _CSRF_METHODS
                and has_session_cookie
                and not has_bearer
                and not request.url.path.startswith(_CSRF_EXEMPT_PREFIXES)
            ):
                sec_fetch_site = (request.headers.get("sec-fetch-site") or "").strip().lower()
                raw_origin = (request.headers.get("origin") or "").strip()
                req_origin = _extract_origin(raw_origin) or _extract_origin(
                    request.headers.get("referer")
                )
                blocked_reason: str | None = None
                if sec_fetch_site == "cross-site":
                    blocked_reason = "sec_fetch_site_cross_site"
                elif raw_origin.lower() == "null":
                    blocked_reason = "null_origin"
                elif req_origin is None:
                    if is_prod and sec_fetch_site not in {"same-origin", "none"}:
                        blocked_reason = "missing_origin_and_referer"
                else:
                    host = (request.headers.get("host") or "").strip().lower()
                    same_host_origins = {f"http://{host}", f"https://{host}"} if host else set()
                    allowed = _ALLOWED_CSRF_ORIGINS | same_host_origins
                    if not is_prod:
                        allowed |= {"http://testserver", "https://testserver"}
                    if req_origin not in allowed:
                        blocked_reason = f"disallowed_origin:{req_origin}"

                if blocked_reason is not None:
                    logger.warning(
                        "CSRF_ORIGIN_BLOCKED path=%s reason=%s request_id=%s",
                        request.url.path,
                        blocked_reason,
                        req_id,
                    )
                    env = ErrorEnvelope(
                        code=ErrorCode.FORBIDDEN,
                        message="Cross-origin request blocked by CSRF policy",
                        request_id=req_id,
                    )
                    response = JSONResponse(status_code=403, content=env.model_dump())
                    _apply_security_headers(response, request.url.path, req_id)
                    return response

            response = await call_next(request)
        except Exception as exc:
            logger.exception("Unhandled server exception (request_id=%s): %s", req_id, exc)
            env = ErrorEnvelope(
                code=ErrorCode.INTERNAL_ERROR,
                message="Internal server error",
                request_id=req_id,
            )
            response = JSONResponse(status_code=500, content=env.model_dump())
        finally:
            request_id_ctx.reset(token)
        _apply_security_headers(response, request.url.path, req_id)
        return response

    # Registered AFTER _request_context_and_security_headers so CORSMiddleware is OUTERMOST
    # and attaches Access-Control-Allow-Origin even to 500 ErrorEnvelope responses.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "X-Request-ID",
            "X-Idempotency-Key",
            "X-Signature",
            "X-Webhook-Signature",
        ],
        expose_headers=["Retry-After"],
    )

    app.include_router(api_v1_router)

    @app.exception_handler(AnalyticsProblemError)
    async def _analytics_problem_exc(
        request: Request,
        exc: AnalyticsProblemError,
    ) -> JSONResponse:
        req_id = _get_request_id(request)
        return JSONResponse(
            status_code=exc.status_code,
            media_type="application/problem+json",
            content={
                "type": exc.problem_type,
                "title": exc.title,
                "status": exc.status_code,
                "detail": exc.detail,
                "instance": str(request.url.path),
                "code": exc.code,
                "request_id": req_id,
            },
        )

    @app.exception_handler(HTTPException)
    async def _http_exc(request: Request, exc: HTTPException) -> JSONResponse:
        req_id = _get_request_id(request)
        retry_after: int | None = None
        if isinstance(exc.detail, dict):
            raw_code = exc.detail.get("code")
            try:
                err_code = ErrorCode(str(raw_code))
            except ValueError:
                err_code = _STATUS_TO_ERROR_CODE.get(exc.status_code, ErrorCode.INTERNAL_ERROR)
            message = str(exc.detail.get("message", "Request failed"))
            raw_retry = exc.detail.get("retry_after_sec")
            if isinstance(raw_retry, int):
                retry_after = raw_retry
        else:
            try:
                err_code = ErrorCode(str(exc.detail))
            except ValueError:
                err_code = _STATUS_TO_ERROR_CODE.get(exc.status_code, ErrorCode.INTERNAL_ERROR)
            message = str(exc.detail)
        env = ErrorEnvelope(
            code=err_code,
            message=message,
            request_id=req_id,
            retry_after_sec=retry_after,
        )
        headers = dict(exc.headers) if exc.headers else {}
        if retry_after is not None and "Retry-After" not in headers:
            headers["Retry-After"] = str(retry_after)
        return JSONResponse(
            status_code=exc.status_code,
            content=env.model_dump(),
            headers=headers or None,
        )

    @app.exception_handler(RequestValidationError)
    async def _val_exc(request: Request, exc: RequestValidationError) -> JSONResponse:
        details = [
            ErrorDetail(field=".".join(map(str, e["loc"])), reason=e["msg"]) for e in exc.errors()
        ]
        env = ErrorEnvelope(
            code=ErrorCode.VALIDATION_ERROR,
            message="Invalid request payload",
            request_id=_get_request_id(request),
            details=details,
        )
        return JSONResponse(status_code=422, content=env.model_dump())

    @app.exception_handler(Exception)
    async def _unhandled_exc(request: Request, exc: Exception) -> JSONResponse:
        req_id = _get_request_id(request)
        logger.exception("Unhandled server exception (request_id=%s): %s", req_id, exc)
        env = ErrorEnvelope(
            code=ErrorCode.INTERNAL_ERROR,
            message="Internal server error",
            request_id=req_id,
        )
        return JSONResponse(status_code=500, content=env.model_dump())

    @app.get(
        "/healthz",
        response_model=HealthResponse,
        response_model_exclude_none=True,
        tags=["ops"],
    )
    async def healthz() -> HealthResponse:
        return HealthResponse(status="ok")

    @app.get(
        "/health/visual",
        tags=["ops"],
    )
    async def health_visual() -> JSONResponse:
        """Event-driven M1 visual search warm-up probe (cached 60s)."""
        registry: ModelRegistry | None = getattr(app.state, "models", None)
        ai_http_client = getattr(app.state, "ai_http_client", None)
        hf_url = (settings.hf_space_m1_url or "").strip()
        if not hf_url:
            return JSONResponse(
                status_code=200,
                content={"status": "unconfigured", "retry_after_sec": 0},
                headers={"Cache-Control": "no-store"},
            )
        state = (
            await registry.probe_hf_space(ai_http_client, hf_url, cache_ttl_sec=60.0)
            if registry is not None
            else None
        )
        if state == "remote_hf_space":
            return JSONResponse(
                status_code=200,
                content={"status": "ready", "retry_after_sec": 0},
                headers={"Cache-Control": "no-store"},
            )
        return JSONResponse(
            status_code=200,
            content={"status": "warming_up", "retry_after_sec": 30},
            headers={"Cache-Control": "no-store"},
        )

    @app.get(
        "/readyz",
        response_model=ReadyResponse,
        responses={503: {"model": ReadyResponse}, 422: {"model": ErrorEnvelope}},
        tags=["ops"],
    )
    async def readyz(strict: bool = Query(default=False)) -> JSONResponse:
        pool = getattr(app.state, "pool", None)
        registry: ModelRegistry | None = getattr(app.state, "models", None)
        db_ok = schema_ok = False
        raw_err = getattr(app.state, "db_error", None)
        if pool is not None:
            try:
                async with pool.acquire() as conn:
                    await conn.fetchval("SELECT 1")
                    db_ok = True
                    schema_ok = bool(
                        await conn.fetchval("SELECT to_regclass('public.products') IS NOT NULL")
                    )
            except Exception as exc:
                logger.warning("Readiness DB check failed: %s", exc)
                raw_err = "database_check_failed"
        if registry is not None and db_ok and schema_ok:
            ai_http_client = getattr(app.state, "ai_http_client", None)
            await registry.probe_hf_space(ai_http_client, settings.hf_space_m1_url)
        models_loaded = registry.models_loaded if registry else False
        hf_sleeping = (
            registry is not None
            and registry.status.get("m1_retrieval") == "remote_hf_space_sleeping"
        )
        ready_base = db_ok and schema_ok
        safe_err = (
            "database_unavailable"
            if (raw_err and settings.environment == "production")
            else (redact_text(str(raw_err)) if raw_err else None)
        )
        strict_ok = models_loaded and not hf_sleeping
        ready_status = (
            "ready"
            if (ready_base and strict_ok)
            else (
                "degraded_ai_upstream"
                if (ready_base and hf_sleeping)
                else ("degraded_pre_ai" if ready_base else "unavailable")
            )
        )
        payload = ReadyResponse(
            status=ready_status,
            db_connected=db_ok,
            schema_ready=schema_ok,
            models_loaded=models_loaded,
            models=registry.status if registry else {},
            error=safe_err,
        )
        code = 200 if (ready_base and (not strict or strict_ok)) else 503
        return JSONResponse(status_code=code, content=payload.model_dump())

    def custom_openapi() -> dict[str, Any]:
        if app.openapi_schema:
            return app.openapi_schema
        schema = FastAPI.openapi(app)
        components = schema.setdefault("components", {})
        security_schemes = components.setdefault("securitySchemes", {})
        security_schemes.setdefault(
            "cookieAuth",
            {
                "type": "apiKey",
                "in": "cookie",
                "name": "koma_access_token",
                "description": "HttpOnly SameSite=Lax JWT cookie issued by /api/v1/auth/login",
            },
        )
        security_schemes.setdefault(
            "bearerAuth",
            {
                "type": "http",
                "scheme": "bearer",
                "bearerFormat": "JWT",
                "description": "Bearer JWT access token for API clients",
            },
        )
        comps = components.setdefault("schemas", {})
        for extra_type in (
            ErrorEnvelope,
            AiResponseMeta,
            ArtifactsManifest,
            KomaSseEvent,
            SignedVndAmount,
            PhysicalWarehouseCode,
            WarehouseCode,
            SortOrder,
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
