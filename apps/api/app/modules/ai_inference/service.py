"""Orchestration service for KOMA STUDIO AI Inference (M1-M5)."""

from __future__ import annotations

import json
import re
import time
import unicodedata
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode

from app.core.deps import raise_api_error
from app.modules.ai_inference.engines import (
    MONDRIAN_THRESHOLDS,
    compute_28d_velocity_quantiles,
    get_m3_engine,
    get_m4_engine,
    get_m5_engine,
    predict_absa_fallback_lexicon,
    score_fraud_fallback_rules,
)
from app.modules.ai_inference.hf_client import M1HuggingFaceClient, UpstreamUnavailableError
from app.modules.ai_inference.repo import AIInferenceRepo
from app.modules.ai_inference.schemas import (
    AbsaPredictRequest,
    AbsaPredictResponse,
    AlertTriageRequest,
    AlertTriageResponse,
    FraudHead,
    FraudScoreRequest,
    FraudScoreResponse,
    InferenceMode,
    ModulePingResponse,
    ProductForecastResponse,
    RecItem,
    RecResponse,
    RecSurface,
    SearchProductHit,
    SearchResponse,
    SemanticSearchRequest,
)

_ALLOWED_TRIAGE_TRANSITIONS: dict[str, set[str]] = {
    "OPEN": {"REVIEWING", "CONFIRMED", "CONFIRMED_FRAUD", "FALSE_POSITIVE", "DISMISSED"},
    "REVIEWING": {"CONFIRMED", "CONFIRMED_FRAUD", "FALSE_POSITIVE", "DISMISSED"},
}

_M1_MIN_SEMANTIC_SIMILARITY = 0.072
_M1_SEMANTIC_RELATIVE_FLOOR = 0.72
_M1_MIN_VISUAL_SIMILARITY = 0.74
_M1_VISUAL_MAX_DROP = 0.18
_M1_RRF_K = 60.0
_M2_STALE_HOURS = 48.0
_S1_S4_MAX_PER_CATEGORY = 2

_VI_SEARCH_TEENCODE: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bko\b", re.IGNORECASE), "không"),
    (re.compile(r"\bsz\b", re.IGNORECASE), "size"),
    (re.compile(r"\bđc\b|\bdc\b", re.IGNORECASE), "được"),
    (re.compile(r"\bsp\b", re.IGNORECASE), "sản phẩm"),
    (re.compile(r"\bsm\b", re.IGNORECASE), "sơ mi"),
)

_MALE_QUERY_RE = re.compile(r"\b(nam|cho nam|men|man|male|boy|phái mạnh)\b", re.IGNORECASE)
_FEMALE_QUERY_RE = re.compile(r"\b(nữ|cho nữ|women|woman|female|girl|phái đẹp)\b", re.IGNORECASE)
_MALE_PROD_RE = re.compile(r"\bnam\b", re.IGNORECASE)
_FEMALE_PROD_RE = re.compile(r"\b(nữ|đầm|chân váy)\b", re.IGNORECASE)
_UNISEX_PROD_RE = re.compile(r"\bunisex\b", re.IGNORECASE)
_M1_GENDER_EXACT_RRF_BOOST = 0.012


def normalize_vi_search_query(raw: str) -> str:
    """Apply Unicode NFC and lightweight Vietnamese fashion teencode normalization."""
    text = unicodedata.normalize("NFC", raw.strip())
    for pat, repl in _VI_SEARCH_TEENCODE:
        text = pat.sub(repl, text)
    return re.sub(r"\s+", " ", text).strip()


def extract_gender_intent(query: str) -> str | None:
    """Detect explicit gendered fashion intent ('male' or 'female') from a query."""
    has_male = bool(_MALE_QUERY_RE.search(query))
    has_female = bool(_FEMALE_QUERY_RE.search(query))
    if has_male and not has_female:
        return "male"
    if has_female and not has_male:
        return "female"
    return None


def infer_product_gender(name: str, category_slug: str | None = None) -> str:
    """Infer product gender ('male', 'female', or 'unisex') from canonical PIM name."""
    if _UNISEX_PROD_RE.search(name):
        return "unisex"
    if _MALE_PROD_RE.search(name):
        return "male"
    if _FEMALE_PROD_RE.search(name):
        return "female"
    if category_slug and any(k in category_slug.lower() for k in ("dam", "vay")):
        return "female"
    return "unisex"


