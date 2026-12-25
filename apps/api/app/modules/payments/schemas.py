from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel, ConfigDict, Field


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class CreateLinkRequest(BaseModel):
    """No amount field on purpose: the amount always comes from orders.total_vnd."""

    order_id: UUID
    idempotency_key: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9._-]+$")


class CreateLinkResponse(BaseModel):
    attempt_id: UUID
    order_id: UUID
    payos_order_code: int
    amount_vnd: VndAmount
    status: str
    mode: Literal["MOCK_GATEWAY", "PAYOS"]
    checkout_url: str
    qr_code: str | None = None  # VietQR payload persisted on payment_attempts
    expires_at: datetime | None = None
    reused: bool = False


class PayOSWebhookIn(BaseModel):
    """`data` stays a raw dict: the signature covers every field payOS sends."""

    model_config = ConfigDict(extra="ignore")

    code: str = Field(default="", max_length=32)
    success: bool = False
    data: dict[str, Any]
    signature: str = Field(default="", max_length=256)  # empty -> 401 in service (not 422)


class WebhookAck(BaseModel):
    success: bool = True
    result: str


class PaymentStatusResponse(BaseModel):
    order_id: UUID
    order_code: str
    status: str
    payment_status: str
    total_vnd: VndAmount
    refunded_vnd: VndAmount = 0
    attempt_status: str | None = None
    paid_at: datetime | None = None
    has_receipt_signature: bool = False
