"""PR #77 unit tests: stores, multi-select catalog, PDP stock, tracking, POS phone."""

from __future__ import annotations

from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from app.modules.admin_ops.schemas import AdminOrderStatusUpdateRequest
from app.modules.admin_ops.service import _clean_tracking_url
from app.modules.catalog import service as catalog_service
from app.modules.pos.schemas import PosOrderItemIn, PosOrderRequest
from fastapi import HTTPException
from pydantic import ValidationError


class _FakePool:
    def __init__(self, conn: object) -> None:
        self._conn = conn

    @asynccontextmanager
    async def acquire(self):  # noqa: ANN201
        yield self._conn


@pytest.mark.anyio
async def test_list_stores_hides_hub_by_default_and_exposes_phone_and_city() -> None:
    rows = [
        {
            "id": uuid4(),
            "code": "HUB-HCM",
            "name": "Kho tổng TP.HCM",
            "is_hub": True,
            "address": "KCN Tân Bình, TP.HCM",
            "latitude": 10.81,
            "longitude": 106.63,
            "opening_hours": "08:00-17:00",
        },
        {
            "id": uuid4(),
            "code": "HCM-Q1",
            "name": "KOMA Quận 1",
            "is_hub": False,
            "address": "123 Lê Lợi, Quận 1, TP.HCM",
            "latitude": 10.77,
            "longitude": 106.70,
            "opening_hours": "09:00-22:00",
        },
        {
            "id": uuid4(),
            "code": "HCM-TD",
            "name": "KOMA Thủ Đức",
            "is_hub": False,
            "address": "240 Võ Văn Ngân, Thủ Đức, TP.HCM",
            "latitude": 10.85,
            "longitude": 106.76,
            "opening_hours": "09:00-22:00",
        },
        {
            "id": uuid4(),
            "code": "HN-CG",
            "name": "KOMA Cầu Giấy",
            "is_hub": False,
            "address": "88 Cầu Giấy, Hà Nội",
            "latitude": 21.03,
            "longitude": 105.80,
            "opening_hours": "09:00-22:00",
        },
    ]
    pool = _FakePool(object())
    with patch("app.modules.catalog.repo.list_stores", new=AsyncMock(return_value=rows)):
        res = await catalog_service.list_stores(pool, None, None)  # type: ignore[arg-type]
        assert [s.code for s in res.items] == ["HCM-Q1", "HCM-TD", "HN-CG"]
        assert all(not s.is_hub for s in res.items)
        assert res.items[0].phone == "028 3822 6868"
        assert res.items[0].city == "TP. Hồ Chí Minh"

        # City + BOPIS filter
        bopis = await catalog_service.list_stores(
            pool, None, None, city="hcm", supports_bopis=True  # type: ignore[arg-type]
        )
        assert [s.code for s in bopis.items] == ["HCM-TD"]

        # Explicit include_hubs=True restores HUB-HCM
        with_hubs = await catalog_service.list_stores(
            pool, None, None, include_hubs=True  # type: ignore[arg-type]
        )
        assert "HUB-HCM" in [s.code for s in with_hubs.items]


def test_split_csv_filter_normalizes_and_deduplicates() -> None:
    assert catalog_service._split_csv_filter("M, L, m , ", lower=True) == ["m", "l"]
    assert catalog_service._split_csv_filter("ao-thun,ao-so-mi") == ["ao-thun", "ao-so-mi"]
    assert catalog_service._split_csv_filter("  ,  ") is None
    assert catalog_service._split_csv_filter(None) is None


def test_size_guide_inferred_by_category() -> None:
    tops = catalog_service._build_size_guide("Áo thun nam", "ao-thun")
    assert tops.category_group == "tops"
    assert any(r.size == "M" and r.chest_cm for r in tops.rows)

    bottoms = catalog_service._build_size_guide("Quần tây ống suông", "quan-tay")
    assert bottoms.category_group == "bottoms"
    assert any(r.size == "M" and r.hip_cm for r in bottoms.rows)

    acc = catalog_service._build_size_guide("Phụ kiện túi tote", "phu-kien")
    assert acc.category_group == "accessories"
    assert acc.rows[0].size == "FREE"


