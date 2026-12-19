"""Lightweight in-memory Circuit Breaker for upstream AI proxy (HF Spaces Free)."""

from __future__ import annotations

import asyncio
import time
from typing import Literal

BreakerState = Literal["CLOSED", "OPEN", "HALF_OPEN"]


class AsyncCircuitBreaker:
    """Async-safe single-flight circuit breaker using monotonic clock."""

    def __init__(
        self,
        *,
        name: str = "m1_hf_space",
        failure_threshold: int = 3,
        cooldown_sec: float = 60.0,
    ) -> None:
        self.name = name
        self.failure_threshold = max(1, failure_threshold)
        self.cooldown_sec = max(1.0, cooldown_sec)
        self._lock = asyncio.Lock()
        self._state: BreakerState = "CLOSED"
        self._failure_count = 0
        self._opened_at: float | None = None
        self._probe_in_flight = False

    @property
    def state(self) -> BreakerState:
        return self._state

    @property
    def failure_count(self) -> int:
        return self._failure_count

    async def allow_request(self) -> bool:
        async with self._lock:
            if self._state == "CLOSED":
                return True
            if self._state == "OPEN":
                now = time.monotonic()
                if self._opened_at is not None and (now - self._opened_at) >= self.cooldown_sec:
                    self._state = "HALF_OPEN"
                    self._probe_in_flight = True
                    return True
                return False
            # HALF_OPEN: single-flight probe only
            if not self._probe_in_flight:
                self._probe_in_flight = True
                return True
            return False

    async def record_success(self) -> None:
        async with self._lock:
            self._state = "CLOSED"
            self._failure_count = 0
            self._opened_at = None
            self._probe_in_flight = False

    async def record_failure(self) -> None:
        async with self._lock:
            if self._state == "HALF_OPEN":
                self._state = "OPEN"
                self._opened_at = time.monotonic()
                self._probe_in_flight = False
                return
            self._failure_count += 1
            if self._failure_count >= self.failure_threshold:
                self._state = "OPEN"
                self._opened_at = time.monotonic()

    async def reset(self) -> None:
        async with self._lock:
            self._state = "CLOSED"
            self._failure_count = 0
            self._opened_at = None
            self._probe_in_flight = False
