"""Pydantic schemas for the inventory module."""

from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class BalanceOut(BaseModel):
    variant_id: UUID
    warehouse_id: UUID
    warehouse_code: str
    sku: str
    on_hand: int
    reserved: int
    available: int


class BalanceListResponse(BaseModel):
    items: list[BalanceOut]
    total: int
    page: int
    page_size: int