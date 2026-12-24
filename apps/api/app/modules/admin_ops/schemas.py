from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import AfterValidator, AwareDatetime, BaseModel, Field, model_validator


def _no_nul(value: str) -> str:
    if "\x00" in value:
        raise ValueError("NUL character is not allowed")
    return value


Text = Annotated[str, AfterValidator(_no_nul)]
CODE_PATTERN = r"^[A-Za-z0-9_-]+$"


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class AdminAnomalyAlertItem(BaseModel):
    id: UUID
    entity_type: str
    entity_id: UUID
    warehouse_id: UUID | None = None
    anomaly_type: str
    severity: str
    score: float
    status: str
    model_version: str
    scored_at: datetime
    explanation_json: dict[str, object] = Field(default_factory=dict)


class AnomalyAlertListResponse(BaseModel):
    items: list[AdminAnomalyAlertItem]
    page: int
    page_size: int
    total: int
    total_pages: int


class AnomalyTriageRequest(BaseModel):
    status: Literal["CONFIRMED", "FALSE_POSITIVE"]
    note: Text | None = Field(default=None, max_length=1000)


class AnomalyTriageResponse(BaseModel):
    id: UUID
    status: str
    reviewed_by: UUID
    reviewed_at: datetime
    audit_event_hash: str


class QcAlertItem(BaseModel):
    product_id: UUID
    product_name: str | None = None
    aspect_key: str
    n_active: int
    n_neg: int
    n_neu: int
    n_pos: int
    eb_neg_rate: float
    qc_alert_level: str
    updated_at: datetime


class QcAlertListResponse(BaseModel):
    items: list[QcAlertItem]
    total: int


class AuditEventItem(BaseModel):
    id: UUID
    actor_id: UUID | None = None
    action: str
    entity_type: str
    entity_id: UUID | None = None
    payload: dict[str, object] = Field(default_factory=dict)
    prev_hash: str
    event_hash: str
    created_at: datetime


class AuditEventListResponse(BaseModel):
    items: list[AuditEventItem]
    page: int
    page_size: int
    total: int
    total_pages: int


class VoucherCreateRequest(BaseModel):
    code: str = Field(min_length=3, max_length=32, pattern=CODE_PATTERN)
    discount_type: Literal["PERCENT", "FIXED"]
    discount_value: VndAmount
    min_order_vnd: VndAmount = 0
    start_at: AwareDatetime
    end_at: AwareDatetime
    usage_limit: int | None = Field(default=None, gt=0)
    per_user_limit: int = Field(default=1, gt=0)
    max_discount_vnd: VndAmount | None = None

    @model_validator(mode="after")
    def _check_rules(self) -> "VoucherCreateRequest":
        # Checkout and POS upper-case the typed code before lookup, so store it that way.
        self.code = self.code.upper()
        if self.end_at <= self.start_at:
            raise ValueError("end_at must be after start_at")
        if self.discount_value <= 0:
            raise ValueError("discount_value must be positive")
        if self.discount_type == "PERCENT" and self.discount_value > 100:
            raise ValueError("percent discount must be within 1..100")
        return self


class VoucherCreateResponse(BaseModel):
    id: UUID
    code: str
    discount_type: str
    discount_value: VndAmount
    audit_event_hash: str


class AffiliateCreateRequest(BaseModel):
    code: str = Field(min_length=3, max_length=32, pattern=CODE_PATTERN)
    display_name: Text = Field(min_length=1, max_length=120)
    user_id: UUID | None = None
    commission_rate_bps: int = Field(default=500, ge=0, le=3000)


class AffiliateCreateResponse(BaseModel):
    id: UUID
    code: str
    display_name: str
    commission_rate_bps: int
    status: str
    audit_event_hash: str