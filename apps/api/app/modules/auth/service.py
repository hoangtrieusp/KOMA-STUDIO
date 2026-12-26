"""Business logic service for auth module."""

from __future__ import annotations

import asyncio
import logging
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.config import get_settings
from app.core.deps import CurrentUser, raise_api_error
from app.core.security import (
    create_access_token,
    create_password_reset_token,
    decode_password_reset_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    password_hash_fingerprint,
    verify_constant_time,
    verify_password,
)
from app.modules.auth import repo
from app.modules.auth.schemas import (
    AnonymizeRequest,
    AuthUserResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    ModulePingResponse,
    ProfileUpdateRequest,
    RegisterRequest,
    ResetPasswordRequest,
)

logger = logging.getLogger(__name__)

# Argon2id ~19 MiB/hash, giới hạn concurrency để vừa Render Free 512 MB.
_HASH_SEMAPHORE = asyncio.Semaphore(2)

# Multi-tab refresh grace window (seconds): prevents parallel tabs from triggering
# false-positive token-theft revocation during a legitimate refresh rotation race.
REFRESH_REUSE_GRACE_SECONDS = 8.0
_RECENT_ROTATIONS_MAX = 2000
_RECENT_ROTATIONS: dict[str, tuple[float, AuthSession]] = {}


def _prune_recent_rotations(now_mono: float) -> None:
    expired = [
        k for k, (ts, _) in _RECENT_ROTATIONS.items() if now_mono - ts > REFRESH_REUSE_GRACE_SECONDS
    ]
    for k in expired:
        _RECENT_ROTATIONS.pop(k, None)
    if len(_RECENT_ROTATIONS) >= _RECENT_ROTATIONS_MAX:
        _RECENT_ROTATIONS.clear()


def _cache_rotation(token_hash: str, session: AuthSession) -> None:
    now_mono = time.monotonic()
    _prune_recent_rotations(now_mono)
    _RECENT_ROTATIONS[token_hash] = (now_mono, session)


def _get_recent_rotation(token_hash: str) -> AuthSession | None:
    entry = _RECENT_ROTATIONS.get(token_hash)
    if entry is None:
        return None
    ts, session = entry
    if time.monotonic() - ts > REFRESH_REUSE_GRACE_SECONDS:
        _RECENT_ROTATIONS.pop(token_hash, None)
        return None
    return session


def _evict_user_rotations(user_id: UUID) -> None:
    stale = [k for k, (_, sess) in _RECENT_ROTATIONS.items() if sess.user.user_id == user_id]
    for k in stale:
        _RECENT_ROTATIONS.pop(k, None)


def clear_recent_rotations() -> None:
    """Test helper to reset in-memory refresh rotation grace cache."""
    _RECENT_ROTATIONS.clear()


def _mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    if not domain:
        return "***"
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


class LoginThrottle:
    """In-memory sliding-window limiter (API chạy --workers 1)."""

    def __init__(
        self,
        max_failures: int = 5,
        window_sec: int = 900,
        clock: Callable[[], float] = time.monotonic,
        max_keys: int = 5000,
    ) -> None:
        self._max = max_failures
        self._window = window_sec
        self._clock = clock
        self._max_keys = max_keys
        self._failures: dict[str, deque[float]] = {}

    def _live(self, key: str, now: float) -> deque[float]:
        q = self._failures.get(key)
        if q is None:
            return deque(maxlen=self._max)
        while q and now - q[0] > self._window:
            q.popleft()
        if not q:
            self._failures.pop(key, None)
        return q

    def retry_after(self, key: str) -> int | None:
        now = self._clock()
        q = self._live(key, now)
        if len(q) < self._max:
            return None
        return max(1, int(self._window - (now - q[0])) + 1)

    def record_failure(self, key: str) -> None:
        now = self._clock()
        self._live(key, now)
        if key not in self._failures and len(self._failures) >= self._max_keys:
            self._failures.clear()
        self._failures.setdefault(key, deque(maxlen=self._max)).append(now)

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)


login_throttle = LoginThrottle()


@dataclass
class AuthSession:
    access_token: str
    refresh_token: str
    expires_in: int
    user: AuthUserResponse