def _is_gender_compatible(product_gender: str, target_gender: str | None) -> bool:
    if target_gender is None:
        return True
    if target_gender == "male":
        return product_gender != "female"
    if target_gender == "female":
        return product_gender != "male"
    return True


def _fuse_rrf_hits(
    vec_rows: list[asyncpg.Record],
    lex_rows: list[asyncpg.Record],
    *,
    limit: int,
    min_similarity: float = _M1_MIN_SEMANTIC_SIMILARITY,
    target_gender: str | None = None,
) -> list[SearchProductHit]:
    """Reciprocal Rank Fusion (RRF) with hard gender filtering & soft exact-gender boost."""
    above_min_vec = [r for r in vec_rows if float(r["similarity"]) >= min_similarity]
    if above_min_vec:
        top_vec_sim = max(float(r["similarity"]) for r in above_min_vec)
        effective_min = max(min_similarity, top_vec_sim * _M1_SEMANTIC_RELATIVE_FLOOR)
        filtered_vec = [r for r in above_min_vec if float(r["similarity"]) >= effective_min]
    else:
        filtered_vec = []
    rrf_scores: dict[UUID, float] = {}
    best_row: dict[UUID, asyncpg.Record] = {}
    best_sim: dict[UUID, float] = {}

    for rank, r in enumerate(filtered_vec, start=1):
        prod_gender = infer_product_gender(str(r["name"]), r["category_slug"])
        if not _is_gender_compatible(prod_gender, target_gender):
            continue
        pid = r["product_id"]
        rrf_scores[pid] = rrf_scores.get(pid, 0.0) + 1.0 / (_M1_RRF_K + rank)
        best_row[pid] = r
        best_sim[pid] = float(r["similarity"])

    for rank, r in enumerate(lex_rows, start=1):
        prod_gender = infer_product_gender(str(r["name"]), r["category_slug"])
        if not _is_gender_compatible(prod_gender, target_gender):
            continue
        pid = r["product_id"]
        rrf_scores[pid] = rrf_scores.get(pid, 0.0) + 1.0 / (_M1_RRF_K + rank)
        if pid not in best_row:
            best_row[pid] = r
            best_sim[pid] = float(r["similarity"])
        else:
            # Blend lexical exactness boost while keeping similarity in [0, 1].
            best_sim[pid] = min(1.0, max(best_sim[pid], best_sim[pid] + 0.08))

    if target_gender is not None:
        for pid, row in best_row.items():
            if infer_product_gender(str(row["name"]), row["category_slug"]) == target_gender:
                rrf_scores[pid] += _M1_GENDER_EXACT_RRF_BOOST

    ordered_ids = sorted(rrf_scores, key=lambda pid: (-rrf_scores[pid], -best_sim[pid]))[:limit]
    return [
        SearchProductHit(
            product_id=best_row[pid]["product_id"],
            name=str(best_row[pid]["name"]),
            slug=str(best_row[pid]["slug"]),
            category_slug=(
                str(best_row[pid]["category_slug"])
                if best_row[pid]["category_slug"] is not None
                else None
            ),
            price_vnd=int(best_row[pid]["price_vnd"]),
            similarity=round(best_sim[pid], 4),
            thumbnail_url=(
                str(best_row[pid]["thumbnail_url"])
                if best_row[pid]["thumbnail_url"] is not None
                else None
            ),
        )
        for pid in ordered_ids
    ]


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


def _rows_to_hits(rows: list[asyncpg.Record]) -> list[SearchProductHit]:
    return [
        SearchProductHit(
            product_id=r["product_id"],
            name=str(r["name"]),
            slug=str(r["slug"]),
            category_slug=str(r["category_slug"]) if r["category_slug"] is not None else None,
            price_vnd=int(r["price_vnd"]),
            similarity=round(float(r["similarity"]), 4),
            thumbnail_url=str(r["thumbnail_url"]) if r["thumbnail_url"] is not None else None,
        )
        for r in rows
    ]


