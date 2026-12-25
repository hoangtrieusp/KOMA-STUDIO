from typing import Annotated, Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import AfterValidator, BaseModel, ConfigDict, Field


def _no_nul(value: str) -> str:
    # PostgreSQL TEXT cannot store NUL; reject it here instead of failing with a 500.
    if "\x00" in value:
        raise ValueError("NUL character is not allowed")
    return value


Text = Annotated[str, AfterValidator(_no_nul)]
EventType = Literal[
    "page_view",
    "product_view",
    "click",
    "add_to_cart",
    "begin_checkout",
    "purchase",
    "PAGE_VIEW",
    "VIEW_PRODUCT",
    "CLICK",
    "ADD_TO_CART",
    "CHECKOUT",
    "PURCHASE",
]


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class ReviewItem(BaseModel):
    id: UUID
    product_id: UUID
    rating: int
    comment: str
    verified_purchase: bool
    author_masked: str
    created_at: str


class ReviewListResponse(BaseModel):
    items: list[ReviewItem]
    page: int
    page_size: int
    total: int
    total_pages: int


class ReviewCreateRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: Text = Field(default="", max_length=2000)
    order_id: UUID | None = None


class ReviewCreateResponse(BaseModel):
    id: UUID
    product_id: UUID
    rating: int
    verified_purchase: bool
    is_approved: bool


class AspectSummaryItem(BaseModel):
    aspect_key: str
    n_active: int
    n_neg: int
    n_neu: int
    n_pos: int
    eb_neg_rate: float
    qc_alert_level: str


class AspectSummaryResponse(BaseModel):
    product_id: UUID
    average_rating: float | None = None
    review_count: int
    aspects: list[AspectSummaryItem]


DeviceType = Literal["desktop", "mobile", "tablet", "unknown"]


class TrackingEventRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: Text = Field(min_length=1, max_length=128)
    event_type: EventType
    source_surface: Text = Field(default="storefront", max_length=64)
    device_type: DeviceType = "desktop"
    variant_id: UUID | None = None
    rec_request_id: UUID | None = None
    utm_source: Text | None = Field(default=None, max_length=120)
    utm_medium: Text | None = Field(default=None, max_length=120)
    utm_campaign: Text | None = Field(default=None, max_length=120)
    utm_content: Text | None = Field(default=None, max_length=120)
    ref_code: Text | None = Field(default=None, max_length=64)


class TrackingEventResponse(BaseModel):
    ok: bool = True
    event_id: UUID


class AffiliateMeResponse(BaseModel):
    partner_id: UUID | None = None
    code: str | None = None
    display_name: str | None = None
    commission_rate_bps: int = 0
    status: str = "NONE"
    pending_commission_vnd: VndAmount = 0
    approved_commission_vnd: VndAmount = 0
    paid_commission_vnd: VndAmount = 0
    order_count: int = 0
    referral_link: str | None = None


class NewsletterSubscribeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Text = Field(min_length=5, max_length=254)
    marketing_opt_in: bool = False
    source: Text = Field(default="storefront", max_length=64)


class NewsletterSubscribeResponse(BaseModel):
    id: UUID
    email: str
    subscribed: bool = True


class NewsletterUnsubscribeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Text = Field(min_length=5, max_length=254)


class NewsletterUnsubscribeResponse(BaseModel):
    email: str
    unsubscribed: bool = True