def _to_public(row: asyncpg.Record) -> AuthUserResponse:
    try:
        warehouse_code = row["warehouse_code"]
    except KeyError:
        warehouse_code = None
    try:
        full_name = row["full_name"]
    except KeyError:
        full_name = None

    return AuthUserResponse(
        user_id=row["id"],
        email=row["email"],
        full_name=full_name,
        role=UserRole(row["role"]),
        branch_id=row["branch_id"],
        warehouse_code=warehouse_code,
    )


async def get_last_shipping_info(
    pool: asyncpg.Pool | None, user_id: UUID
) -> tuple[str | None, str | None]:
    if pool is None:
        return None, None
    try:
        async with pool.acquire() as conn:
            row = await repo.get_last_shipping_info(conn, user_id)
        if row is None:
            return None, None
        recipient = row["shipping_recipient"]
        address = row["shipping_address"]
        return (
            str(recipient).strip() if recipient else None,
            str(address).strip() if address else None,
        )
    except Exception:
        return None, None


async def _hash(plain: str) -> str:
    async with _HASH_SEMAPHORE:
        return await asyncio.to_thread(hash_password, plain)


async def _verify(plain: str, hashed: str) -> bool:
    async with _HASH_SEMAPHORE:
        return await asyncio.to_thread(verify_password, plain, hashed)


@lru_cache(maxsize=1)
def _dummy_hash() -> str:
    # Giữ timing gần giống khi email không tồn tại.
    return hash_password("koma-timing-equalizer")


async def _issue_session(conn: asyncpg.Connection, row: asyncpg.Record) -> AuthSession:
    settings = get_settings()
    role = UserRole(row["role"])
    access = create_access_token(
        user_id=row["id"],
        role=role.value,
        branch_id=row["branch_id"],
        token_version=int(row["token_version"] or 0),
        secret=settings.effective_jwt_secret,
        ttl_minutes=settings.jwt_access_ttl_minutes,
    )
    raw_refresh, refresh_hash = generate_refresh_token()
    expires_at = datetime.now(UTC) + timedelta(days=settings.jwt_refresh_ttl_days)
    await repo.insert_refresh_token(conn, row["id"], refresh_hash, expires_at)
    return AuthSession(
        access_token=access,
        refresh_token=raw_refresh,
        expires_in=settings.jwt_access_ttl_minutes * 60,
        user=_to_public(row),
    )


async def register(pool: asyncpg.Pool, payload: RegisterRequest, ip_hmac: str) -> AuthSession:
    password_hash = await _hash(payload.password)
    session: AuthSession | None = None
    async with pool.acquire() as conn, conn.transaction():
        row = await repo.create_user(conn, payload.email, password_hash, payload.full_name)
        if row is not None:
            await repo.insert_consent(conn, row["id"], "PRIVACY_POLICY", True, ip_hmac)
            await repo.insert_consent(
                conn, row["id"], "MARKETING_EMAIL", payload.consent_marketing, ip_hmac
            )
            session = await _issue_session(conn, row)
    if session is None:
        raise_api_error(409, ErrorCode.CONFLICT, "Email is already registered")
    return session


async def authenticate_user(
    pool: asyncpg.Pool,
    email: str,
    password: str,
    ip_hmac: str,
) -> AuthSession:
    normalized_email = email.strip().lower()
    if not normalized_email or "@" not in normalized_email:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Email hoặc mật khẩu không chính xác.")

    key = f"{ip_hmac}:{normalized_email}"
    wait = login_throttle.retry_after(key)
    if wait is not None:
        logger.warning(
            "LOGIN_RATE_LIMITED email=%s ip_hmac=%s retry_after_sec=%d",
            _mask_email(normalized_email),
            ip_hmac[:12],
            wait,
        )
        raise_api_error(
            429,
            ErrorCode.RATE_LIMITED,
            "Too many failed login attempts. Try again later.",
            retry_after_sec=wait,
        )

    async with pool.acquire() as conn:
        row = await repo.get_user_by_email(conn, normalized_email)

    stored_hash = row["password_hash"] if row is not None else _dummy_hash()
    password_ok = await _verify(password, str(stored_hash))
    if row is None or row["is_anonymized"] or not password_ok:
        login_throttle.record_failure(key)
        logger.warning(
            "LOGIN_FAILED email=%s ip_hmac=%s reason=%s",
            _mask_email(normalized_email),
            ip_hmac[:12],
            "not_found" if row is None else ("anonymized" if row["is_anonymized"] else "bad_pass"),
        )
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Email hoặc mật khẩu không chính xác.")

    login_throttle.reset(key)
    # Không bọc transaction ở đây để tương thích fake conn trong unit test.
    async with pool.acquire() as conn:
        return await _issue_session(conn, row)


