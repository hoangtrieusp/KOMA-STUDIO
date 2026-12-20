from typing import Annotated

import asyncpg
from fastapi import APIRouter, Cookie, Depends, Response
from koma_contracts import ErrorEnvelope

from app.core.config import get_settings
from app.core.deps import CurrentUser, get_client_ip_hmac, get_current_user, get_db_pool
from app.modules.auth import service
from app.modules.auth.schemas import (
    AnonymizeRequest,
    AuthResponse,
    LoginRequest,
    MessageResponse,
    ModulePingResponse,
    RegisterRequest,
    UserPublic,
)

router = APIRouter(prefix="/auth", tags=["auth"])

_ACCESS_COOKIE = "koma_access_token"  # name read by app.core.deps
_REFRESH_COOKIE = "koma_refresh_token"

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]
IpHmac = Annotated[str, Depends(get_client_ip_hmac)]
Me = Annotated[CurrentUser, Depends(get_current_user)]


def _set_cookies(response: Response, session: service.AuthSession) -> None:
    settings = get_settings()
    secure = settings.environment != "development"
    response.set_cookie(
        _ACCESS_COOKIE,
        session.access_token,
        max_age=settings.jwt_access_ttl_minutes * 60,
        httponly=True,
        secure=secure,
        samesite="lax",
        path="/",
    )
    response.set_cookie(
        _REFRESH_COOKIE,
        session.refresh_token,
        max_age=settings.jwt_refresh_ttl_days * 86400,
        httponly=True,
        secure=secure,
        samesite="lax",
        path="/",
    )


def _clear_cookies(response: Response) -> None:
    response.delete_cookie(_ACCESS_COOKIE, path="/")
    response.delete_cookie(_REFRESH_COOKIE, path="/")


def _body(session: service.AuthSession) -> AuthResponse:
    return AuthResponse(
        access_token=session.access_token,
        expires_in=session.expires_in,
        user=session.user,
    )


@router.get(
    "/ping",
    operation_id="auth_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return service.get_ping_payload("auth")


@router.post(
    "/register",
    operation_id="auth_register",
    response_model=AuthResponse,
    status_code=201,
    responses={409: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def register(
    payload: RegisterRequest, response: Response, pool: Pool, ip_hmac: IpHmac
) -> AuthResponse:
    session = await service.register(pool, payload, ip_hmac)
    _set_cookies(response, session)
    return _body(session)


@router.post(
    "/login",
    operation_id="auth_login",
    response_model=AuthResponse,
    responses={
        401: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def login(
    payload: LoginRequest, response: Response, pool: Pool, ip_hmac: IpHmac
) -> AuthResponse:
    session = await service.login(pool, payload, ip_hmac)
    _set_cookies(response, session)
    return _body(session)


@router.post(
    "/refresh",
    operation_id="auth_refresh",
    response_model=AuthResponse,
    responses={401: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def refresh(
    response: Response,
    pool: Pool,
    koma_refresh_token: Annotated[str | None, Cookie()] = None,
) -> AuthResponse:
    try:
        session = await service.refresh_session(pool, koma_refresh_token)
    except Exception:
        _clear_cookies(response)
        raise
    _set_cookies(response, session)
    return _body(session)


@router.post(
    "/logout",
    operation_id="auth_logout",
    response_model=MessageResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def logout(
    response: Response,
    pool: Pool,
    koma_refresh_token: Annotated[str | None, Cookie()] = None,
) -> MessageResponse:
    await service.logout(pool, koma_refresh_token)
    _clear_cookies(response)
    return MessageResponse(message="Logged out")


@router.get(
    "/me",
    operation_id="auth_me",
    response_model=UserPublic,
    responses={401: {"model": ErrorEnvelope}},
)
async def me(user: Me, pool: Pool) -> UserPublic:
    return await service.get_me(pool, user)


@router.post(
    "/anonymize",
    operation_id="auth_anonymize",
    response_model=MessageResponse,
    responses={401: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def anonymize(
    payload: AnonymizeRequest, response: Response, user: Me, pool: Pool
) -> MessageResponse:
    await service.anonymize_account(pool, user, payload)
    _clear_cookies(response)
    return MessageResponse(message="Account anonymized")