@pytest.mark.anyio
async def test_get_product_store_availability_groups_branches_and_status() -> None:
    pid = uuid4()
    w1, w2 = uuid4(), uuid4()
    v1, v2 = uuid4(), uuid4()
    product_row = {"id": pid, "slug": "ao-thun-basic"}
    avail_rows = [
        {
            "warehouse_id": w1,
            "warehouse_code": "HCM-TD",
            "warehouse_name": "KOMA Thủ Đức",
            "address": "240 Võ Văn Ngân",
            "opening_hours": "09:00-22:00",
            "variant_id": v1,
            "sku": "KOMA-001-1-M",
            "color": "Đen",
            "size": "M",
            "available_qty": 8,
        },
        {
            "warehouse_id": w1,
            "warehouse_code": "HCM-TD",
            "warehouse_name": "KOMA Thủ Đức",
            "address": "240 Võ Văn Ngân",
            "opening_hours": "09:00-22:00",
            "variant_id": v2,
            "sku": "KOMA-001-1-L",
            "color": "Đen",
            "size": "L",
            "available_qty": 2,
        },
        {
            "warehouse_id": w2,
            "warehouse_code": "HN-CG",
            "warehouse_name": "KOMA Cầu Giấy",
            "address": "88 Cầu Giấy",
            "opening_hours": "09:00-22:00",
            "variant_id": v1,
            "sku": "KOMA-001-1-M",
            "color": "Đen",
            "size": "M",
            "available_qty": 0,
        },
    ]
    pool = _FakePool(object())
    with (
        patch(
            "app.modules.catalog.repo.get_product_by_slug",
            new=AsyncMock(return_value=product_row),
        ),
        patch(
            "app.modules.catalog.repo.get_product_store_availability",
            new=AsyncMock(return_value=avail_rows),
        ),
    ):
        res = await catalog_service.get_product_store_availability(
            pool, "ao-thun-basic"  # type: ignore[arg-type]
        )
    assert res.slug == "ao-thun-basic"
    assert len(res.branches) == 2
    td, cg = res.branches
    assert td.supports_bopis is True
    assert td.phone == "028 3722 8686"
    assert td.total_available == 10
    assert td.stock_status == "IN_STOCK"
    assert td.variants[1].stock_status == "LOW_STOCK"
    assert cg.supports_bopis is False
    assert cg.total_available == 0
    assert cg.stock_status == "OUT_OF_STOCK"


def test_tracking_url_validation_and_schema() -> None:
    req = AdminOrderStatusUpdateRequest(
        status="SHIPPING",
        carrier_name="GHN",
        tracking_code="GHN8829103",
        tracking_url="https://donhang.ghn.vn/?order_code=GHN8829103",
        estimated_delivery_date="2026-12-28",
    )
    assert req.carrier_name == "GHN"
    assert _clean_tracking_url(req.tracking_url) == "https://donhang.ghn.vn/?order_code=GHN8829103"
    with pytest.raises(HTTPException) as exc:
        _clean_tracking_url("javascript:alert(1)")
    assert exc.value.status_code == 422


def test_pos_customer_phone_validation() -> None:
    valid = PosOrderRequest(
        idempotency_key="pos-sale-0001",
        items=[PosOrderItemIn(variant_id=uuid4(), qty=1)],
        payment_method="CASH",
        customer_phone="090 123-4567",
    )
    assert valid.customer_phone == "0901234567"

    empty = PosOrderRequest(
        idempotency_key="pos-sale-0002",
        items=[PosOrderItemIn(variant_id=uuid4(), qty=1)],
        payment_method="CASH",
        customer_phone="   ",
    )
    assert empty.customer_phone is None

    with pytest.raises(ValidationError):
        PosOrderRequest(
            idempotency_key="pos-sale-0003",
            items=[PosOrderItemIn(variant_id=uuid4(), qty=1)],
            payment_method="CASH",
            customer_phone="abc123",
        )
