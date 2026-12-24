"""Pydantic v2 contracts for KOMA STUDIO AI Inference API (/api/v1/ai)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel, ConfigDict, Field

InferenceMode = Literal["onnx", "numpy_bundle", "fallback_rule", "hf_proxy", "lexical_fallback"]
RecSurface = Literal["S1", "S2", "S3", "S4"]
FraudChannel = Literal["POS", "WEB"]
FraudHead = Literal[
    "cod_refusal_ring",
    "contextual_pos_discount",
    "voucher_splitting_race",
]
AlertSeverity = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
AlertStatus = Literal[
    "OPEN", "REVIEWING", "CONFIRMED", "CONFIRMED_FRAUD", "FALSE_POSITIVE", "DISMISSED"
]
AspectKey = Literal["chat_lieu", "kieu_dang", "kich_co", "gia_ca", "dich_vu"]
AspectSentiment = Literal["NONE", "NEG", "NEU", "POS"]


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


# ---------------------------------------------------------------------------
# M1: Multimodal Retrieval (Semantic & Visual Search)
# ---------------------------------------------------------------------------


class SemanticSearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=300)
    limit: int = Field(default=12, ge=1, le=40)
    category_slug: str | None = Field(default=None, max_length=64)


class SearchProductHit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    name: str
    slug: str
    category_slug: str | None = None
    price_vnd: int
    similarity: float = Field(ge=0.0, le=1.0)
    thumbnail_url: str | None = None


class SearchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    search_mode: Literal["vector_pgvector", "lexical_fallback", "trending_fallback"]
    degraded: bool = False
    fallback_reason: str | None = None
    retry_after_sec: int | None = None
    model_version: str = "m1_retrieval:v1.0.0"
    items: list[SearchProductHit]
    latency_ms: float


# ---------------------------------------------------------------------------
# M2: Hierarchical Demand Forecast
# ---------------------------------------------------------------------------


class ProductForecastResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    product_name: str
    horizon_days: int = 28
    source: Literal["m2_batch_insight", "velocity_7d_fallback"]
    model_version: str
    is_fallback: bool
    scored_at: datetime | None = None
    units_sold_7d: int = 0
    forecast_28d_q10: int
    forecast_28d_q50: int
    forecast_28d_q90: int
    projected_revenue_q50_vnd: int
    explanation: dict[str, object] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# M3: Hybrid RecSys (S1-S4)
# ---------------------------------------------------------------------------


class RecItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    name: str
    slug: str
    category_slug: str | None = None
    price_vnd: int
    thumbnail_url: str | None = None
    available_qty: int = Field(ge=0)
    in_stock: bool
    rank: int = Field(ge=1)
    score: float
    reason_code: str


class RecResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    surface: RecSurface
    effective_surface: RecSurface
    channel: str
    warehouse_code: str
    inference_mode: InferenceMode
    model_version: str
    degraded_reason: str | None = None
    cold_start_triggered: bool = False
    items: list[RecItem]
    latency_ms: float


# ---------------------------------------------------------------------------
# M4: Fraud & Anomaly Detection XAI + Admin Triage
# ---------------------------------------------------------------------------


class FraudFeatureContribution(BaseModel):
    model_config = ConfigDict(extra="forbid")

    feature: str
    value: float
    contribution: float
    direction: Literal["increase_risk", "decrease_risk"]


class FraudHeadResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    anomaly_type: FraudHead
    score: float = Field(ge=0.0, le=1.0)
    threshold_used: float
    is_anomaly: bool
    is_ood: bool = False
    severity: AlertSeverity
    reason_vi: str
    top_features: list[FraudFeatureContribution] = Field(default_factory=list)
    alert_id: UUID | None = None
    alert_created: bool = False


class FraudScoreRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: Literal["order", "pos_order", "voucher_redemption"] = "order"
    entity_id: UUID
    channel: FraudChannel = "WEB"
    warehouse_id: UUID | None = None
    heads: list[FraudHead] | None = None
    subtotal_vnd: int = Field(default=0, ge=0)
    shipping_fee_vnd: int = Field(default=0, ge=0)
    discount_amount_vnd: int = Field(default=0, ge=0)
    user_id: UUID | None = None
    cashier_id: UUID | None = None
    ip_hmac: str | None = Field(default=None, min_length=16, max_length=128)
    addr_hmac: str | None = Field(default=None, min_length=16, max_length=128)
    features_override: dict[str, float] | None = None
    persist_alerts: bool = True


class FraudScoreResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: str
    entity_id: UUID
    channel: FraudChannel
    inference_mode: InferenceMode
    model_version: str
    degraded_reason: str | None = None
    conformal_threshold: float
    ood_detected: bool = False
    overall_is_anomaly: bool
    recommended_action: Literal["ALLOW", "STEP_UP_VERIFY", "HOLD_MANUAL_REVIEW"]
    results: list[FraudHeadResult]
    latency_ms: float


class AlertTriageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["REVIEWING", "CONFIRMED", "CONFIRMED_FRAUD", "FALSE_POSITIVE", "DISMISSED"]
    expected_status: AlertStatus | None = None
    resolution_note: str | None = Field(default=None, max_length=500)


class AlertTriageResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    entity_type: str
    entity_id: UUID | None = None
    warehouse_id: UUID | None = None
    anomaly_type: str
    severity: str
    score: float
    status: str
    reviewed_by: UUID | None = None
    reviewed_at: datetime | None = None


# ---------------------------------------------------------------------------
# M5: Vietnamese Fashion Review ABSA & ST6 QC
# ---------------------------------------------------------------------------


class RationaleSpan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    char_start: int = Field(ge=0)
    char_end: int = Field(ge=0)
    weight: float


class AspectPrediction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    aspect: AspectKey
    sentiment: AspectSentiment
    class_id: int = Field(ge=0, le=3)
    detect_prob: float = Field(ge=0.0, le=1.0)
    detect_threshold: float
    polarity_probs: dict[Literal["NEG", "NEU", "POS"], float]
    rationales: list[RationaleSpan] = Field(default_factory=list)


class AbsaPredictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=4000)
    review_id: UUID | None = None
    product_id: UUID | None = None
    persist: bool = False


class AbsaPredictResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    review_id: UUID | None = None
    product_id: UUID | None = None
    inference_mode: InferenceMode
    model_version: str
    degraded_reason: str | None = None
    has_uncertainty: bool = False
    aspects: list[AspectPrediction]
    qc_summary_updated: bool = False
    latency_ms: float
