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
    status: str = "operational"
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
    is_concentrated_promo: bool = Field(
        default=False,
        description=(
            "Chương trình khuyến mại tập trung hợp lệ theo NĐ 81/2018 & NĐ 239/2026 "
            "(cho phép giảm >50% đến 100%)."
        ),
    )

    @model_validator(mode="after")
    def _check_rules(self) -> "VoucherCreateRequest":
        # Checkout and POS upper-case the typed code before lookup, so store it that way.
        self.code = self.code.upper()
        if self.end_at <= self.start_at:
            raise ValueError("end_at must be after start_at")
        if self.discount_value <= 0:
            raise ValueError("discount_value must be positive")
        if self.discount_type == "PERCENT":
            if self.discount_value > 100:
                raise ValueError("percent discount must be within 1..100")
            if self.discount_value > 50 and not self.is_concentrated_promo:
                raise ValueError(
                    "percent discount cannot exceed 50% unless is_concentrated_promo is enabled "
                    "(VN Decree 81/2018 & 239/2026)"
                )
        return self


class VoucherCreateResponse(BaseModel):
    id: UUID
    code: str
    discount_type: str
    discount_value: VndAmount
    audit_event_hash: str


class AdminVoucherItem(BaseModel):
    id: UUID
    code: str
    discount_type: str
    discount_value: VndAmount
    min_order_vnd: VndAmount
    max_discount_vnd: VndAmount | None = None
    usage_limit: int | None = None
    used_count: int = 0
    per_user_limit: int = 1
    start_at: datetime
    end_at: datetime
    is_active: bool


class AdminVoucherListResponse(BaseModel):
    items: list[AdminVoucherItem]
    total: int


class AdminVoucherStatusUpdateRequest(BaseModel):
    is_active: bool


class AdminVoucherStatusUpdateResponse(BaseModel):
    id: UUID
    code: str
    is_active: bool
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


AffiliateStatusLiteral = Literal["ACTIVE", "PAUSED", "SUSPENDED"]


class AdminAffiliateItem(BaseModel):
    id: UUID
    code: str
    display_name: str
    commission_rate_bps: int
    status: str
    orders_count: int = 0
    total_net_vnd: VndAmount = 0
    total_commission_vnd: VndAmount = 0
    created_at: datetime


class AdminAffiliateListResponse(BaseModel):
    items: list[AdminAffiliateItem]
    total: int


class AdminAffiliateStatusUpdateRequest(BaseModel):
    status: AffiliateStatusLiteral


class AdminAffiliateStatusUpdateResponse(BaseModel):
    id: UUID
    code: str
    status: str
    audit_event_hash: str


# --- Admin Orders & Returns ---
OrderStatusLiteral = Literal[
    "DRAFT",
    "PENDING_PAYMENT",
    "CONFIRMED",
    "PACKING",
    "READY_FOR_PICKUP",
    "SHIPPING",
    "DELIVERED",
    "COMPLETED",
    "CANCELLED",
    "RETURN_REQUESTED",
    "RETURNED",
]

PaymentStatusLiteral = Literal[
    "UNPAID",
    "UNPAID_COD",
    "PARTIALLY_PAID",
    "PAID",
    "PARTIALLY_REFUNDED",
    "REFUNDED",
    "FAILED",
]


class AdminOrderItem(BaseModel):
    id: UUID
    order_code: str
    channel: str
    fulfillment_method: str
    warehouse_id: UUID
    warehouse_code: str
    status: str
    payment_status: str
    subtotal_vnd: VndAmount
    discount_amount_vnd: VndAmount
    shipping_fee_vnd: VndAmount
    total_vnd: VndAmount
    shipping_recipient: str | None = None
    shipping_address: str | None = None
    carrier_name: str | None = None
    tracking_code: str | None = None
    tracking_url: str | None = None
    estimated_delivery_date: str | None = None
    has_receipt_signature: bool = False
    created_at: datetime


class AdminOrderListResponse(BaseModel):
    items: list[AdminOrderItem]
    page: int
    page_size: int
    total: int
    total_pages: int


class AdminOrderStatusUpdateRequest(BaseModel):
    status: OrderStatusLiteral
    mark_paid: bool = False
    note: Text | None = Field(default=None, max_length=500)
    carrier_name: Text | None = Field(default=None, max_length=80)
    tracking_code: Text | None = Field(default=None, max_length=80)
    tracking_url: Text | None = Field(default=None, max_length=500)
    estimated_delivery_date: Text | None = Field(default=None, max_length=40)


class AdminOrderStatusUpdateResponse(BaseModel):
    id: UUID
    order_code: str
    status: str
    payment_status: str
    carrier_name: str | None = None
    tracking_code: str | None = None
    tracking_url: str | None = None
    estimated_delivery_date: str | None = None
    audit_event_hash: str