async def run_semantic_search(
    pool: asyncpg.Pool,
    hf_client: M1HuggingFaceClient,
    payload: SemanticSearchRequest,
) -> SearchResponse:
    started = time.perf_counter()
    normalized_query = normalize_vi_search_query(payload.query)
    target_gender = extract_gender_intent(normalized_query)
    fetch_limit = max(payload.limit * 4, 48) if target_gender else max(payload.limit * 2, 24)
    try:
        vec = await hf_client.encode_text(normalized_query)
        async with pool.acquire() as conn:
            repo = AIInferenceRepo(conn)
            vec_rows = await repo.match_products_pgvector(
                embedding=vec,
                limit=fetch_limit,
                category_slug=payload.category_slug,
            )
            lex_rows = await repo.search_products_lexical(
                query=normalized_query,
                limit=fetch_limit,
                category_slug=payload.category_slug,
            )
        hits = _fuse_rrf_hits(
            vec_rows,
            lex_rows,
            limit=payload.limit,
            target_gender=target_gender,
        )
        return SearchResponse(
            search_mode="vector_pgvector",
            degraded=False,
            items=hits,
            latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
        )
    except UpstreamUnavailableError as exc:
        async with pool.acquire() as conn:
            repo = AIInferenceRepo(conn)
            rows = await repo.search_products_lexical(
                query=normalized_query,
                limit=fetch_limit,
                category_slug=payload.category_slug,
            )
        filtered_rows = [
            r
            for r in rows
            if _is_gender_compatible(
                infer_product_gender(str(r["name"]), r["category_slug"]),
                target_gender,
            )
        ]
        if target_gender is not None:
            filtered_rows.sort(
                key=lambda r: (
                    infer_product_gender(str(r["name"]), r["category_slug"]) != target_gender,
                    -float(r["similarity"]),
                )
            )
        return SearchResponse(
            search_mode="lexical_fallback",
            degraded=True,
            fallback_reason=exc.reason,
            items=_rows_to_hits(filtered_rows[: payload.limit]),
            latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
        )


def _filter_visual_rows(
    rows: list[asyncpg.Record],
    *,
    min_similarity: float = _M1_MIN_VISUAL_SIMILARITY,
    max_drop: float = _M1_VISUAL_MAX_DROP,
) -> list[asyncpg.Record]:
    """Reject out-of-domain images and dissimilar tail candidates in visual search."""
    above_min = [r for r in rows if float(r["similarity"]) >= min_similarity]
    if not above_min:
        return []
    top_sim = max(float(r["similarity"]) for r in above_min)
    floor = max(min_similarity, top_sim - max_drop)
    return [r for r in above_min if float(r["similarity"]) >= floor]


async def run_visual_search(
    pool: asyncpg.Pool,
    hf_client: M1HuggingFaceClient,
    *,
    image_bytes: bytes,
    mime_type: str,
    limit: int,
    category_slug: str | None,
    allow_fallback: bool,
) -> SearchResponse:
    started = time.perf_counter()
    try:
        vec = await hf_client.encode_image(image_bytes, mime_type)
        async with pool.acquire() as conn:
            repo = AIInferenceRepo(conn)
            rows = await repo.match_products_pgvector(
                embedding=vec,
                limit=limit,
                category_slug=category_slug,
            )
        filtered = _filter_visual_rows(rows)
        return SearchResponse(
            search_mode="vector_pgvector",
            degraded=False,
            items=_rows_to_hits(filtered),
            latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
        )
    except UpstreamUnavailableError as exc:
        if not allow_fallback:
            raise_api_error(
                503,
                ErrorCode.SERVICE_UNAVAILABLE,
                f"Visual search upstream unavailable ({exc.reason})",
                retry_after_sec=30,
            )
        async with pool.acquire() as conn:
            repo = AIInferenceRepo(conn)
            rows = await repo.fetch_trending_products(limit=limit)
        return SearchResponse(
            search_mode="trending_fallback",
            degraded=True,
            fallback_reason=exc.reason,
            retry_after_sec=30,
            items=_rows_to_hits(rows),
            latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
        )


def _parse_json_obj(raw: Any) -> dict[str, object]:
    if isinstance(raw, dict):
        return {str(k): v for k, v in raw.items()}
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return {str(k): v for k, v in parsed.items()}
        except ValueError:
            pass
    return {}


