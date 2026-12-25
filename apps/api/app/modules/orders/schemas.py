"""Pydantic schemas for the orders module."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel, Field


class ModulePingResponse(BaseModel):
    module: str
    status: str = "operational"
    sample_price_vnd: VndAmount = 15000


# --- Cart ---
class CartItemIn(BaseModel):
    variant_id: UUID
    qty: int = Field(ge=1, le=20)


class CartUpsertRequest(BaseModel):
    """PUT /cart/items replaces the whole cart; omit a variant to remove it."""

    items: list[CartItemIn] = Field(max_length=50)


class CartItemOut(BaseModel):
    variant_id: UUID
    sku: str
    product_name: str
    color: str | None = None
    size: str | None = None
    qty: int
    unit_price_vnd: VndAmount
    line_total_vnd: VndAmount
    image_key: str | None = None


class CartResponse(BaseModel):
    items: list[CartItemOut]
    subtotal_vnd: VndAmount
    discount_vnd: VndAmount = 0
    total_vnd: VndAmount
    voucher_code: str | None = None


class VoucherValidateRequest(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    subtotal_vnd: VndAmount = Field(ge=0)


class VoucherValidateResponse(BaseModel):
    valid: bool
    code: str
    discount_vnd: VndAmount = 0
    message: str | None = None


class PublicVoucherItem(BaseModel):
    code: str
    discount_type: Literal["PERCENT", "FIXED"] | str
    discount_value: int
    min_order_vnd: VndAmount = 0
    max_discount_vnd: VndAmount | None = None
    start_at: datetime
    end_at: datetime
    usage_limit: int | None = None
    used_count: int = 0


class PublicVoucherListResponse(BaseModel):
    server_now: datetime
    items: list[PublicVoucherItem]


# --- Checkout ---
class CheckoutRequest(BaseModel):
    fulfillment: Literal["DELIVERY", "BOPIS"]
    pickup_warehouse_id: UUID | None = None  # required for BOPIS (HCM-TD)
    payment_method: Literal["PAYOS", "COD"]
    voucher_code: str | None = Field(default=None, max_length=32)
    receiver_name: str = Field(min_length=1, max_length=120)
    shipping_address: str | None = Field(default=None, max_length=300)  # required for DELIVERY
    utm_source: str | None = Field(default=None, max_length=100)
    utm_medium: str | None = Field(default=None, max_length=100)
    utm_campaign: str | None = Field(default=None, max_length=100)
    ref_code: str | None = Field(default=None, max_length=64)
    email_marketing_opt_in: bool = False  # PDPL: never pre-ticked


class CheckoutResponse(BaseModel):
    order_id: UUID
    order_code: str
    status: str
    payment_status: str
    payment_method: str
    subtotal_vnd: VndAmount
    discount_vnd: VndAmount
    shipping_fee_vnd: VndAmount
    total_vnd: VndAmount
    reservation_expires_at: datetime | None = None


# --- Orders ---
class OrderItemOut(BaseModel):
    id: UUID
    variant_id: UUID
    sku: str
    product_name: str
    qty: int
    unit_price_vnd: VndAmount
    line_total_vnd: VndAmount


class OrderSummary(BaseModel):
    id: UUID
    order_code: str
    channel: str
    status: str
    payment_status: str
    total_vnd: VndAmount
    created_at: datetime
    carrier_name: str | None = None
    tracking_code: str | None = None
    tracking_url: str | None = None
    estimated_delivery_date: str | None = None


class OrderListResponse(BaseModel):
    items: list[OrderSummary]
    total: int
    page: int
    page_size: int


class OrderDetail(OrderSummary):
    fulfillment_method: str
    items: list[OrderItemOut]
    subtotal_vnd: VndAmount
    discount_vnd: VndAmount
    shipping_fee_vnd: VndAmount
    voucher_code: str | None = None
    warehouse_code: str
    paid_at: datetime | None = None
    has_receipt_signature: bool = False


class ReceiptVerifyResponse(BaseModel):
    order_code: str
    valid: bool
    signature_version: str | None = None
    signature_fingerprint: str | None = None
    total_vnd: VndAmount | None = None
    paid_at: datetime | None = None
    channel: str | None = None
    warehouse_code: str | None = None
    document_notice: str = (
        "Chứng từ điện tử nội bộ có chữ ký số HMAC-SHA256 "
        "(không thay thế hóa đơn GTGT có mã CQT theo Nghị định 254/2026/NĐ-CP)."
    )


class CancelOrderRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=300)


class ReturnItemIn(BaseModel):
    order_item_id: UUID
    qty: int = Field(ge=1, le=100)
    condition: Literal["NEW", "OPENED", "DEFECTIVE"] = "NEW"


class ReturnOrderRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=300)
    is_defective: bool = False
    items: list[ReturnItemIn] = Field(min_length=1, max_length=50)


class ReturnOrderResponse(BaseModel):
    id: UUID
    order_id: UUID
    type: str
    status: str
    is_defective: bool
    refund_vnd: VndAmount
    reason: str
    created_at: datetime
