from typing import Annotated

import asyncpg
from fastapi import APIRouter, Depends, Response
from koma_contracts import ErrorEnvelope

from app.core.config import get_settings
from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.modules.auth.schemas import (
    AuthUserResponse,
    LoginRequest,
    LoginResponse,
    LogoutResponse,
    ModulePingResponse,
)
from app.modules.auth.service import authenticate_user, get_ping_payload

router = APIRouter(prefix="/auth", tags=["auth"])

ACCESS_COOKIE_NAME = "koma_access_token"


@router.get(
    "/ping",
    operation_id="auth_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("auth")


@router.post(
    "/login",
    operation_id="auth_login",
    response_model=LoginResponse,
    responses={
        401: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def login(
    payload: LoginRequest,
    response: Response,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> LoginResponse:
    token, expires_in, user = await authenticate_user(pool, payload.email, payload.password)
    settings = get_settings()

    response.headers["Cache-Control"] = "no-store"
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=token,
        max_age=expires_in,
        httponly=True,
        samesite="lax",
        secure=(settings.environment == "production"),
        path="/",
    )
    return LoginResponse(
        access_token=token,
        token_type="bearer",
        expires_in=expires_in,
        user=user,
    )


@router.post(
    "/logout",
    operation_id="auth_logout",
    response_model=LogoutResponse,
)
async def logout(response: Response) -> LogoutResponse:
    settings = get_settings()
    response.headers["Cache-Control"] = "no-store"
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=(settings.environment == "production"),
        path="/",
    )
    return LogoutResponse(ok=True)


@router.get(
    "/me",
    operation_id="auth_me",
    response_model=AuthUserResponse,
    responses={
        401: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def me(
    response: Response,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> AuthUserResponse:
    response.headers["Cache-Control"] = "no-store"
    return AuthUserResponse(
        user_id=user.user_id,
        email=user.email,
        role=user.role,
        branch_id=user.branch_id,
        warehouse_code=user.warehouse_code,
    )
