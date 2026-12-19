"""Lazy-loaded M3/M4/M5 inference engines with Render Free 380 MB RAM guard.

ZERO top-level ML imports (enforced by test_business_invariants_guard.py).
All heavy packages (onnxruntime, numpy, tokenizers) are imported lazily inside
engine methods with deterministic fallback_rule paths when unavailable.
"""

from __future__ import annotations

import importlib
import math
from typing import Any, Literal

from app.modules.ai_inference.schemas import (
    AlertSeverity,
    AspectKey,
    AspectPrediction,
    AspectSentiment,
    FraudChannel,
    FraudFeatureContribution,
    FraudHead,
    FraudHeadResult,
    RationaleSpan,
)

MONDRIAN_THRESHOLDS: dict[FraudChannel, float] = {
    "POS": 0.17043754672160247,
    "WEB": 0.22918513628086534,
}

ABSA_ASPECTS: tuple[AspectKey, ...] = (
    "chat_lieu",
    "kieu_dang",
    "kich_co",
    "gia_ca",
    "dich_vu",
)

ABSA_DET_THRESHOLDS: dict[AspectKey, float] = {
    "chat_lieu": 0.64,
    "kieu_dang": 0.64,
    "kich_co": 0.72,
    "gia_ca": 0.72,
    "dich_vu": 0.72,
}

_ASPECT_KEYWORDS: dict[AspectKey, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "chat_lieu": (
        ("vải đẹp", "chất mịn", "mát", "dày dặn", "cotton", "mềm", "xịn"),
        ("vải mỏng", "xù lông", "nóng", "thô", "rách", "chất xấu", "nhăn"),
    ),
    "kieu_dang": (
        ("form đẹp", "đẹp", "chuẩn form", "tôn dáng", "sang", "y hình", "xinh"),
        ("form xấu", "lệch", "không giống hình", "xấu", "thùng thình"),
    ),
    "kich_co": (
        ("vừa vặn", "đúng size", "vừa in", "thoải mái", "chuẩn size"),
        ("chật", "rộng quá", "ngắn", "dài quá", "sai size", "nhỏ quá"),
    ),
    "gia_ca": (
        ("giá rẻ", "đáng tiền", "hợp lý", "giá tốt", "rẻ"),
        ("đắt", "mắc", "không đáng tiền", "giá cao"),
    ),
    "dich_vu": (
        ("giao hàng nhanh", "giao nhanh", "đóng gói kỹ", "nhiệt tình", "tư vấn tốt", "chu đáo"),
        ("giao hàng chậm", "giao chậm", "thiếu hàng", "nhầm màu", "thái độ kém", "đổi trả lâu"),
    ),
}

_SENTIMENT_TO_CLASS_ID: dict[AspectSentiment, int] = {
    "NONE": 0,
    "NEG": 1,
    "NEU": 2,
    "POS": 3,
}


def compute_28d_velocity_quantiles(units_sold_7d: int) -> tuple[int, int, int]:
    """Deterministic 28-day demand quantiles (0 <= q10 <= q50 <= q90) from 7d velocity."""
    v_daily = max(0.0, float(units_sold_7d) / 7.0)
    sigma = math.sqrt(max(v_daily, 0.25))
    q50 = max(0, int(round(v_daily * 28.0)))
    q10 = max(0, int(round(max(0.0, v_daily - 1.2816 * sigma) * 28.0)))
    q90 = max(q50, int(round((v_daily + 1.2816 * sigma) * 28.0)))
    if q10 > q50:
        q10 = q50
    return q10, q50, q90


def _severity_from_score(score: float, threshold: float) -> AlertSeverity:
    if score >= max(threshold * 3.0, 0.85):
        return "CRITICAL"
    if score >= max(threshold * 2.0, 0.65):
        return "HIGH"
    if score >= threshold:
        return "MEDIUM"
    return "LOW"


