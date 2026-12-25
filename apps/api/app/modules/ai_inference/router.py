"""FastAPI router for KOMA STUDIO AI Inference (M1-M5)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

import asyncpg
import httpx
from fastapi import APIRouter, Depends, File, Header, Query, Request, UploadFile
from koma_contracts import ErrorCode, ErrorEnvelope, UserRole

from app.core.config import get_settings
from app.core.deps import get_db_pool, raise_api_error, require_admin_secret, require_roles
from app.core.rate_limit import create_rate_limiter
from app.modules.ai_inference.circuit_breaker import AsyncCircuitBreaker
from app.modules.ai_inference.hf_client import M1HuggingFaceClient
from app.modules.ai_inference.image_guard import read_and_validate_image
from app.modules.ai_inference.schemas import (
    AbsaPredictRequest,
    AbsaPredictResponse,
    AlertTriageRequest,
    AlertTriageResponse,
    FraudScoreRequest,
    FraudScoreResponse,
    ModulePingResponse,
    ProductForecastResponse,
    RecResponse,
    RecSurface,
    SearchResponse,
    SemanticSearchRequest,
)
from app.modules.ai_inference.service import (
    get_ping_payload,
    get_product_forecast,
    get_recommendations,
    predict_review_absa,
    run_semantic_search,
    run_visual_search,
    score_fraud_event,
    triage_fraud_alert,
)

router = APIRouter(prefix="/ai", tags=["ai_inference"])

_ai_search_rate_limit = create_rate_limiter(
    key_prefix="ai_search", max_requests=30, window_seconds=60
)
_ai_read_rate_limit = create_rate_limiter(
    key_prefix="ai_read", max_requests=60, window_seconds=60
)
_ai_admin_rate_limit = create_rate_limiter(
    key_prefix="ai_admin", max_requests=30, window_seconds=60
)


def _get_optional_db_pool(request: Request) -> asyncpg.Pool | None:
    return getattr(request.app.state, "pool", None)


def get_hf_client(request: Request) -> M1HuggingFaceClient:
    settings = get_settings()
    http_client: httpx.AsyncClient | None = getattr(request.app.state, "ai_http_client", None)
    if http_client is None:
        http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(
                timeout=settings.hf_space_timeout_sec,
                connect=settings.hf_space_connect_timeout_sec,
            ),
            follow_redirects=False,
        )
        request.app.state.ai_http_client = http_client

    breaker: AsyncCircuitBreaker | None = getattr(request.app.state, "ai_breaker", None)
    if breaker is None:
        breaker = AsyncCircuitBreaker(
            failure_threshold=settings.ai_circuit_breaker_failures,
            cooldown_sec=settings.ai_circuit_breaker_cooldown_sec,
        )
        request.app.state.ai_breaker = breaker

    token = (
        settings.hf_space_token.get_secret_value().strip() or None
        if settings.hf_space_token is not None
        else None
    )
    base_url = (settings.hf_space_m1_url or "").strip() or None
    return M1HuggingFaceClient(
        base_url=base_url,
        token=token,
        http_client=http_client,
        breaker=breaker,
    )


@router.get(
    "/ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping(request: Request) -> ModulePingResponse:
    registry = getattr(request.app.state, "models", None)
    if registry is None or not getattr(registry, "models_loaded", False):
        raise_api_error(
            503,
            ErrorCode.MODEL_NOT_LOADED,
            "AI model artifacts are not loaded yet (pre-AI mode)",
        )
    return get_ping_payload("ai_inference")


@router.post(
    "/semantic-search",
    dependencies=[Depends(_ai_search_rate_limit)],
    response_model=SearchResponse,
    responses={422: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def semantic_search(
    payload: SemanticSearchRequest,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    hf_client: Annotated[M1HuggingFaceClient, Depends(get_hf_client)],
) -> SearchResponse:
    return await run_semantic_search(pool, hf_client, payload)


@router.post(
    "/visual-search",
    dependencies=[Depends(_ai_search_rate_limit)],
    response_model=SearchResponse,
    responses={
        400: {"model": ErrorEnvelope},
        413: {"model": ErrorEnvelope},
        415: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def visual_search(
    file: Annotated[UploadFile, File(...)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    hf_client: Annotated[M1HuggingFaceClient, Depends(get_hf_client)],
    limit: Annotated[int, Query(ge=1, le=50)] = 12,
    category_slug: Annotated[str | None, Query(max_length=80)] = None,
    allow_fallback: Annotated[bool, Query()] = False,
) -> SearchResponse:
    settings = get_settings()
    image_bytes, mime_type = await read_and_validate_image(
        file,
        max_bytes=settings.m1_max_image_bytes,
    )
    return await run_visual_search(
        pool,
        hf_client,
        image_bytes=image_bytes,
        mime_type=mime_type,
        limit=limit,
        category_slug=category_slug,
        allow_fallback=allow_fallback,
    )


_require_forecast_access = require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER)


@router.get(
    "/forecast/{product_id}",
    dependencies=[Depends(_ai_read_rate_limit), Depends(_require_forecast_access)],
    response_model=ProductForecastResponse,
    responses={
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def product_forecast(
    product_id: UUID,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> ProductForecastResponse:
    return await get_product_forecast(pool, product_id=product_id)


@router.get(
    "/recommendations",
    dependencies=[Depends(_ai_read_rate_limit)],
    response_model=RecResponse,
    responses={400: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def recommendations(
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    surface: Annotated[RecSurface, Query()] = "S4",
    user_id: Annotated[UUID | None, Query()] = None,
    anchor_product_id: Annotated[UUID | None, Query()] = None,
    anchor_product_ids: Annotated[list[UUID] | None, Query()] = None,
    channel: Annotated[str, Query(max_length=16)] = "WEB",
    warehouse_code: Annotated[str, Query(max_length=32)] = "HUB-HCM",
    exclude_product_ids: Annotated[list[UUID] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=24)] = 8,
) -> RecResponse:
    return await get_recommendations(
        pool,
        surface=surface,
        user_id=user_id,
        anchor_product_id=anchor_product_id,
        anchor_product_ids=anchor_product_ids or [],
        channel=channel,
        warehouse_code=warehouse_code,
        exclude_product_ids=exclude_product_ids or [],
        limit=limit,
    )


@router.post(
    "/fraud/score",
    response_model=FraudScoreResponse,
    dependencies=[Depends(require_admin_secret), Depends(_ai_admin_rate_limit)],
    responses={401: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}},
)
async def fraud_score(
    payload: FraudScoreRequest,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> FraudScoreResponse:
    return await score_fraud_event(pool, payload)


@router.patch(
    "/fraud/alerts/{alert_id}",
    response_model=AlertTriageResponse,
    dependencies=[Depends(require_admin_secret), Depends(_ai_admin_rate_limit)],
    responses={
        401: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
    },
)
async def fraud_alert_triage(
    alert_id: UUID,
    payload: AlertTriageRequest,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    x_reviewer_id: Annotated[UUID | None, Header(alias="X-Reviewer-Id")] = None,
) -> AlertTriageResponse:
    return await triage_fraud_alert(
        pool,
        alert_id=alert_id,
        payload=payload,
        reviewer_id=x_reviewer_id,
    )


@router.post(
    "/absa/predict",
    response_model=AbsaPredictResponse,
    dependencies=[Depends(require_admin_secret), Depends(_ai_admin_rate_limit)],
    responses={
        400: {"model": ErrorEnvelope},
        401: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def absa_predict(
    payload: AbsaPredictRequest,
    pool: Annotated[asyncpg.Pool | None, Depends(_get_optional_db_pool)],
) -> AbsaPredictResponse:
    return await predict_review_absa(pool, payload)