async def get_product_forecast(
    pool: asyncpg.Pool,
    *,
    product_id: UUID,
) -> ProductForecastResponse:
    async with pool.acquire() as conn:
        repo = AIInferenceRepo(conn)
        product = await repo.fetch_product_basic(product_id=product_id)
        if product is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, f"Product {product_id} not found")

        insight = await repo.fetch_m2_batch_insight(product_id=product_id)
        vel = await repo.fetch_product_velocity_7d(product_id=product_id)

    product_name = str(product["name"])
    base_price_vnd = int(product["base_price_vnd"])
    units_7d = int(vel["units_sold_7d"]) if vel else 0
    category_id = product.get("category_id") if isinstance(product, dict) else (
        product["category_id"] if "category_id" in product else None
    )

    if insight is not None:
        payload = _parse_json_obj(insight["payload"])
        if all(k in payload for k in ("q10", "q50", "q90")):
            q10 = max(0, int(round(float(str(payload["q10"])))))
            q50 = max(q10, int(round(float(str(payload["q50"])))))
            q90 = max(q50, int(round(float(str(payload["q90"])))))
            scored_at = insight["scored_at"]
            explanation = _parse_json_obj(insight["explanation_json"])
            if isinstance(scored_at, datetime):
                age_hours = (datetime.now(UTC) - scored_at.astimezone(UTC)).total_seconds() / 3600.0
                explanation["is_stale"] = age_hours > _M2_STALE_HOURS
                explanation["age_hours"] = round(max(0.0, age_hours), 1)
            return ProductForecastResponse(
                product_id=product_id,
                product_name=product_name,
                source="m2_batch_insight",
                model_version=str(insight["model_version"] or "m2_forecast:v1.0.0"),
                is_fallback=False,
                scored_at=scored_at,
                units_sold_7d=units_7d,
                forecast_28d_q10=q10,
                forecast_28d_q50=q50,
                forecast_28d_q90=q90,
                projected_revenue_q50_vnd=int(q50 * base_price_vnd),
                explanation=explanation,
            )

    effective_units_7d = units_7d
    fallback_explanation: dict[str, object] = {"method": "poisson_7d_velocity_28d_projection"}
    if units_7d == 0 and category_id is not None:
        async with pool.acquire() as conn:
            repo = AIInferenceRepo(conn)
            cat_median_7d = await repo.fetch_category_median_velocity_7d(category_id=category_id)
        if cat_median_7d > 0:
            effective_units_7d = cat_median_7d
            fallback_explanation = {
                "method": "category_median_hierarchy_fallback",
                "category_median_units_7d": cat_median_7d,
            }

    q10, q50, q90 = compute_28d_velocity_quantiles(effective_units_7d)
    return ProductForecastResponse(
        product_id=product_id,
        product_name=product_name,
        source="velocity_7d_fallback",
        model_version="heuristic_velocity_7d_v1",
        is_fallback=True,
        scored_at=None,
        units_sold_7d=units_7d,
        forecast_28d_q10=q10,
        forecast_28d_q50=q50,
        forecast_28d_q90=q90,
        projected_revenue_q50_vnd=int(q50 * base_price_vnd),
        explanation=fallback_explanation,
    )


def _apply_category_diversity_cap(
    rows: list[tuple[asyncpg.Record, float, str]],
    *,
    max_per_category: int = _S1_S4_MAX_PER_CATEGORY,
) -> list[tuple[asyncpg.Record, float, str]]:
    """Keep at most max_per_category items per category first, appending overflow at the tail."""
    cat_counts: dict[str, int] = {}
    diverse: list[tuple[asyncpg.Record, float, str]] = []
    overflow: list[tuple[asyncpg.Record, float, str]] = []
    for tup in rows:
        cat = str(tup[0]["category_slug"] or "")
        if cat_counts.get(cat, 0) < max_per_category:
            diverse.append(tup)
            cat_counts[cat] = cat_counts.get(cat, 0) + 1
        else:
            overflow.append(tup)
    return diverse + overflow