class AdminReturnItem(BaseModel):
    id: UUID
    order_id: UUID
    order_code: str
    order_total_vnd: VndAmount
    branch_warehouse_id: UUID
    warehouse_code: str
    type: str
    status: str
    is_defective: bool
    refund_vnd: VndAmount
    reason: str
    created_at: datetime


class AdminReturnListResponse(BaseModel):
    items: list[AdminReturnItem]
    page: int
    page_size: int
    total: int
    total_pages: int


class AdminReturnReviewRequest(BaseModel):
    decision: Literal["APPROVE", "REJECT", "COMPLETE"]
    note: Text | None = Field(default=None, max_length=500)


class AdminReturnReviewResponse(BaseModel):
    id: UUID
    order_id: UUID
    status: str
    order_status: str
    payment_status: str
    audit_event_hash: str


# --- Admin Products & Variants CRUD ---
class AdminVariantItem(BaseModel):
    id: UUID
    product_id: UUID
    sku: str
    ean13: str
    color: str
    size: str
    list_price_vnd: VndAmount
    sale_price_vnd: VndAmount
    unit_cost_vnd: VndAmount
    is_active: bool
    available_stock: int = 0


class AdminProductItem(BaseModel):
    id: UUID
    spu_code: str
    slug: str
    name: str
    description: str
    category_id: UUID
    category_name: str | None = None
    image_key: str | None = None
    is_active: bool
    variant_count: int
    min_sale_price_vnd: VndAmount
    max_sale_price_vnd: VndAmount = 0
    total_available_stock: int = 0
    created_at: datetime
    variants: list[AdminVariantItem] = Field(default_factory=list)


class AdminProductListResponse(BaseModel):
    items: list[AdminProductItem]
    page: int
    page_size: int
    total: int
    total_pages: int
    active_total: int = 0
    hidden_total: int = 0
    total_variants: int = 0


class AdminProductCreateRequest(BaseModel):
    category_id: UUID
    spu_code: Text = Field(min_length=2, max_length=64, pattern=CODE_PATTERN)
    slug: str = Field(min_length=2, max_length=120, pattern=r"^[a-z0-9-]+$")
    name: Text = Field(min_length=2, max_length=200)
    description: Text = Field(default="", max_length=2000)
    image_key: Text | None = Field(default=None, max_length=300)
    is_active: bool = True


class AdminProductUpdateRequest(BaseModel):
    category_id: UUID | None = None
    name: Text | None = Field(default=None, min_length=2, max_length=200)
    description: Text | None = Field(default=None, max_length=2000)
    image_key: Text | None = Field(default=None, max_length=300)
    is_active: bool | None = None


class AdminVariantCreateRequest(BaseModel):
    sku: str = Field(min_length=2, max_length=64, pattern=CODE_PATTERN)
    ean13: str = Field(pattern=r"^[0-9]{13}$")
    color: Text = Field(min_length=1, max_length=50)
    size: Text = Field(min_length=1, max_length=20)
    list_price_vnd: VndAmount = Field(gt=0)
    sale_price_vnd: VndAmount = Field(gt=0)
    unit_cost_vnd: VndAmount = Field(gt=0)
    is_active: bool = True

    @model_validator(mode="after")
    def _check_prices(self) -> "AdminVariantCreateRequest":
        if not (self.unit_cost_vnd <= self.sale_price_vnd <= self.list_price_vnd):
            raise ValueError("Prices must satisfy 0 < unit_cost <= sale_price <= list_price")
        return self


class AdminVariantUpdateRequest(BaseModel):
    list_price_vnd: VndAmount | None = Field(default=None, gt=0)
    sale_price_vnd: VndAmount | None = Field(default=None, gt=0)
    unit_cost_vnd: VndAmount | None = Field(default=None, gt=0)
    is_active: bool | None = None


class AdminMutationResponse(BaseModel):
    id: UUID
    audit_event_hash: str


MarketplaceChannel = Literal["SHOPEE", "TIKTOK"]


class MarketplacePayoutRow(BaseModel):
    order_date: str
    channel: MarketplaceChannel
    gross_vnd: VndAmount
    fee_vnd: VndAmount
    tax_withheld_vnd: VndAmount
    net_payout_vnd: VndAmount


class MarketplaceChannelSummary(BaseModel):
    channel: MarketplaceChannel
    total_orders: int
    gross_vnd: VndAmount
    fee_vnd: VndAmount
    tax_withheld_vnd: VndAmount
    net_payout_vnd: VndAmount
    effective_fee_pct: float