async def refresh_session(pool: asyncpg.Pool, raw_token: str | None) -> AuthSession:
    if not raw_token:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Refresh token missing")

    token_hash = hash_refresh_token(raw_token)
    outcome = "ok"
    session: AuthSession | None = None
    should_cache = False
    now = datetime.now(UTC)

    async with pool.acquire() as conn:
        async with conn.transaction():
            tok = await repo.get_refresh_token_for_update(conn, token_hash)
            if tok is None:
                outcome = "unknown"
            elif tok["revoked_at"] is not None:
                revoked_at: datetime = tok["revoked_at"]
                revoked_age = (now - revoked_at).total_seconds()
                within_grace = (
                    0.0 <= revoked_age <= REFRESH_REUSE_GRACE_SECONDS and tok["expires_at"] > now
                )
                cached = _get_recent_rotation(token_hash) if within_grace else None
                if cached is not None:
                    # Multi-tab concurrent refresh race within grace window: replay idempotently.
                    logger.info(
                        "REFRESH_GRACE_WINDOW_HIT user_id=%s age_sec=%.2f cached=true",
                        str(tok["user_id"]),
                        revoked_age,
                    )
                    session = cached
                elif within_grace:
                    user = await repo.get_user_by_id(conn, tok["user_id"])
                    if user is None or user["is_anonymized"]:
                        outcome = "inactive"
                    else:
                        logger.info(
                            "REFRESH_GRACE_WINDOW_HIT user_id=%s age_sec=%.2f cached=false",
                            str(tok["user_id"]),
                            revoked_age,
                        )
                        session = await _issue_session(conn, user)
                        should_cache = True
                else:
                    # Reuse token đã rotate ngoài grace window: nghi bị đánh cắp -> revoke all.
                    outcome = "reused"
                    logger.warning(
                        "REFRESH_REUSE_DETECTED user_id=%s revoked_age_sec=%.2f",
                        str(tok["user_id"]),
                        revoked_age,
                    )
                    await repo.revoke_all_refresh_tokens(conn, tok["user_id"])
                    await repo.bump_token_version(conn, tok["user_id"])
                    _evict_user_rotations(tok["user_id"])
            elif tok["expires_at"] <= now:
                outcome = "expired"
            else:
                user = await repo.get_user_by_id(conn, tok["user_id"])
                if user is None or user["is_anonymized"]:
                    outcome = "inactive"
                else:
                    await repo.revoke_refresh_token(conn, tok["id"])
                    session = await _issue_session(conn, user)
                    should_cache = True

    # Raise sau khi transaction commit, tránh rollback việc revoke ở trên.
    if outcome != "ok" or session is None:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Invalid or expired refresh token")
    if should_cache:
        _cache_rotation(token_hash, session)
    return session


async def logout(pool: asyncpg.Pool | None, raw_token: str | None) -> None:
    if not raw_token:
        return
    token_hash = hash_refresh_token(raw_token)
    _RECENT_ROTATIONS.pop(token_hash, None)
    if pool is None:
        return
    async with pool.acquire() as conn:
        await repo.revoke_refresh_token_by_hash(conn, token_hash)


async def anonymize_account(
    pool: asyncpg.Pool, user: CurrentUser, payload: AnonymizeRequest
) -> None:
    async with pool.acquire() as conn:
        row = await repo.get_user_by_id(conn, user.user_id)

    if (
        row is None
        or row["is_anonymized"]
        or not await _verify(payload.password, str(row["password_hash"]))
    ):
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Password confirmation failed")

    async with pool.acquire() as conn, conn.transaction():
        await repo.anonymize_user(conn, user.user_id)
        await repo.revoke_all_refresh_tokens(conn, user.user_id)
        await repo.bump_token_version(conn, user.user_id)
    _evict_user_rotations(user.user_id)


async def update_profile(
    pool: asyncpg.Pool, user: CurrentUser, payload: ProfileUpdateRequest
) -> AuthUserResponse:
    async with pool.acquire() as conn:
        row = await repo.update_user_full_name(conn, user.user_id, payload.full_name)
    if row is None:
        raise_api_error(404, ErrorCode.NOT_FOUND, "Tài khoản không tồn tại hoặc đã bị ẩn danh hoá.")
    last_recipient, last_address = await get_last_shipping_info(pool, user.user_id)
    public = _to_public(row)
    return public.model_copy(
        update={
            "last_shipping_recipient": last_recipient,
            "last_shipping_address": last_address,
        }
    )