async def get_recommendations(
    pool: asyncpg.Pool,
    *,
    surface: RecSurface,
    user_id: UUID | None,
    anchor_product_id: UUID | None,
    anchor_product_ids: list[UUID],
    channel: str,
    warehouse_code: str,
    exclude_product_ids: list[UUID],
    limit: int,
) -> RecResponse:
    started = time.perf_counter()
    if surface == "S2" and anchor_product_id is None:
        raise_api_error(
            400, ErrorCode.VALIDATION_ERROR, "anchor_product_id is required for surface S2"
        )
    if surface == "S3" and not anchor_product_ids and anchor_product_id is None:
        raise_api_error(
            400, ErrorCode.VALIDATION_ERROR, "anchor_product_ids is required for surface S3"
        )

    anchors = list(anchor_product_ids)
    if anchor_product_id is not None and anchor_product_id not in anchors:
        anchors.append(anchor_product_id)

    excludes = list(dict.fromkeys(exclude_product_ids + anchors))
    cold_start = surface == "S1" and user_id is None
    effective_surface: RecSurface = "S4" if cold_start else surface

    normalized_wh = warehouse_code.strip().upper() or "HUB-HCM"
    if normalized_wh == "HCM_HUB":
        normalized_wh = "HUB-HCM"
    norm_channel = channel.strip().upper()

    m3_engine = get_m3_engine()
    if m3_engine is not None:
        ranked, m3_surface, m3_cold = m3_engine.recommend(
            surface=surface,
            user_id=user_id,
            anchor_product_ids=anchors,
            exclude_product_ids=excludes,
            channel=norm_channel,
            limit=max(limit * 4, 32),
        )
        if ranked:
            async with pool.acquire() as conn:
                repo = AIInferenceRepo(conn)
                hydrated = await repo.fetch_products_by_ids_with_stock(
                    warehouse_code=normalized_wh,
                    product_ids=[pid for pid, _, _ in ranked],
                )
                anchor_cats = (
                    await repo.fetch_product_category_slugs(product_ids=anchors)
                    if surface == "S3" and anchors
                    else set()
                )
            by_id = {r["product_id"]: r for r in hydrated}
            ordered_rows: list[tuple[asyncpg.Record, float, str]] = [
                (by_id[pid], sc, rsn) for pid, sc, rsn in ranked if pid in by_id
            ]
            if ordered_rows:
                in_stock_rows = [tup for tup in ordered_rows if int(tup[0]["available_qty"]) > 0]
                pool_rows = in_stock_rows if in_stock_rows else ordered_rows

                if surface == "S3" and anchor_cats:
                    # Prefer complementary categories not already in the cart, with max 2/category.
                    comp_rows = [
                        tup
                        for tup in pool_rows
                        if (
                            str(tup[0]["category_slug"])
                            if tup[0]["category_slug"] is not None
                            else ""
                        )
                        not in anchor_cats
                    ]
                    same_cat_rows = [tup for tup in pool_rows if tup not in comp_rows]
                    top_rows = _apply_category_diversity_cap(comp_rows + same_cat_rows)[:limit]
                elif m3_surface in ("S1", "S4"):
                    # Enforce category diversity cap (max 2 per category) on home/trending.
                    top_rows = _apply_category_diversity_cap(pool_rows)[:limit]
                else:
                    top_rows = pool_rows[:limit]
                items = [
                    RecItem(
                        product_id=r["product_id"],
                        name=str(r["name"]),
                        slug=str(r["slug"]),
                        category_slug=(
                            str(r["category_slug"]) if r["category_slug"] is not None else None
                        ),
                        price_vnd=int(r["price_vnd"]),
                        thumbnail_url=(
                            str(r["thumbnail_url"])
                            if "thumbnail_url" in r and r["thumbnail_url"] is not None
                            else None
                        ),
                        available_qty=int(r["available_qty"]),
                        in_stock=int(r["available_qty"]) > 0,
                        rank=idx + 1,
                        score=sc,
                        reason_code=rsn,
                    )
                    for idx, (r, sc, rsn) in enumerate(top_rows)
                ]
                return RecResponse(
                    surface=surface,
                    effective_surface=m3_surface,
                    channel=norm_channel,
                    warehouse_code=normalized_wh,
                    inference_mode="numpy_bundle",
                    model_version=m3_engine.model_version,
                    degraded_reason=None,
                    cold_start_triggered=m3_cold,
                    items=items,
                    latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
                )

    async with pool.acquire() as conn:
        repo = AIInferenceRepo(conn)
        rows = await repo.fetch_recsys_fallback(
            warehouse_code=normalized_wh,
            anchor_product_ids=anchors,
            exclude_product_ids=excludes,
            limit=limit,
        )

    reason_code = (
        "sql_category_fallback" if effective_surface in ("S2", "S3") else "sql_trending_fallback"
    )
    items = [
        RecItem(
            product_id=r["product_id"],
            name=str(r["name"]),
            slug=str(r["slug"]),
            category_slug=str(r["category_slug"]) if r["category_slug"] is not None else None,
            price_vnd=int(r["price_vnd"]),
            thumbnail_url=(
                str(r["thumbnail_url"])
                if "thumbnail_url" in r and r["thumbnail_url"] is not None
                else None
            ),
            available_qty=int(r["available_qty"]),
            in_stock=int(r["available_qty"]) > 0,
            rank=idx + 1,
            score=round(max(0.1, 1.0 - idx * 0.04), 4),
            reason_code=reason_code,
        )
        for idx, r in enumerate(rows)
    ]

    return RecResponse(
        surface=surface,
        effective_surface=effective_surface,
        channel=norm_channel,
        warehouse_code=normalized_wh,
        inference_mode="fallback_rule",
        model_version="m3_fallback_sql_v1",
        degraded_reason="numpy_bundle_not_mounted",
        cold_start_triggered=cold_start,
        items=items,
        latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
    )


