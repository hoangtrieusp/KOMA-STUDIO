import re
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from app.modules.catalog.schemas import VariantLookup
from koma_contracts import VndAmount
from pydantic import BaseModel, Field, field_validator

_VN_PHONE_RE = re.compile(r"^(\+?84|0)[0-9]{8,10}$")

CounterMethod = Literal["CASH", "POS_QR"]
ItemCondition = Literal["NEW", "OPENED", "DEFECTIVE"]


class ModulePingResponse(BaseModel):
    module: str
    status: str = "operational"
    sample_price_vnd: VndAmount = 15000


class PosScanResponse(VariantLookup):
    warehouse_id: UUID
    available_qty: int


class PosProductListResponse(BaseModel):
    warehouse_id: UUID
    warehouse_code: str
    items: list[PosScanResponse]


class PosOrderItemIn(BaseModel):
    variant_id: UUID
    qty: int = Field(ge=1, le=20)


class PosOrderRequest(BaseModel):
    idempotency_key: str = Field(min_length=8, max_length=64)
    items: list[PosOrderItemIn] = Field(min_length=1, max_length=50)
    payment_method: CounterMethod
    voucher_code: str | None = Field(default=None, max_length=32)
    # Only SUPER_ADMIN may choose a branch; staff sending another branch get 403.
    warehouse_id: UUID | None = None
    customer_phone: str | None = Field(default=None, max_length=20)

    @field_validator("customer_phone")
    @classmethod
    def _normalize_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = re.sub(r"[\s.\-()]+", "", value.strip())
        if not cleaned:
            return None
        if not _VN_PHONE_RE.fullmatch(cleaned):
            raise ValueError("Số điện thoại khách hàng không hợp lệ (VD: 0901234567).")
        return cleaned


class PosOrderLine(BaseModel):
    order_item_id: UUID
    variant_id: UUID
    sku: str
    product_name: str
    qty: int
    unit_price_vnd: VndAmount
    discount_vnd: VndAmount


class PosOrderResponse(BaseModel):
    order_id: UUID
    order_code: str
    warehouse_id: UUID
    status: str
    payment_status: str
    payment_method: CounterMethod
    subtotal_vnd: VndAmount
    discount_vnd: VndAmount
    total_vnd: VndAmount
    paid_at: datetime
    receipt_signature: str
    receipt_pdf_path: str
    customer_phone: str | None = None
    items: list[PosOrderLine]
    replayed: bool = False


class PosExchangeItemIn(BaseModel):
    order_item_id: UUID
    qty: int = Field(ge=1, le=20)
    condition: ItemCondition = "NEW"
    exchange_variant_id: UUID | None = None


class PosExchangeRequest(BaseModel):
    idempotency_key: str = Field(min_length=8, max_length=64)
    reason: str = Field(min_length=1, max_length=300)
    items: list[PosExchangeItemIn] = Field(min_length=1, max_length=50)
    # Used only when the customer has to pay a price difference.
    payment_method: CounterMethod = "CASH"


class PosExchangeResponse(BaseModel):
    exchange_id: UUID
    order_id: UUID
    type: Literal["RETURN", "EXCHANGE"]
    refund_vnd: VndAmount
    surcharge_vnd: VndAmount
    order_status: str
    payment_status: str
    replayed: bool = False


class ShiftPayment(BaseModel):
    method: str
    amount_vnd: VndAmount


class ShiftSummaryResponse(BaseModel):
    business_date: date
    warehouse_id: UUID
    scope: Literal["SELF", "BRANCH"]
    order_count: int
    gross_vnd: VndAmount
    discount_vnd: VndAmount
    sales_vnd: VndAmount
    payments: list[ShiftPayment]
    return_count: int
    exchange_count: int
    surcharge_vnd: VndAmount
    refund_vnd: VndAmount
    net_collected_vnd: int
