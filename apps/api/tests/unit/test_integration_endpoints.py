"""Unit tests for voucher validation and newsletter subscription endpoints."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import asyncpg
import pytest
from app.modules.orders import service as orders_service
from app.modules.orders.schemas import VoucherValidateRequest
from app.modules.reviews_cms import service as reviews_service
from app.modules.reviews_cms.schemas import (
    NewsletterSubscribeRequest,
    NewsletterUnsubscribeRequest,
)
from fastapi import HTTPException


class _DummyPool:
    def __init__(self, conn: Any) -> None:
        self._conn = conn

    @asynccontextmanager
    async def acquire(self) -> Any:
        yield self._conn


def _voucher_row(**overrides: Any) -> dict[str, Any]:
    now = datetime.now(UTC)
    base: dict[str, Any] = {
        "id": uuid4(),
        "code": "KOMA10",
        "is_active": True,
        "start_at": now - timedelta(days=1),
        "end_at": now + timedelta(days=7),
        "min_order_vnd": 200_000,
        "usage_limit": 100,
        "used_count": 5,
        "discount_type": "PERCENT",
        "discount_value": 10,
        "max_discount_vnd": 50_000,
    }
    base.update(overrides)
    return base


@pytest.mark.asyncio
async def test_validate_voucher_success() -> None:
    pool: Any = _DummyPool(object())
    with patch(
        "app.modules.orders.repo.get_voucher_by_code",
        new=AsyncMock(return_value=_voucher_row()),
    ):
        res = await orders_service.validate_voucher(
            pool, VoucherValidateRequest(code=" koma10 ", subtotal_vnd=400_000)
        )
    assert res.valid is True
    assert res.code == "KOMA10"
    assert res.discount_vnd == 40_000
    assert res.message is None


@pytest.mark.asyncio
async def test_validate_voucher_not_found() -> None:
    pool: Any = _DummyPool(object())
    with patch("app.modules.orders.repo.get_voucher_by_code", new=AsyncMock(return_value=None)):
        res = await orders_service.validate_voucher(
            pool, VoucherValidateRequest(code="NOPE", subtotal_vnd=300_000)
        )
    assert res.valid is False
    assert res.discount_vnd == 0
    assert res.message is not None


@pytest.mark.asyncio
async def test_validate_voucher_min_order_and_limit() -> None:
    pool: Any = _DummyPool(object())
    with patch(
        "app.modules.orders.repo.get_voucher_by_code",
        new=AsyncMock(return_value=_voucher_row(min_order_vnd=500_000)),
    ):
        res = await orders_service.validate_voucher(
            pool, VoucherValidateRequest(code="KOMA10", subtotal_vnd=250_000)
        )
    assert res.valid is False
    assert "500,000" in (res.message or "")

    with patch(
        "app.modules.orders.repo.get_voucher_by_code",
        new=AsyncMock(return_value=_voucher_row(usage_limit=5, used_count=5)),
    ):
        res2 = await orders_service.validate_voucher(
            pool, VoucherValidateRequest(code="KOMA10", subtotal_vnd=400_000)
        )
    assert res2.valid is False
    assert res2.discount_vnd == 0


@pytest.mark.asyncio
async def test_subscribe_newsletter_success() -> None:
    pool: Any = _DummyPool(object())
    sub_id = uuid4()
    with patch(
        "app.modules.reviews_cms.repo.insert_newsletter_subscriber",
        new=AsyncMock(return_value=sub_id),
    ):
        res = await reviews_service.subscribe_newsletter(
            pool,
            payload=NewsletterSubscribeRequest(
                email="  Buyer@Koma.VN ", marketing_opt_in=True, source="footer"
            ),
            ip_hmac="abc123",
        )
    assert res.id == sub_id
    assert res.email == "buyer@koma.vn"
    assert res.subscribed is True


@pytest.mark.asyncio
async def test_subscribe_newsletter_requires_opt_in_and_handles_duplicate() -> None:
    pool: Any = _DummyPool(object())
    with pytest.raises(HTTPException) as exc_opt:
        await reviews_service.subscribe_newsletter(
            pool,
            payload=NewsletterSubscribeRequest(email="buyer@koma.vn", marketing_opt_in=False),
            ip_hmac="abc123",
        )
    assert exc_opt.value.status_code == 422

    with (
        patch(
            "app.modules.reviews_cms.repo.insert_newsletter_subscriber",
            new=AsyncMock(side_effect=asyncpg.UniqueViolationError("duplicate")),
        ),
        pytest.raises(HTTPException) as exc_dup,
    ):
        await reviews_service.subscribe_newsletter(
            pool,
            payload=NewsletterSubscribeRequest(email="buyer@koma.vn", marketing_opt_in=True),
            ip_hmac="abc123",
        )
    assert exc_dup.value.status_code == 409


@pytest.mark.asyncio
async def test_unsubscribe_newsletter_and_repo_columns() -> None:
    import inspect

    from app.modules.reviews_cms import repo as reviews_repo

    sql_src = inspect.getsource(reviews_repo.insert_newsletter_subscriber)
    assert "source" not in sql_src

    pool: Any = _DummyPool(object())
    with patch(
        "app.modules.reviews_cms.repo.unsubscribe_newsletter_subscriber",
        new=AsyncMock(return_value=True),
    ) as mock_unsub:
        res = await reviews_service.unsubscribe_newsletter(
            pool,
            payload=NewsletterUnsubscribeRequest(email="  Buyer@Koma.VN "),
        )
    assert res.email == "buyer@koma.vn"
    assert res.unsubscribed is True
    mock_unsub.assert_awaited_once()

    with pytest.raises(HTTPException) as exc_bad:
        await reviews_service.unsubscribe_newsletter(
            pool,
            payload=NewsletterUnsubscribeRequest(email="invalid-email"),
        )
    assert exc_bad.value.status_code == 422
