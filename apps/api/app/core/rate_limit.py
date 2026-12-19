"""Bounded-memory in-process rate limiter for Render Free (512 MB RAM).

Keys requests by privacy-safe ``get_client_ip_hmac(request)`` (never raw IPs)
and enforces a strict ``max_keys`` LRU cap so memory usage stays O(1) bounded.
"""

from __future__ import annotations

import math
import time
from collections import OrderedDict, deque
from collections.abc import Awaitable, Callable

from fastapi import Request
from koma_contracts import ErrorCode

from app.core.deps import get_client_ip_hmac, raise_api_error


class BoundedRateLimiter:
    """Sliding-window rate limiter with strict key count cap."""

    def __init__(
        self,
        *,
        max_requests: int,
        window_seconds: int,
        max_keys: int = 4096,
    ) -> None:
        if max_requests <= 0 or window_seconds <= 0 or max_keys <= 0:
            raise ValueError("Rate limiter parameters must be positive integers")
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._buckets: OrderedDict[str, deque[float]] = OrderedDict()

    def check(self, key: str, *, now: float | None = None) -> tuple[bool, int]:
        """Return ``(allowed, retry_after_sec)`` for ``key``."""
        ts = time.monotonic() if now is None else now
        cutoff = ts - self.window_seconds

        bucket = self._buckets.get(key)
        if bucket is None:
            if len(self._buckets) >= self.max_keys:
                self._buckets.popitem(last=False)
            bucket = deque()
            self._buckets[key] = bucket
        else:
            self._buckets.move_to_end(key)

        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= self.max_requests:
            retry_after = max(1, math.ceil(bucket[0] + self.window_seconds - ts))
            return False, retry_after

        bucket.append(ts)
        return True, 0

    def reset(self) -> None:
        self._buckets.clear()


def create_rate_limiter(
    *,
    key_prefix: str,
    max_requests: int = 60,
    window_seconds: int = 60,
    max_keys: int = 4096,
) -> Callable[[Request], Awaitable[None]]:
    """Build a FastAPI dependency enforcing per-IP-HMAC rate limits."""
    limiter = BoundedRateLimiter(
        max_requests=max_requests,
        window_seconds=window_seconds,
        max_keys=max_keys,
    )

    async def _dependency(request: Request) -> None:
        ip_hmac = get_client_ip_hmac(request)
        allowed, retry_after = limiter.check(f"{key_prefix}:{ip_hmac}")
        if not allowed:
            raise_api_error(
                429,
                ErrorCode.RATE_LIMITED,
                "Too many requests; please retry later",
                retry_after_sec=retry_after,
            )

    return _dependency
