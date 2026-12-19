from typing import Annotated, Literal, TypeVar

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictInt

from koma_contracts.enums import ErrorCode, OrderStatus, WarehouseCode

T = TypeVar("T")

VndAmount = Annotated[
    StrictInt,
    Field(
        ge=0,
        le=9_007_199_254_740_991,
        json_schema_extra={"format": "int64", "x-currency": "VND"},
    ),
]

SignedVndAmount = Annotated[
    StrictInt,
    Field(
        ge=-9_007_199_254_740_991,
        le=9_007_199_254_740_991,
        json_schema_extra={"format": "int64", "x-currency": "VND"},
    ),
]


class ErrorDetail(BaseModel):
    field: str | None = None
    reason: str


class ErrorEnvelope(BaseModel):
    code: ErrorCode
    message: str
    request_id: str
    details: list[ErrorDetail] | None = None
    retry_after_sec: int | None = None


class CursorPage[T](BaseModel):
    items: list[T]
    next_cursor: str | None = None
    has_more: bool
    limit: int = Field(ge=1, le=200)


class OffsetPage[T](BaseModel):
    items: list[T]
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=200)
    total: int = Field(ge=0)
    total_pages: int = Field(ge=0)


class PaginatedResponse[T](OffsetPage[T]):
    """Standard offset-paginated response alias for Phase 2 list endpoints."""


class AiResponseMeta(BaseModel):
    model_version: str
    degraded_fallback: bool = False
    latency_ms: int | None = Field(default=None, ge=0)
    scored_at: AwareDatetime | None = None


class StockUpdatedPayload(BaseModel):
    event_type: Literal["stock_updated"]
    variant_id: str
    warehouse_code: WarehouseCode
    available: int = Field(ge=0)


class OrderStatusChangedPayload(BaseModel):
    event_type: Literal["order_status_changed"]
    order_id: str
    status: OrderStatus


class SystemAlertPayload(BaseModel):
    event_type: Literal["system_alert"]
    severity: Literal["info", "warning", "critical"]
    title: str


SsePayload = Annotated[
    StockUpdatedPayload | OrderStatusChangedPayload | SystemAlertPayload,
    Field(discriminator="event_type"),
]


class KomaSseEvent(BaseModel):
    channel: Literal["koma_stock", "koma_orders", "koma_alerts"]
    event_id: str
    version: int = Field(ge=1)
    emitted_at: AwareDatetime
    data: SsePayload


class ArtifactEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["parquet", "onnx", "npz", "lgbm_txt", "joblib", "json"]
    version: str
    path: str = Field(pattern=r"^[^\\]+$")
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    size_bytes: int = Field(ge=1)
    row_count: int = Field(ge=0)
    schema_fingerprint: str
    required_at_boot: bool = False
    download_url: str | None = None


class ArtifactsManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"]
    manifest_version: str
    stage: Literal["PRE_DATA_EMPTY", "DATA_READY", "AI_READY"]
    generated_at: AwareDatetime
    artifacts: dict[str, ArtifactEntry] = Field(default_factory=dict)