async def change_password(
    pool: asyncpg.Pool, user: CurrentUser, payload: ChangePasswordRequest
) -> AuthSession:
    async with pool.acquire() as conn:
        row = await repo.get_user_by_id(conn, user.user_id)

    if (
        row is None
        or row["is_anonymized"]
        or not await _verify(payload.current_password, str(row["password_hash"]))
    ):
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Mật khẩu hiện tại không chính xác.")

    new_hash = await _hash(payload.new_password)
    async with pool.acquire() as conn, conn.transaction():
        await repo.update_user_password(conn, user.user_id, new_hash)
        await repo.revoke_all_refresh_tokens(conn, user.user_id)
        await repo.bump_token_version(conn, user.user_id)
        updated_row = await repo.get_user_by_id(conn, user.user_id)
        if updated_row is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Tài khoản không tồn tại.")
        session = await _issue_session(conn, updated_row)
    _evict_user_rotations(user.user_id)
    return session


async def request_password_reset(
    pool: asyncpg.Pool, payload: ForgotPasswordRequest, ip_hmac: str
) -> tuple[str, str | None, str | None]:
    """Generate a single-use password reset link if email exists.

    Returns (public_message, target_email_or_none, reset_url_or_none).
    Never reveals whether an email is registered (anti-enumeration).
    """
    public_msg = (
        "Nếu email tồn tại trong hệ thống, chúng tôi đã gửi liên kết đặt lại mật khẩu. "
        "Liên kết có hiệu lực trong 15 phút."
    )
    async with pool.acquire() as conn:
        row = await repo.get_user_by_email(conn, payload.email)

    if row is None or row["is_anonymized"]:
        logger.info(
            "PASSWORD_RESET_IGNORED email=%s ip_hmac=%s",
            _mask_email(payload.email),
            ip_hmac[:12],
        )
        return public_msg, None, None

    settings = get_settings()
    token = create_password_reset_token(
        user_id=row["id"],
        token_version=int(row["token_version"] or 0),
        password_hash=str(row["password_hash"]),
        secret=settings.effective_jwt_secret,
        ttl_minutes=15,
    )
    web_origin = settings.effective_web_origin
    reset_url = f"{web_origin}/reset-password?token={token}"
    logger.info(
        "PASSWORD_RESET_REQUESTED email=%s ip_hmac=%s",
        _mask_email(payload.email),
        ip_hmac[:12],
    )
    return public_msg, str(row["email"]), reset_url


async def reset_password(pool: asyncpg.Pool, payload: ResetPasswordRequest) -> None:
    """Verify single-use reset token, update password, and revoke all active sessions."""
    settings = get_settings()
    claims = decode_password_reset_token(payload.token, settings.effective_jwt_secret)
    if claims is None:
        raise_api_error(
            400,
            ErrorCode.BAD_REQUEST,
            "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.",
        )

    try:
        user_id = UUID(str(claims["sub"]))
        expected_tv = int(claims.get("tv", -1))
        expected_ph = str(claims.get("ph", ""))
    except (TypeError, ValueError):
        raise_api_error(
            400,
            ErrorCode.BAD_REQUEST,
            "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.",
        )

    async with pool.acquire() as conn:
        row = await repo.get_user_by_id(conn, user_id)

    if (
        row is None
        or row["is_anonymized"]
        or int(row["token_version"] or 0) != expected_tv
        or not verify_constant_time(
            password_hash_fingerprint(str(row["password_hash"])),
            expected_ph,
        )
    ):
        raise_api_error(
            400,
            ErrorCode.BAD_REQUEST,
            "Liên kết đặt lại mật khẩu đã được sử dụng hoặc không còn hiệu lực.",
        )

    new_hash = await _hash(payload.new_password)
    async with pool.acquire() as conn, conn.transaction():
        await repo.update_user_password(conn, user_id, new_hash)
        await repo.revoke_all_refresh_tokens(conn, user_id)
        await repo.bump_token_version(conn, user_id)
    _evict_user_rotations(user_id)
    logger.info("PASSWORD_RESET_COMPLETED user_id=%s", str(user_id))