def score_fraud_fallback_rules(
    *,
    channel: FraudChannel,
    heads: list[FraudHead],
    subtotal_vnd: int,
    discount_amount_vnd: int,
    rolling_features: dict[str, float],
) -> list[FraudHeadResult]:
    """Deterministic rule-based M4 fallback when ONNX sessions are unavailable."""
    threshold = MONDRIAN_THRESHOLDS[channel]
    discount_ratio = (discount_amount_vnd / subtotal_vnd) if subtotal_vnd > 0 else 0.0
    results: list[FraudHeadResult] = []

    for head in heads:
        contribs: list[FraudFeatureContribution] = []
        if head == "cod_refusal_ring":
            ip_30d = rolling_features.get("ip_prior_orders_30d", 0.0)
            addr_users = rolling_features.get("addr_prior_unique_users_30d", 0.0)
            triggered = ip_30d >= 5.0 or addr_users >= 3.0
            score = 0.78 if triggered else 0.06
            if ip_30d > 0:
                contribs.append(
                    FraudFeatureContribution(
                        feature="ip_prior_orders_30d",
                        value=round(ip_30d, 3),
                        contribution=0.45 if ip_30d >= 5.0 else 0.05,
                        direction="increase_risk",
                    )
                )
            if addr_users > 0:
                contribs.append(
                    FraudFeatureContribution(
                        feature="addr_prior_unique_users_30d",
                        value=round(addr_users, 3),
                        contribution=0.33 if addr_users >= 3.0 else 0.04,
                        direction="increase_risk",
                    )
                )
            reason_vi = (
                "Cụm IP/địa chỉ phát sinh tần suất đơn COD bất thường trong 30 ngày."
                if triggered
                else "Không phát hiện cụm bom hàng COD bất thường."
            )
        elif head == "contextual_pos_discount":
            zscore = rolling_features.get("order_disc_peer_zscore", 0.0)
            triggered = discount_ratio >= 0.35 or zscore >= 3.0
            score = 0.76 if triggered else 0.05
            contribs.append(
                FraudFeatureContribution(
                    feature="discount_ratio",
                    value=round(discount_ratio, 4),
                    contribution=0.48 if discount_ratio >= 0.35 else 0.03,
                    direction="increase_risk",
                )
            )
            if zscore > 0:
                contribs.append(
                    FraudFeatureContribution(
                        feature="order_disc_peer_zscore",
                        value=round(zscore, 3),
                        contribution=0.28 if zscore >= 3.0 else 0.02,
                        direction="increase_risk",
                    )
                )
            reason_vi = (
                "Tỷ lệ chiết khấu POS vượt ngưỡng kiểm soát hoặc lệch mạnh so với trung bình quầy."
                if triggered
                else "Mức chiết khấu POS nằm trong dải an toàn."
            )
        else:
            orders_10m = rolling_features.get("user_orders_10m", 0.0)
            burst_same = rolling_features.get("user_burst_10m_same_discount", 0.0)
            ip_users_10m = rolling_features.get("ip_users_10m", 0.0)
            triggered = orders_10m >= 3.0 or burst_same >= 2.0 or ip_users_10m >= 3.0
            score = 0.82 if triggered else 0.05
            if orders_10m > 0:
                contribs.append(
                    FraudFeatureContribution(
                        feature="user_orders_10m",
                        value=round(orders_10m, 3),
                        contribution=0.42 if orders_10m >= 3.0 else 0.04,
                        direction="increase_risk",
                    )
                )
            if burst_same > 0:
                contribs.append(
                    FraudFeatureContribution(
                        feature="user_burst_10m_same_discount",
                        value=round(burst_same, 3),
                        contribution=0.40 if burst_same >= 2.0 else 0.03,
                        direction="increase_risk",
                    )
                )
            reason_vi = (
                "Phát hiện tách nhiều đơn liên tiếp để trục lợi mã giảm giá trong 10 phút."
                if triggered
                else "Không phát hiện hành vi tách đơn trục lợi voucher."
            )

        is_anomaly = score >= threshold
        results.append(
            FraudHeadResult(
                anomaly_type=head,
                score=round(score, 4),
                threshold_used=threshold,
                is_anomaly=is_anomaly,
                is_ood=False,
                severity=_severity_from_score(score, threshold),
                reason_vi=reason_vi,
                top_features=contribs,
            )
        )

    return results


def predict_absa_fallback_lexicon(text: str) -> tuple[list[AspectPrediction], bool]:
    """Deterministic Vietnamese lexicon fallback for M5 5-aspect ABSA + XAI spans."""
    lowered = text.lower()
    predictions: list[AspectPrediction] = []
    has_uncertainty = False

    for aspect in ABSA_ASPECTS:
        pos_words, neg_words = _ASPECT_KEYWORDS[aspect]
        pos_hits: list[RationaleSpan] = []
        neg_hits: list[RationaleSpan] = []

        for kw in pos_words:
            idx = lowered.find(kw)
            if idx != -1:
                pos_hits.append(
                    RationaleSpan(
                        text=text[idx : idx + len(kw)],
                        char_start=idx,
                        char_end=idx + len(kw),
                        weight=0.85,
                    )
                )

        for kw in neg_words:
            idx = lowered.find(kw)
            if idx != -1:
                neg_hits.append(
                    RationaleSpan(
                        text=text[idx : idx + len(kw)],
                        char_start=idx,
                        char_end=idx + len(kw),
                        weight=-0.85,
                    )
                )

        pol_probs: dict[Literal["NEG", "NEU", "POS"], float]
        if pos_hits and neg_hits:
            sentiment: AspectSentiment = "NEU"
            detect_prob = 0.78
            pol_probs = {"NEG": 0.35, "NEU": 0.35, "POS": 0.30}
            has_uncertainty = True
        elif pos_hits:
            sentiment = "POS"
            detect_prob = 0.88
            pol_probs = {"NEG": 0.04, "NEU": 0.08, "POS": 0.88}
        elif neg_hits:
            sentiment = "NEG"
            detect_prob = 0.88
            pol_probs = {"NEG": 0.88, "NEU": 0.08, "POS": 0.04}
        else:
            sentiment = "NONE"
            detect_prob = 0.10
            pol_probs = {"NEG": 0.33, "NEU": 0.34, "POS": 0.33}

        predictions.append(
            AspectPrediction(
                aspect=aspect,
                sentiment=sentiment,
                class_id=_SENTIMENT_TO_CLASS_ID[sentiment],
                detect_prob=detect_prob,
                detect_threshold=ABSA_DET_THRESHOLDS[aspect],
                polarity_probs=pol_probs,
                rationales=(pos_hits + neg_hits)[:4],
            )
        )

    return predictions, has_uncertainty


def create_ort_session_options() -> Any:
    """Create Render-Free-safe onnxruntime.SessionOptions via lazy import."""
    ort = importlib.import_module("onnxruntime")

    opts = ort.SessionOptions()
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    opts.enable_mem_pattern = False
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED
    return opts