async def score_fraud_event(
    pool: asyncpg.Pool,
    payload: FraudScoreRequest,
) -> FraudScoreResponse:
    started = time.perf_counter()
    heads: list[FraudHead] = (
        payload.heads
        if payload.heads
        else (
            ["contextual_pos_discount"]
            if payload.channel == "POS"
            else ["cod_refusal_ring", "voucher_splitting_race"]
        )
    )

    rolling_features: dict[str, float]
    if payload.features_override is not None:
        rolling_features = {k: float(v) for k, v in payload.features_override.items()}
    else:
        async with pool.acquire() as conn:
            repo = AIInferenceRepo(conn)
            rolling_features = await repo.fetch_m4_rolling_features(
                as_of=datetime.now(UTC),
                user_id=payload.user_id,
                ip_hmac=payload.ip_hmac,
                addr_hmac=payload.addr_hmac,
                cashier_id=payload.cashier_id,
                discount_amount_vnd=payload.discount_amount_vnd,
            )

    m4_engine = get_m4_engine()
    if m4_engine is not None:
        inference_mode: InferenceMode = "onnx"
        model_version = m4_engine.model_version
        degraded_reason: str | None = None
        head_results = m4_engine.score(
            channel=payload.channel,
            heads=heads,
            subtotal_vnd=payload.subtotal_vnd,
            shipping_fee_vnd=payload.shipping_fee_vnd,
            discount_amount_vnd=payload.discount_amount_vnd,
            rolling_features=rolling_features,
        )
    else:
        inference_mode = "fallback_rule"
        model_version = "fallback_rule_v1"
        degraded_reason = "onnx_session_not_mounted"
        head_results = score_fraud_fallback_rules(
            channel=payload.channel,
            heads=heads,
            subtotal_vnd=payload.subtotal_vnd,
            discount_amount_vnd=payload.discount_amount_vnd,
            rolling_features=rolling_features,
        )

    if payload.persist_alerts:
        async with pool.acquire() as conn:
            repo = AIInferenceRepo(conn)
            for item in head_results:
                if item.is_anomaly:
                    alert_id, created = await repo.insert_anomaly_alert_idempotent(
                        entity_type=payload.entity_type,
                        entity_id=payload.entity_id,
                        warehouse_id=payload.warehouse_id,
                        anomaly_type=item.anomaly_type,
                        severity=item.severity,
                        score=item.score,
                        model_version=model_version,
                        explanation_json={
                            "reason_vi": item.reason_vi,
                            "top_features": [f.feature for f in item.top_features],
                            "inference_mode": inference_mode,
                        },
                    )
                    item.alert_id = alert_id
                    item.alert_created = created

    any_anomaly = any(r.is_anomaly for r in head_results)
    has_high = any(r.severity in ("HIGH", "CRITICAL") for r in head_results)
    action = "HOLD_MANUAL_REVIEW" if has_high else ("STEP_UP_VERIFY" if any_anomaly else "ALLOW")

    return FraudScoreResponse(
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        channel=payload.channel,
        inference_mode=inference_mode,
        model_version=model_version,
        degraded_reason=degraded_reason,
        conformal_threshold=MONDRIAN_THRESHOLDS[payload.channel],
        ood_detected=any(r.is_ood for r in head_results),
        overall_is_anomaly=any_anomaly,
        recommended_action=action,
        results=head_results,
        latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
    )


