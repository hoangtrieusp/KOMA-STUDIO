"""Pydantic schemas for the inventory module."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel, Field, model_validator


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


# --- Warehouses ---
class WarehouseOut(BaseModel):
    id: UUID
    code: str
    name: str
    is_hub: bool = False


class WarehouseListResponse(BaseModel):
    items: list[WarehouseOut]


# --- Balances ---
StockStatusFilter = Literal["ALERT", "LOW_STOCK", "OUT_OF_STOCK", "IN_STOCK"]


class BalanceOut(BaseModel):
    variant_id: UUID
    warehouse_id: UUID
    warehouse_code: str
    warehouse_name: str | None = None
    sku: str
    product_name: str | None = None
    color: str | None = None
    size: str | None = None
    on_hand: int
    reserved: int
    available: int


class BalanceListResponse(BaseModel):
    items: list[BalanceOut]
    total: int
    page: int
    page_size: int


# --- Transfers ---
class TransferItemIn(BaseModel):
    variant_id: UUID
    qty: int = Field(ge=1, le=100_000)


class TransferCreateRequest(BaseModel):
    from_warehouse_id: UUID
    to_warehouse_id: UUID
    items: list[TransferItemIn] = Field(min_length=1, max_length=100)
    note: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def _unique_variants(self) -> "TransferCreateRequest":
        ids = [i.variant_id for i in self.items]
        if len(ids) != len(set(ids)):
            raise ValueError("items must not contain duplicate variant_id")
        return self


class DispatchItemIn(BaseModel):
    variant_id: UUID
    qty_shipped: int = Field(ge=1, le=100_000)


class TransferDispatchRequest(BaseModel):
    """Optional per-item override; omitted variants ship their full requested qty."""

    items: list[DispatchItemIn] | None = Field(default=None, max_length=100)


class ReceiveItemIn(BaseModel):
    variant_id: UUID
    qty_received: int = Field(ge=0, le=100_000)
    qty_damaged: int = Field(default=0, ge=0, le=100_000)
    note: str = Field(default="", max_length=200)


class TransferReceiveRequest(BaseModel):
    """Optional per-item counts; omitted variants are treated as fully received (all good)."""

    items: list[ReceiveItemIn] | None = Field(default=None, max_length=100)
    note: str = Field(default="", max_length=300)


class TransferItemOut(BaseModel):
    variant_id: UUID
    sku: str
    qty_requested: int
    qty_shipped: int
    qty_received: int
    qty_damaged: int


class TransferOut(BaseModel):
    id: UUID
    transfer_code: str | None = None
    status: str
    from_warehouse_id: UUID
    from_warehouse_code: str
    to_warehouse_id: UUID
    to_warehouse_code: str
    note: str = ""
    created_at: datetime
    shipped_at: datetime | None = None
    received_at: datetime | None = None
    items: list[TransferItemOut]


class TransferListResponse(BaseModel):
    items: list[TransferOut]
    total: int
    page: int
    page_size: int


# --- Adjustments ---
AdjustmentReason = Literal[
    "CYCLE_COUNT",
    "DAMAGE_QUARANTINE",
    "QUARANTINE_RELEASE",
    "QUARANTINE_WRITE_OFF",
    "SHRINKAGE",
    "FOUND_STOCK",
    "CORRECTION",
]


class AdjustmentRequest(BaseModel):
    warehouse_id: UUID
    variant_id: UUID
    delta_qty: int = Field(ge=-100_000, le=100_000, description="Non-zero; negative = remove")
    reason_code: AdjustmentReason
    note: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def _non_zero(self) -> "AdjustmentRequest":
        if self.delta_qty == 0:
            raise ValueError("delta_qty must not be 0")
        return self


class AdjustmentResponse(BaseModel):
    adjustment_id: UUID
    idempotent_replay: bool
    warehouse_id: UUID
    variant_id: UUID
    delta_qty: int
    reason_code: str
    quarantine_warehouse_id: UUID | None = None
    on_hand: int | None = None  # absent on idempotent replay
    available: int | None = None
