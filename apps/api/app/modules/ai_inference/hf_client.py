"""Async HTTP proxy client for M1 Multimodal Retrieval hosted on HF Spaces Free."""

from __future__ import annotations

import math
from typing import Any

import httpx

from app.modules.ai_inference.circuit_breaker import AsyncCircuitBreaker

EMBEDDING_DIM = 768


class UpstreamUnavailableError(Exception):
    """Raised when HF Space is not configured, circuit-open, timed out, or 5xx."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def validate_and_normalize_embedding(raw: Any) -> list[float]:
    if not isinstance(raw, list) or len(raw) != EMBEDDING_DIM:
        raise UpstreamUnavailableError("invalid_embedding_shape")
    vec: list[float] = []
    norm_sq = 0.0
    for item in raw:
        if isinstance(item, bool) or not isinstance(item, (int, float)):
            raise UpstreamUnavailableError("invalid_embedding_element")
        val = float(item)
        if not math.isfinite(val):
            raise UpstreamUnavailableError("non_finite_embedding")
        vec.append(val)
        norm_sq += val * val
    if norm_sq <= 0.0:
        raise UpstreamUnavailableError("zero_norm_embedding")
    inv_norm = 1.0 / math.sqrt(norm_sq)
    return [v * inv_norm for v in vec]


class M1HuggingFaceClient:
    def __init__(
        self,
        *,
        base_url: str | None,
        token: str | None,
        http_client: httpx.AsyncClient,
        breaker: AsyncCircuitBreaker,
    ) -> None:
        self._base_url = base_url.rstrip("/") if base_url else None
        self._token = token
        self._client = http_client
        self._breaker = breaker

    def _headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        return headers

    async def encode_text(self, query: str) -> list[float]:
        if not self._base_url:
            raise UpstreamUnavailableError("not_configured")
        if not await self._breaker.allow_request():
            raise UpstreamUnavailableError("circuit_open")

        try:
            resp = await self._client.post(
                f"{self._base_url}/v1/encode/text",
                json={"text": query},
                headers=self._headers(),
            )
            if resp.status_code >= 500:
                await self._breaker.record_failure()
                raise UpstreamUnavailableError("upstream_unavailable")
            if resp.status_code >= 400:
                raise UpstreamUnavailableError("upstream_bad_request")
            body = resp.json()
            vec = validate_and_normalize_embedding(body.get("embedding"))
        except UpstreamUnavailableError:
            raise
        except httpx.TimeoutException as exc:
            await self._breaker.record_failure()
            raise UpstreamUnavailableError("upstream_timeout") from exc
        except (httpx.HTTPError, ValueError) as exc:
            await self._breaker.record_failure()
            raise UpstreamUnavailableError("upstream_unavailable") from exc

        await self._breaker.record_success()
        return vec

    async def encode_image(self, image_bytes: bytes, mime_type: str) -> list[float]:
        if not self._base_url:
            raise UpstreamUnavailableError("not_configured")
        if not await self._breaker.allow_request():
            raise UpstreamUnavailableError("circuit_open")

        ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}.get(mime_type, "bin")
        try:
            resp = await self._client.post(
                f"{self._base_url}/v1/encode/image",
                files={"file": (f"query.{ext}", image_bytes, mime_type)},
                headers=self._headers(),
            )
            if resp.status_code >= 500:
                await self._breaker.record_failure()
                raise UpstreamUnavailableError("upstream_unavailable")
            if resp.status_code >= 400:
                raise UpstreamUnavailableError("upstream_bad_request")
            body = resp.json()
            vec = validate_and_normalize_embedding(body.get("embedding"))
        except UpstreamUnavailableError:
            raise
        except httpx.TimeoutException as exc:
            await self._breaker.record_failure()
            raise UpstreamUnavailableError("upstream_timeout") from exc
        except (httpx.HTTPError, ValueError) as exc:
            await self._breaker.record_failure()
            raise UpstreamUnavailableError("upstream_unavailable") from exc

        await self._breaker.record_success()
        return vec