class MarketplacePayoutResponse(BaseModel):
    days: int
    channel: MarketplaceChannel | None = None
    summaries: list[MarketplaceChannelSummary]
    daily_rows: list[MarketplacePayoutRow]


class MarketplaceImportError(BaseModel):
    row_number: int
    order_code: str
    sku: str
    reason: str


class MarketplaceOrderImportResponse(BaseModel):
    channel: MarketplaceChannel
    warehouse_code: str
    dry_run: bool
    imported_orders: int
    skipped_duplicates: int
    failed_rows: int
    total_gross_vnd: VndAmount
    total_net_vnd: VndAmount
    errors: list[MarketplaceImportError] = Field(default_factory=list)


class MarketplaceWebhookOrderItem(BaseModel):
    sku: str = Field(min_length=2, max_length=64)
    qty: int = Field(ge=1, le=500)
    unit_price_vnd: VndAmount | None = Field(default=None, gt=0)


class MarketplaceWebhookOrderRequest(BaseModel):
    channel: MarketplaceChannel
    external_order_code: str = Field(min_length=3, max_length=64)
    warehouse_code: str = Field(default="HUB-HCM", min_length=2, max_length=32)
    items: list[MarketplaceWebhookOrderItem] = Field(min_length=1, max_length=50)
    platform_fee_vnd: VndAmount = Field(default=0, ge=0)
    platform_tax_withheld_vnd: VndAmount = Field(default=0, ge=0)
    shipping_recipient: Text = Field(default="", max_length=160)
    shipping_address: Text = Field(default="", max_length=300)
    shipping_carrier: Text = Field(default="", max_length=80)
    tracking_code: str | None = Field(default=None, max_length=80)
    dry_run: bool = False


class MarketplaceWebhookOrderResponse(BaseModel):
    status: Literal["SYNCED", "DUPLICATE_SKIPPED", "DRY_RUN_OK"]
    channel: MarketplaceChannel
    order_code: str
    order_id: UUID | None = None
    warehouse_code: str
    total_items_qty: int
    gross_vnd: VndAmount
    net_payout_vnd: VndAmount
    stock_deducted: bool
    hmac_verified: bool
    audit_event_hash: str | None = None
    message: str


NotificationChannel = Literal["EMAIL", "SMS"]
NotificationTrigger = Literal[
    "ORDER_CONFIRMED",
    "BOPIS_READY",
    "POST_DELIVERY_CARE",
    "VOUCHER_FOLLOWUP",
]


class PostPurchaseNotificationSendRequest(BaseModel):
    order_code: str = Field(min_length=3, max_length=64)
    channel: NotificationChannel
    trigger: NotificationTrigger = "POST_DELIVERY_CARE"
    recipient: Text = Field(min_length=5, max_length=254)
    message: Text | None = Field(default=None, max_length=500)


class PostPurchaseNotificationItem(BaseModel):
    id: UUID
    order_code: str
    channel: NotificationChannel
    trigger: NotificationTrigger
    recipient_masked: str
    status: Literal["SENT_BREVO", "SIMULATED_SMS", "SIMULATED_EMAIL", "FAILED"]
    message_preview: str
    created_at: datetime


class PostPurchaseNotificationListResponse(BaseModel):
    items: list[PostPurchaseNotificationItem]
    total: int


class DashboardKpis(BaseModel):
    net_revenue_vnd: int
    prev_net_revenue_vnd: int
    revenue_delta_pct: float | None = None
    orders_count: int
    prev_orders_count: int
    orders_delta_pct: float | None = None
    aov_vnd: int
    returns_count: int
    return_rate_pct: float
    active_vouchers_count: int


class DashboardTodoCounts(BaseModel):
    pending_orders: int
    pending_returns: int
    low_stock_skus: int
    draft_transfers: int
    open_fraud_alerts: int
    high_qc_alerts: int


class DashboardChannelItem(BaseModel):
    channel: str
    orders_count: int
    net_revenue_vnd: int
    share_pct: float


class DashboardRecentOrderItem(BaseModel):
    id: UUID
    order_code: str
    customer_name: str
    channel: str
    warehouse_code: str
    total_vnd: int
    status: str
    payment_status: str
    created_at: datetime


class DashboardLowStockItem(BaseModel):
    sku: str
    product_name: str
    color: str | None = None
    size: str | None = None
    warehouse_code: str
    warehouse_name: str
    available_qty: int


class AdminDashboardSummaryResponse(BaseModel):
    days: int
    warehouse_scope: str | None = None
    kpis: DashboardKpis
    todo: DashboardTodoCounts
    channels: list[DashboardChannelItem]
    recent_orders: list[DashboardRecentOrderItem]
    low_stock_items: list[DashboardLowStockItem]
    generated_at: datetime