async def triage_fraud_alert(
    pool: asyncpg.Pool,
    *,
    alert_id: UUID,
    payload: AlertTriageRequest,
    reviewer_id: UUID | None,
) -> AlertTriageResponse:
    async with pool.acquire() as conn:
        repo = AIInferenceRepo(conn)
        existing = await repo.fetch_alert_by_id(alert_id=alert_id)
        if existing is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, f"Anomaly alert {alert_id} not found")

        current_status = str(existing["status"]).upper()
        if payload.expected_status and current_status != payload.expected_status.upper():
            raise_api_error(
                409,
                ErrorCode.CONFLICT,
                f"Alert status mismatch: expected {payload.expected_status}, got {current_status}",
            )

        allowed = _ALLOWED_TRIAGE_TRANSITIONS.get(current_status, set())
        if payload.status not in allowed:
            raise_api_error(
                409,
                ErrorCode.CONFLICT,
                f"Invalid alert transition from {current_status} to {payload.status}",
            )

        try:
            updated = await repo.update_alert_status(
                alert_id=alert_id,
                new_status=payload.status,
                reviewed_by=reviewer_id,
            )
        except asyncpg.CheckViolationError:
            db_fallback_map = {
                "CONFIRMED_FRAUD": "CONFIRMED",
                "DISMISSED": "FALSE_POSITIVE",
            }
            fallback_status = db_fallback_map.get(payload.status)
            if fallback_status is None:
                raise_api_error(
                    400,
                    ErrorCode.VALIDATION_ERROR,
                    f"Database schema does not permit alert status {payload.status}",
                )
            updated = await repo.update_alert_status(
                alert_id=alert_id,
                new_status=fallback_status,
                reviewed_by=reviewer_id,
            )

    assert updated is not None
    from app.modules.analytics_bi.service import clear_analytics_cache

    clear_analytics_cache()
    return AlertTriageResponse(
        id=updated["id"],
        entity_type=str(updated["entity_type"]),
        entity_id=updated["entity_id"],
        warehouse_id=updated["warehouse_id"],
        anomaly_type=str(updated["anomaly_type"]),
        severity=str(updated["severity"]),
        score=float(updated["score"]),
        status=str(updated["status"]),
        reviewed_by=updated["reviewed_by"],
        reviewed_at=updated["reviewed_at"],
    )


async def predict_review_absa(
    pool: asyncpg.Pool | None,
    payload: AbsaPredictRequest,
) -> AbsaPredictResponse:
    started = time.perf_counter()
    if payload.persist and (payload.review_id is None or payload.product_id is None):
        raise_api_error(
            400,
            ErrorCode.VALIDATION_ERROR,
            "review_id and product_id are required when persist=true",
        )

    m5_engine = get_m5_engine()
    if m5_engine is not None:
        aspects, has_uncertainty = m5_engine.predict(payload.text)
        inference_mode: InferenceMode = "onnx"
        model_version = m5_engine.model_version
        degraded_reason: str | None = None
    else:
        aspects, has_uncertainty = predict_absa_fallback_lexicon(payload.text)
        inference_mode = "fallback_rule"
        model_version = "m5_lexicon_fallback_v1"
        degraded_reason = "onnx_session_not_mounted"
    qc_updated = False

    if payload.persist:
        if pool is None:
            raise_api_error(
                503,
                ErrorCode.SERVICE_UNAVAILABLE,
                "Database connection pool is not available",
            )
        review_id = payload.review_id
        product_id = payload.product_id
        assert review_id is not None and product_id is not None
        class_ids: dict[str, int] = {str(a.aspect): a.class_id for a in aspects}
        calibrated_probs: dict[str, dict[str, float]] = {
            str(a.aspect): {str(k): v for k, v in a.polarity_probs.items()} for a in aspects
        }
        evidence_spans: dict[str, list[dict[str, object]]] = {
            str(a.aspect): [{str(k): v for k, v in r.model_dump().items()} for r in a.rationales]
            for a in aspects
            if a.rationales
        }
        async with pool.acquire() as conn:
            async with conn.transaction():
                repo = AIInferenceRepo(conn)
                await repo.upsert_absa_and_recompute_qc(
                    review_id=review_id,
                    product_id=product_id,
                    model_version=model_version,
                    class_ids=class_ids,
                    calibrated_probs=calibrated_probs,
                    evidence_spans=evidence_spans,
                    has_uncertainty=has_uncertainty,
                )
        qc_updated = True

    return AbsaPredictResponse(
        review_id=payload.review_id,
        product_id=payload.product_id,
        inference_mode=inference_mode,
        model_version=model_version,
        degraded_reason=degraded_reason,
        has_uncertainty=has_uncertainty,
        aspects=aspects,
        qc_summary_updated=qc_updated,
        latency_ms=round((time.perf_counter() - started) * 1000.0, 2),
    )
