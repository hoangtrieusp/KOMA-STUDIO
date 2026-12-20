"""Business logic for the auth module: register, login, refresh rotation, anonymize."""

import asyncio
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import lru_cache

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.config import get_settings
from app.core.deps import CurrentUser, raise_api_error
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.modules.auth import repo
from app.modules.auth.schemas import (
    AnonymizeRequest,
    LoginRequest,
    ModulePingResponse,
    RegisterRequest,
    UserPublic,
)

# Argon2id uses ~19 MiB per hash; cap concurrency to stay inside Render Free 512 MB.
_HASH_SEMAPHORE = asyncio.Semaphore(2)


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


class LoginThrottle:
    """In-memory sliding-window limiter. Valid because the API runs with --workers 1."""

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
            self._failures.clear()  # crude memory bound
        self._failures.setdefault(key, deque(maxlen=self._max)).append(now)

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)


login_throttle = LoginThrottle()


@dataclass
class AuthSession:
    access_token: str
    refresh_token: str
    expires_in: int
    user: UserPublic


def _to_public(row: asyncpg.Record) -> UserPublic:
    return UserPublic(
        id=row["id"],
        email=row["email"],
        full_name=row["full_name"],
        role=UserRole(row["role"]),
        branch_id=row["branch_id"],
    )


async def _hash(plain: str) -> str:
    async with _HASH_SEMAPHORE:
        return await asyncio.to_thread(hash_password, plain)


async def _verify(plain: str, hashed: str) -> bool:
    async with _HASH_SEMAPHORE:
        return await asyncio.to_thread(verify_password, plain, hashed)


@lru_cache(maxsize=1)
def _dummy_hash() -> str:
    # Used to keep login timing similar when the email does not exist.
    return hash_password("koma-timing-equalizer")


async def _issue_session(conn: asyncpg.Connection, row: asyncpg.Record) -> AuthSession:
    settings = get_settings()
    access = create_access_token(
        user_id=row["id"],
        role=row["role"],
        branch_id=row["branch_id"],
        token_version=int(row["token_version"]),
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


async def login(pool: asyncpg.Pool, payload: LoginRequest, ip_hmac: str) -> AuthSession:
    key = f"{ip_hmac}:{payload.email}"
    wait = login_throttle.retry_after(key)
    if wait is not None:
        raise_api_error(
            429,
            ErrorCode.RATE_LIMITED,
            "Too many failed login attempts. Try again later.",
            retry_after_sec=wait,
        )

    async with pool.acquire() as conn:
        row = await repo.get_user_by_email(conn, payload.email)

    stored_hash = row["password_hash"] if row is not None else _dummy_hash()
    password_ok = await _verify(payload.password, stored_hash)
    if row is None or row["is_anonymized"] or not password_ok:
        login_throttle.record_failure(key)
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Invalid email or password")

    login_throttle.reset(key)
    async with pool.acquire() as conn, conn.transaction():
        return await _issue_session(conn, row)


async def refresh_session(pool: asyncpg.Pool, raw_token: str | None) -> AuthSession:
    if not raw_token:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Refresh token missing")

    token_hash = hash_refresh_token(raw_token)
    outcome = "ok"
    session: AuthSession | None = None
    async with pool.acquire() as conn:
        async with conn.transaction():
            tok = await repo.get_refresh_token_for_update(conn, token_hash)
            if tok is None:
                outcome = "unknown"
            elif tok["revoked_at"] is not None:
                # Reuse of a rotated token = likely theft: kill every session of this user.
                outcome = "reused"
                await repo.revoke_all_refresh_tokens(conn, tok["user_id"])
                await repo.bump_token_version(conn, tok["user_id"])
            elif tok["expires_at"] <= datetime.now(UTC):
                outcome = "expired"
            else:
                user = await repo.get_user_by_id(conn, tok["user_id"])
                if user is None or user["is_anonymized"]:
                    outcome = "inactive"
                else:
                    await repo.revoke_refresh_token(conn, tok["id"])
                    session = await _issue_session(conn, user)
    # Raise only after the transaction commits, otherwise the revocation above would roll back.
    if outcome != "ok" or session is None:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Invalid or expired refresh token")
    return session


async def logout(pool: asyncpg.Pool, raw_token: str | None) -> None:
    if not raw_token:
        return
    async with pool.acquire() as conn:
        await repo.revoke_refresh_token_by_hash(conn, hash_refresh_token(raw_token))


async def get_me(pool: asyncpg.Pool, user: CurrentUser) -> UserPublic:
    async with pool.acquire() as conn:
        row = await repo.get_user_by_id(conn, user.user_id)
    if row is None or row["is_anonymized"]:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Session revoked or account inactive")
    return _to_public(row)


async def anonymize_account(
    pool: asyncpg.Pool, user: CurrentUser, payload: AnonymizeRequest
) -> None:
    async with pool.acquire() as conn:
        row = await repo.get_user_by_id(conn, user.user_id)
    if row is None or not await _verify(payload.password, row["password_hash"]):
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Password confirmation failed")
    async with pool.acquire() as conn, conn.transaction():
        await repo.anonymize_user(conn, user.user_id)