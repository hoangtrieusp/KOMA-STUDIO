"""Unit tests for bounded-memory rate limiter (Security Rubric A)."""

from __future__ import annotations

from app.core.rate_limit import BoundedRateLimiter


def test_rate_limiter_enforces_window_and_retry_after() -> None:
    limiter = BoundedRateLimiter(max_requests=2, window_seconds=10, max_keys=16)

    assert limiter.check("k1", now=100.0) == (True, 0)
    assert limiter.check("k1", now=101.0) == (True, 0)
    allowed, retry_after = limiter.check("k1", now=102.0)
    assert not allowed
    assert retry_after == 8

    # After the first request expires at t=110.0, key is allowed again
    assert limiter.check("k1", now=110.1) == (True, 0)


def test_rate_limiter_evicts_oldest_key_to_bound_memory() -> None:
    limiter = BoundedRateLimiter(max_requests=5, window_seconds=60, max_keys=2)
    limiter.check("a", now=1.0)
    limiter.check("b", now=2.0)
    limiter.check("c", now=3.0)
    assert len(limiter._buckets) == 2
    assert "a" not in limiter._buckets
