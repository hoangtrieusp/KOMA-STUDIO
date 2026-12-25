from typing import Annotated

import asyncpg
from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Request, Response
from koma_contracts import ErrorEnvelope

from app.core.config import get_settings
from app.core.deps import (
    CurrentUser,
    get_client_ip_hmac,
    get_current_user,
    get_db_pool,
)
from app.core.rate_limit import create_rate_limiter
from app.modules.auth import service
from app.modules.auth.schemas import (
    AnonymizeRequest,
    AuthUserResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LoginResponse,
    LogoutResponse,
    MessageResponse,
    ModulePingResponse,
    ProfileUpdateRequest,
    RegisterRequest,
    ResetPasswordRequest,
)
from app.modules.payments import emails as payment_emails

router = APIRouter(prefix="/auth", tags=["auth"])

_auth_login_rate_limit = create_rate_limiter(
    key_prefix="auth_login", max_requests=30, window_seconds=60
)
_auth_register_rate_limit = create_rate_limiter(
    key_prefix="auth_register", max_requests=20, window_seconds=60
)
_auth_refresh_rate_limit = create_rate_limiter(
    key_prefix="auth_refresh", max_requests=60, window_seconds=60
)
_auth_anonymize_rate_limit = create_rate_limiter(
    key_prefix="auth_anonymize", max_requests=10, window_seconds=60
)

ACCESS_COOKIE_NAME = "koma_access_token"
REFRESH_COOKIE_NAME = "koma_refresh_token"

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]
IpHmac = Annotated[str, Depends(get_client_ip_hmac)]
Me = Annotated[CurrentUser, Depends(get_current_user)]


def _set_cookies(response: Response, session: service.AuthSession) -> None:
    settings = get_settings()
    secure = settings.environment == "production"
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=session.access_token,
        max_age=session.expires_in,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=session.refresh_token,
        max_age=settings.jwt_refresh_ttl_days * 86400,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )


def _clear_cookies(response: Response) -> None:
    settings = get_settings()
    secure = settings.environment == "production"
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )


