"""Tests for Wave 7 (PR #78): device_type & utm_campaign breakdowns in BI Funnel API."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import date
from typing import Any, cast

import asyncpg
import pytest
from app.modules.analytics_bi import service
from app.modules.analytics_bi.repo import AnalyticsBIRepo


class _StubPool:
    def __init__(self, conn: object) -> None:
        self._conn = conn

    @asynccontextmanager
    async def acquire(self):
        yield self._conn


@pytest.mark.asyncio
async def test_funnel_analytics_returns_device_and_campaign_breakdowns(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _totals(self: AnalyticsBIRepo, **_kw: Any) -> dict[str, int]:
        return {
            "page_views": 1000,
            "product_views": 480,
            "add_to_carts": 120,
            "begin_checkouts": 60,
            "purchases": 30,
        }

    async def _utm(self: AnalyticsBIRepo, **_kw: Any) -> list[dict[str, Any]]:
        return [
            {
                "utm_source": "facebook",
                "page_views": 600,
                "product_views": 300,
                "add_to_carts": 80,
                "begin_checkouts": 40,
                "purchases": 20,
            }
        ]

    async def _daily(self: AnalyticsBIRepo, **_kw: Any) -> list[dict[str, Any]]:
        return [
            {
                "event_date": date(2026, 12, 25),
                "page_views": 1000,
                "product_views": 480,
                "add_to_carts": 120,
                "begin_checkouts": 60,
                "purchases": 30,
            }
        ]

    async def _affiliates(self: AnalyticsBIRepo, **_kw: Any) -> list[dict[str, Any]]:
        return []

    async def _devices(self: AnalyticsBIRepo, **_kw: Any) -> list[dict[str, Any]]:
        return [
            {"device_type": "mobile", "events": 750, "sessions": 420, "purchases": 21},
            {"device_type": "desktop", "events": 200, "sessions": 120, "purchases": 8},
            {"device_type": "tablet", "events": 50, "sessions": 30, "purchases": 1},
        ]

    async def _campaigns(self: AnalyticsBIRepo, **_kw: Any) -> list[dict[str, Any]]:
        return [
            {
                "utm_campaign": "tet_sale_2027",
                "utm_source": "facebook",
                "page_views": 400,
                "product_views": 220,
                "add_to_carts": 60,
                "begin_checkouts": 30,
                "purchases": 16,
            }
        ]

    async def _ropo(self: AnalyticsBIRepo, **_kw: Any) -> None:
        return None

    async def _ropo_branch(self: AnalyticsBIRepo, **_kw: Any) -> list[dict[str, Any]]:
        return []

    monkeypatch.setattr(AnalyticsBIRepo, "fetch_funnel_totals", _totals)
    monkeypatch.setattr(AnalyticsBIRepo, "fetch_funnel_utm_breakdown", _utm)
    monkeypatch.setattr(AnalyticsBIRepo, "fetch_daily_funnel", _daily)
    monkeypatch.setattr(AnalyticsBIRepo, "fetch_affiliate_partners", _affiliates)
    monkeypatch.setattr(AnalyticsBIRepo, "fetch_device_breakdown", _devices)
    monkeypatch.setattr(AnalyticsBIRepo, "fetch_utm_campaign_breakdown", _campaigns)
    monkeypatch.setattr(AnalyticsBIRepo, "fetch_ropo_summary", _ropo)
    monkeypatch.setattr(AnalyticsBIRepo, "fetch_ropo_branch_breakdown", _ropo_branch)

    resp = await service.get_funnel_analytics(
        cast(asyncpg.Pool, _StubPool(object())),
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 26),
        utm_source=None,
    )

    assert len(resp.device_breakdown) == 3
    assert resp.device_breakdown[0].device_type == "mobile"
    assert resp.device_breakdown[0].share_pct == 75.0
    assert resp.device_breakdown[1].share_pct == 20.0
    assert resp.device_breakdown[2].share_pct == 5.0

    assert len(resp.utm_campaign_breakdown) == 1
    camp = resp.utm_campaign_breakdown[0]
    assert camp.utm_campaign == "tet_sale_2027"
    assert camp.utm_source == "facebook"
    assert camp.purchases == 16
    assert camp.conversion_rate_pct == 4.0