def _body(session: service.AuthSession) -> LoginResponse:
    return LoginResponse(
        access_token=session.access_token,
        token_type="bearer",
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
    dependencies=[Depends(_auth_register_rate_limit)],
    response_model=LoginResponse,
    status_code=201,
    responses={
        409: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def register(
    payload: RegisterRequest,
    response: Response,
    pool: Pool,
    ip_hmac: IpHmac,
) -> LoginResponse:
    session = await service.register(pool, payload, ip_hmac)
    response.headers["Cache-Control"] = "no-store"
    _set_cookies(response, session)
    return _body(session)


@router.post(
    "/login",
    operation_id="auth_login",
    dependencies=[Depends(_auth_login_rate_limit)],
    response_model=LoginResponse,
    responses={
        401: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def login(
    payload: LoginRequest,
    response: Response,
    pool: Pool,
    ip_hmac: IpHmac,
) -> LoginResponse:
    session = await service.authenticate_user(pool, payload.email, payload.password, ip_hmac)
    response.headers["Cache-Control"] = "no-store"
    _set_cookies(response, session)
    return _body(session)


@router.post(
    "/refresh",
    operation_id="auth_refresh",
    dependencies=[Depends(_auth_refresh_rate_limit)],
    response_model=LoginResponse,
    responses={
        401: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def refresh(
    response: Response,
    pool: Pool,
    koma_refresh_token: Annotated[str | None, Cookie()] = None,
) -> LoginResponse:
    try:
        session = await service.refresh_session(pool, koma_refresh_token)
    except Exception:
        response.headers["Cache-Control"] = "no-store"
        _clear_cookies(response)
        raise
    response.headers["Cache-Control"] = "no-store"
    _set_cookies(response, session)
    return _body(session)


_logout_rate_limit = create_rate_limiter(
    key_prefix="auth_logout", max_requests=30, window_seconds=60
)


@router.post(
    "/logout",
    dependencies=[Depends(_logout_rate_limit)],
    operation_id="auth_logout",
    response_model=LogoutResponse,
)
async def logout(
    request: Request,
    response: Response,
    koma_refresh_token: Annotated[str | None, Cookie()] = None,
) -> LogoutResponse:
    # Không bắt buộc Depends(get_db_pool) để endpoint chạy được cả khi
    # TestClient(app) không chạy lifespan và không override DI (test logout).
    pool = getattr(request.app.state, "pool", None) or getattr(request.app.state, "db_pool", None)
    await service.logout(pool, koma_refresh_token)
    response.headers["Cache-Control"] = "no-store"
    _clear_cookies(response)
    return LogoutResponse(ok=True)


@router.get(
    "/me",
    operation_id="auth_me",
    response_model=AuthUserResponse,
    responses={401: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def me(request: Request, response: Response, user: Me) -> AuthUserResponse:
    response.headers["Cache-Control"] = "no-store"
    pool = getattr(request.app.state, "pool", None) or getattr(request.app.state, "db_pool", None)
    last_recipient, last_address = await service.get_last_shipping_info(pool, user.user_id)
    return AuthUserResponse(
        user_id=user.user_id,
        email=user.email,
        full_name=getattr(user, "full_name", None),
        role=user.role,
        branch_id=user.branch_id,
        warehouse_code=getattr(user, "warehouse_code", None),
        last_shipping_recipient=last_recipient,
        last_shipping_address=last_address,
    )


_auth_profile_rate_limit = create_rate_limiter(
    key_prefix="auth_profile", max_requests=20, window_seconds=60
)
_auth_change_password_rate_limit = create_rate_limiter(
    key_prefix="auth_change_password", max_requests=10, window_seconds=300
)


@router.patch(
    "/me",
    operation_id="auth_update_me",
    dependencies=[Depends(_auth_profile_rate_limit)],
    response_model=AuthUserResponse,
    responses={
        401: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def update_me(
    payload: ProfileUpdateRequest,
    response: Response,
    user: Me,
    pool: Pool,
) -> AuthUserResponse:
    updated = await service.update_profile(pool, user, payload)
    response.headers["Cache-Control"] = "no-store"
    return updated


@router.post(
    "/change-password",
    operation_id="auth_change_password",
    dependencies=[Depends(_auth_change_password_rate_limit)],
    response_model=MessageResponse,
    responses={
        401: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    user: Me,
    pool: Pool,
) -> MessageResponse:
    session = await service.change_password(pool, user, payload)
    response.headers["Cache-Control"] = "no-store"
    _set_cookies(response, session)
    return MessageResponse(
        message="Đổi mật khẩu thành công. Các phiên đăng nhập khác đã được thu hồi."
    )


@router.post(
    "/anonymize",
    operation_id="auth_anonymize",
    dependencies=[Depends(_auth_anonymize_rate_limit)],
    response_model=MessageResponse,
    responses={401: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def anonymize(
    payload: AnonymizeRequest,
    response: Response,
    user: Me,
    pool: Pool,
) -> MessageResponse:
    await service.anonymize_account(pool, user, payload)
    response.headers["Cache-Control"] = "no-store"
    _clear_cookies(response)
    return MessageResponse(message="Account anonymized")


_auth_forgot_rate_limit = create_rate_limiter(
    key_prefix="auth_forgot_password", max_requests=5, window_seconds=300
)
_auth_reset_rate_limit = create_rate_limiter(
    key_prefix="auth_reset_password", max_requests=10, window_seconds=300
)


@router.post(
    "/forgot-password",
    operation_id="auth_forgot_password",
    dependencies=[Depends(_auth_forgot_rate_limit)],
    response_model=MessageResponse,
    responses={
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def forgot_password(
    payload: ForgotPasswordRequest,
    response: Response,
    tasks: BackgroundTasks,
    pool: Pool,
    ip_hmac: IpHmac,
) -> MessageResponse:
    msg, to_email, reset_url = await service.request_password_reset(pool, payload, ip_hmac)
    if to_email and reset_url:
        tasks.add_task(
            payment_emails.send_password_reset_email,
            to_email=to_email,
            reset_url=reset_url,
            ttl_minutes=15,
        )
    response.headers["Cache-Control"] = "no-store"
    return MessageResponse(message=msg)


@router.post(
    "/reset-password",
    operation_id="auth_reset_password",
    dependencies=[Depends(_auth_reset_rate_limit)],
    response_model=MessageResponse,
    responses={
        400: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def reset_password(
    payload: ResetPasswordRequest,
    response: Response,
    pool: Pool,
) -> MessageResponse:
    await service.reset_password(pool, payload)
    response.headers["Cache-Control"] = "no-store"
    _clear_cookies(response)
    return MessageResponse(
        message="Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới."
    )
