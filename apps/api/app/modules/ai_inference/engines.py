"""Lazy-loaded M3/M4/M5 inference engines with Render Free 380 MB RAM guard.

ZERO top-level ML imports (enforced by test_business_invariants_guard.py).
All heavy packages (onnxruntime, numpy, tokenizers) are imported lazily inside
engine methods with deterministic fallback_rule paths when unavailable.
"""

from __future__ import annotations

import importlib
import json
import logging
import math
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

from app.core.config import get_settings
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
    RecSurface,
)

logger = logging.getLogger(__name__)

_VN_TZ = timezone(timedelta(hours=7))

_VI_REVIEW_TEENCODE: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(ko|k|khong)\b", re.IGNORECASE), "không"),
    (re.compile(r"\bsz\b", re.IGNORECASE), "size"),
    (re.compile(r"\b(đc|dc)\b", re.IGNORECASE), "được"),
    (re.compile(r"\bsp\b", re.IGNORECASE), "sản phẩm"),
    (re.compile(r"\bnhìu\b", re.IGNORECASE), "nhiều"),
    (re.compile(r"\bbt\b", re.IGNORECASE), "bình thường"),
    (re.compile(r"\b(okla|oke|okie)\b", re.IGNORECASE), "ổn"),
)

_VI_NEGATION_RE = re.compile(
    r"(?:^|[\s,.;:!?])(không|chưa|chẳng|chả|đâu có|không hề|chưa hề)\s*$",
    re.IGNORECASE,
)


def normalize_vi_review_text(text: str) -> str:
    """Normalize Vietnamese review text (Unicode NFC + fashion teencode expansion)."""
    norm = unicodedata.normalize("NFC", text)
    for pat, repl in _VI_REVIEW_TEENCODE:
        norm = pat.sub(repl, norm)
    return norm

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
        ("vải mỏng", "mỏng", "xù lông", "nóng", "thô", "rách", "chất xấu", "nhăn"),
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
    """Deterministic 28-day demand quantiles (0 <= q10 <= q50 <= q90) from 7d velocity.

    Uses overdispersed Poisson horizon scaling (phi = 1.25) so 28-day variance scales
    with horizon H rather than H^2.
    """
    mu_28d = max(0.0, float(units_sold_7d)) * 4.0
    sigma_28d = math.sqrt(1.25 * max(mu_28d, 1.0))
    q50 = max(0, int(round(mu_28d)))
    q10 = max(0, int(round(max(0.0, mu_28d - 1.2816 * sigma_28d))))
    q90 = max(q50, int(round(mu_28d + 1.2816 * sigma_28d)))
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
    normalized = normalize_vi_review_text(text)
    lowered = normalized.lower()
    predictions: list[AspectPrediction] = []
    has_uncertainty = False

    def _find_negation_start(match_idx: int) -> int | None:
        window_start = max(0, match_idx - 22)
        prefix = lowered[window_start:match_idx]
        m = _VI_NEGATION_RE.search(prefix)
        if not m:
            return None
        return window_start + m.start(1)

    for aspect in ABSA_ASPECTS:
        pos_words, neg_words = _ASPECT_KEYWORDS[aspect]
        pos_hits: list[RationaleSpan] = []
        neg_hits: list[RationaleSpan] = []

        for kw in pos_words:
            idx = lowered.find(kw)
            if idx != -1:
                neg_start = _find_negation_start(idx)
                if neg_start is not None:
                    neg_hits.append(
                        RationaleSpan(
                            text=normalized[neg_start : idx + len(kw)],
                            char_start=neg_start,
                            char_end=idx + len(kw),
                            weight=-0.85,
                        )
                    )
                else:
                    pos_hits.append(
                        RationaleSpan(
                            text=normalized[idx : idx + len(kw)],
                            char_start=idx,
                            char_end=idx + len(kw),
                            weight=0.85,
                        )
                    )

        for kw in neg_words:
            idx = lowered.find(kw)
            if idx != -1:
                neg_start = _find_negation_start(idx)
                if neg_start is not None:
                    pos_hits.append(
                        RationaleSpan(
                            text=normalized[neg_start : idx + len(kw)],
                            char_start=neg_start,
                            char_end=idx + len(kw),
                            weight=0.80,
                        )
                    )
                else:
                    neg_hits.append(
                        RationaleSpan(
                            text=normalized[idx : idx + len(kw)],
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


def _resolve_models_root() -> Path:
    configured = get_settings().model_artifacts_dir / "models"
    if configured.exists():
        return configured
    repo_fallback = Path(__file__).resolve().parents[5] / "local_artifacts" / "models"
    if repo_fallback.exists():
        return repo_fallback
    return configured


def _minmax_norm(arr: Any) -> Any:
    np = importlib.import_module("numpy")
    v = np.asarray(arr, dtype=np.float32)
    lo = float(np.min(v))
    hi = float(np.max(v))
    if hi - lo < 1e-9:
        return np.zeros_like(v, dtype=np.float32)
    return (v - lo) / (hi - lo)


class M3RecsysEngine:
    """Real M3 hybrid recommender using production NumPy matrices + MMR reranker."""

    model_version = "m3_hybrid_bundle:v1.0.0"

    def __init__(self, bundle_dir: Path) -> None:
        np = importlib.import_module("numpy")
        meta = json.loads((bundle_dir / "catalog_meta.json").read_text(encoding="utf-8"))
        self.catalog_spus: list[UUID] = [UUID(s) for s in meta["catalog_spus"]]
        self.spu_to_idx: dict[UUID, int] = {pid: i for i, pid in enumerate(self.catalog_spus)}
        self.n_items = len(self.catalog_spus)

        stage3_path = bundle_dir / "stage3_config.json"
        stage3 = (
            json.loads(stage3_path.read_text(encoding="utf-8"))
            if stage3_path.exists()
            else {"lambda_mmr": 0.80, "top_m": 40}
        )
        # Cap lambda_mmr at 0.80 so MMR meaningfully penalizes near-duplicate silhouettes.
        self.lambda_mmr = min(float(stage3.get("lambda_mmr", 0.80)), 0.80)
        self.top_m = int(stage3.get("top_m", 40))

        with np.load(bundle_dir / "stage1_matrices.npz", allow_pickle=False) as s1:
            self.m0_pop = np.asarray(s1["m0_pop"], dtype=np.float32)
            self.edlae_b = np.asarray(s1["edlae_b"], dtype=np.float32)
            self.dir_ease_w = np.asarray(s1["dir_ease_w"], dtype=np.float32)
            self.rp3_w = np.asarray(s1["rp3_w"], dtype=np.float32)
            self.markov_t = np.asarray(s1["markov_t"], dtype=np.float32)
            self.hier_b: dict[str, Any] = {
                "GLOBAL": np.asarray(s1["hier_b_global"], dtype=np.float32),
                "WEB": np.asarray(s1["hier_b_WEB"], dtype=np.float32),
                "POS": np.asarray(s1["hier_b_POS"], dtype=np.float32),
                "SHOPEE": np.asarray(s1["hier_b_SHOPEE"], dtype=np.float32),
                "TIKTOK": np.asarray(s1["hier_b_TIKTOK"], dtype=np.float32),
            }
            self.hier_pop: dict[str, Any] = {
                "GLOBAL": np.asarray(s1["hier_pop_global"], dtype=np.float32),
                "WEB": np.asarray(s1["hier_pop_WEB"], dtype=np.float32),
                "POS": np.asarray(s1["hier_pop_POS"], dtype=np.float32),
                "SHOPEE": np.asarray(s1["hier_pop_SHOPEE"], dtype=np.float32),
                "TIKTOK": np.asarray(s1["hier_pop_TIKTOK"], dtype=np.float32),
            }

        with np.load(bundle_dir / "model1_sim_matrices.npz", allow_pickle=False) as m1:
            self.sim_wise50 = np.asarray(m1["sim_wise50"], dtype=np.float32)
            self.csls_wise50 = np.asarray(m1["csls_wise50"], dtype=np.float32)
            self.csls_silhouette = np.asarray(m1["csls_silhouette"], dtype=np.float32)

        with np.load(bundle_dir / "user_history_snapshot.npz", allow_pickle=False) as uh:
            raw_uids = uh["user_ids"]
            self.user_to_row: dict[str, int] = {
                str(uid): idx for idx, uid in enumerate(raw_uids.tolist())
            }
            self.item_indptr = np.asarray(uh["item_indptr"], dtype=np.int32)
            self.item_spu_idx = np.asarray(uh["item_spu_idx"], dtype=np.int32)
            self.item_counts = np.asarray(uh["item_counts"], dtype=np.float32)

    def _mmr_rerank(
        self,
        scores: Any,
        excluded_indices: set[int],
        k: int,
    ) -> list[tuple[int, float]]:
        np = importlib.import_module("numpy")
        masked = scores.astype(np.float32, copy=True)
        for idx in excluded_indices:
            if 0 <= idx < self.n_items:
                masked[idx] = -1e9

        pool_k = min(max(k * 3, self.top_m), self.n_items)
        cand_indices = [int(i) for i in np.argsort(-masked)[:pool_k] if masked[i] > -1e8]
        if not cand_indices:
            return []

        norm_scores = _minmax_norm(masked[cand_indices])
        selected: list[tuple[int, float]] = []
        selected_idx: list[int] = []
        remaining = list(range(len(cand_indices)))

        while remaining and len(selected) < k:
            best_pos = 0
            best_val = -1e9
            for pos, r_i in enumerate(remaining):
                item_idx = cand_indices[r_i]
                rel = float(norm_scores[r_i])
                if not selected_idx:
                    mmr_val = rel
                else:
                    max_sim = float(np.max(self.sim_wise50[item_idx, selected_idx]))
                    mmr_val = self.lambda_mmr * rel - (1.0 - self.lambda_mmr) * max_sim
                if mmr_val > best_val:
                    best_val = mmr_val
                    best_pos = pos
            chosen_r = remaining.pop(best_pos)
            chosen_item = cand_indices[chosen_r]
            selected_idx.append(chosen_item)
            selected.append((chosen_item, round(max(0.05, float(norm_scores[chosen_r])), 4)))
        return selected

    def recommend(
        self,
        *,
        surface: RecSurface,
        user_id: UUID | None,
        anchor_product_ids: list[UUID],
        exclude_product_ids: list[UUID],
        channel: str,
        limit: int,
    ) -> tuple[list[tuple[UUID, float, str]], RecSurface, bool]:
        np = importlib.import_module("numpy")
        ch = channel.strip().upper()
        hier_b = self.hier_b.get(ch, self.hier_b["GLOBAL"])
        hier_pop = self.hier_pop.get(ch, self.hier_pop["GLOBAL"])
        excluded = {self.spu_to_idx[p] for p in exclude_product_ids if p in self.spu_to_idx}

        effective_surface: RecSurface = surface
        cold_start = False

        if surface == "S2":
            anchor_idxs = [self.spu_to_idx[p] for p in anchor_product_ids if p in self.spu_to_idx]
            if not anchor_idxs:
                return [], surface, False
            a = anchor_idxs[0]
            scores = (
                0.45 * _minmax_norm(self.csls_wise50[a])
                + 0.30 * _minmax_norm(self.csls_silhouette[a])
                + 0.25 * _minmax_norm(self.edlae_b[a])
            )
            reason = "m3_hybrid_similar"
        elif surface == "S3":
            anchor_idxs = [self.spu_to_idx[p] for p in anchor_product_ids if p in self.spu_to_idx]
            if not anchor_idxs:
                return [], surface, False
            scores = np.zeros(self.n_items, dtype=np.float32)
            for a in anchor_idxs:
                scores += (
                    0.40 * _minmax_norm(self.markov_t[a])
                    + 0.30 * _minmax_norm(self.dir_ease_w[a])
                    + 0.30 * _minmax_norm(hier_b[a])
                )
            scores /= float(len(anchor_idxs))
            reason = "m3_cart_cross_sell"
        elif surface == "S1" and user_id is not None and str(user_id) in self.user_to_row:
            u_row = self.user_to_row[str(user_id)]
            start = int(self.item_indptr[u_row])
            end = int(self.item_indptr[u_row + 1])
            if end > start:
                u_vec = np.zeros(self.n_items, dtype=np.float32)
                idxs = self.item_spu_idx[start:end]
                cnts = np.log1p(self.item_counts[start:end])
                u_vec[idxs] = cnts
                u_norm = float(np.linalg.norm(u_vec))
                if u_norm > 0:
                    u_vec /= u_norm
                scores = (
                    0.35 * _minmax_norm(u_vec @ self.edlae_b)
                    + 0.25 * _minmax_norm(u_vec @ hier_b)
                    + 0.20 * _minmax_norm(u_vec @ self.rp3_w)
                    + 0.20 * _minmax_norm(u_vec @ self.sim_wise50)
                )
                reason = "m3_personalized_hybrid"
            else:
                effective_surface = "S4"
                cold_start = True
                scores = 0.55 * _minmax_norm(hier_pop) + 0.45 * _minmax_norm(self.m0_pop)
                reason = "m3_channel_trending"
        else:
            if surface == "S1":
                effective_surface = "S4"
                cold_start = True
            scores = 0.55 * _minmax_norm(hier_pop) + 0.45 * _minmax_norm(self.m0_pop)
            reason = "m3_channel_trending"

        ranked = self._mmr_rerank(scores, excluded, k=limit)
        out = [(self.catalog_spus[idx], sc, reason) for idx, sc in ranked]
        return out, effective_surface, cold_start


class M4FraudOnnxEngine:
    """Real M4 3-seed bagged ONNX fraud scorer with Platt calibration & Mondrian thresholds."""

    def __init__(self, bundle_dir: Path) -> None:
        ort = importlib.import_module("onnxruntime")
        meta = json.loads((bundle_dir / "bundle_metadata.json").read_text(encoding="utf-8"))
        self.model_version = f"m4_fraud_3seed_onnx:{meta.get('model_version', 'v1.0.0')}"
        self.feature_lists: dict[str, list[str]] = meta["feature_lists"]
        self.platt_scalers: dict[str, dict[str, float]] = meta["platt_scalers"]
        self.prior_shifts: dict[str, list[float]] = meta["prior_shifts"]
        self.thresholds: dict[str, float] = meta["mondrian_conformal"]["thresholds"]
        cb_path = bundle_dir / str(meta.get("cohort_baselines_file", "cohort_baselines.json"))
        self.cohort_baselines: dict[str, dict[str, float]] = (
            json.loads(cb_path.read_text(encoding="utf-8")) if cb_path.exists() else {}
        )

        opts = create_ort_session_options()
        self.sessions: dict[str, list[Any]] = {}
        for head, rel_paths in meta["onnx_files"].items():
            self.sessions[head] = [
                ort.InferenceSession(
                    str(bundle_dir / rel_p),
                    sess_options=opts,
                    providers=["CPUExecutionProvider"],
                )
                for rel_p in rel_paths
            ]

    def _build_feature_map(
        self,
        *,
        head: FraudHead,
        subtotal_vnd: int,
        shipping_fee_vnd: int,
        discount_amount_vnd: int,
        rolling_features: dict[str, float],
    ) -> dict[str, float]:
        # Use Vietnam local time (UTC+7) so daytime/nighttime & weekend fraud features match VN ops.
        now = datetime.now(_VN_TZ)
        discount_ratio = (discount_amount_vnd / subtotal_vnd) if subtotal_vnd > 0 else 0.0
        base: dict[str, float] = {
            k: float(v) for k, v in self.cohort_baselines.get(head, {}).items()
        }
        base.update(
            {
                "subtotal_vnd": float(subtotal_vnd),
                "discount_amount": float(discount_amount_vnd),
                "discount_ratio": float(discount_ratio),
                "voucher_alloc_ratio": float(discount_ratio),
                "shipping_fee_vnd": float(shipping_fee_vnd),
                "is_freeship": 1.0 if shipping_fee_vnd == 0 else 0.0,
                "avg_unit_price": float(subtotal_vnd),
                "hour_of_day": float(now.hour),
                "day_of_week": float(now.weekday()),
                "is_weekend": 1.0 if now.weekday() >= 5 else 0.0,
                "is_disc_in_pos_anomaly_band": 1.0 if 0.15 <= discount_ratio <= 0.45 else 0.0,
                "dist_above_10pct_disc": max(0.0, discount_ratio - 0.10),
            }
        )
        base.update(rolling_features)

        ip_orders = base.get("ip_prior_orders_30d", 0.0)
        if ip_orders > 0 and "ip_prior_orders_all" not in rolling_features:
            base["ip_prior_orders_all"] = max(base.get("ip_prior_orders_all", 0.0), ip_orders)
        addr_users = base.get("addr_prior_unique_users_30d", 0.0)
        if addr_users > 0 and "addr_prior_unique_users_all" not in rolling_features:
            base["addr_prior_unique_users_all"] = max(
                base.get("addr_prior_unique_users_all", 0.0), addr_users
            )

        orders_10m = float(rolling_features.get("user_orders_10m", 0.0))
        if orders_10m > 0:
            est_gap = max(10.0, 120.0 / orders_10m)
            derived: dict[str, float] = {
                "user_orders_1h": orders_10m,
                "user_orders_24h": orders_10m,
                "user_sec_since_prev_order": est_gap,
                "ip_orders_10m": orders_10m,
                "ip_orders_1h": orders_10m,
                "ip_sec_since_prev_order": est_gap,
            }
            if discount_amount_vnd > 0:
                derived.update(
                    {
                        "user_prev_same_discount": 1.0,
                        "user_prev_same_subtotal": 1.0,
                        "user_prev_subtotal_rel_diff": 0.0,
                        "user_prev_same_variant": 1.0,
                        "user_burst_10m_same_discount": orders_10m,
                        "user_discount_orders_24h": orders_10m,
                        "ip_discount_orders_10m": orders_10m,
                        "ip_prev_same_subtotal": 1.0,
                        "ip_prev_same_variant": 1.0,
                        "ip_users_10m": max(1.0, addr_users),
                    }
                )
            for k, v in derived.items():
                if k not in rolling_features:
                    base[k] = v
        return base

    def score(
        self,
        *,
        channel: FraudChannel,
        heads: list[FraudHead],
        subtotal_vnd: int,
        shipping_fee_vnd: int,
        discount_amount_vnd: int,
        rolling_features: dict[str, float],
    ) -> list[FraudHeadResult]:
        np = importlib.import_module("numpy")
        threshold = float(self.thresholds.get(channel, MONDRIAN_THRESHOLDS[channel]))
        results: list[FraudHeadResult] = []

        for head in heads:
            fmap = self._build_feature_map(
                head=head,
                subtotal_vnd=subtotal_vnd,
                shipping_fee_vnd=shipping_fee_vnd,
                discount_amount_vnd=discount_amount_vnd,
                rolling_features=rolling_features,
            )
            feat_names = self.feature_lists[head]
            vec = np.array([[float(fmap.get(name, 0.0)) for name in feat_names]], dtype=np.float32)
            sessions = self.sessions[head]
            shifts = self.prior_shifts[head]

            logits: list[float] = []
            for sess, shift in zip(sessions, shifts, strict=False):
                inp_name = sess.get_inputs()[0].name
                out = sess.run(None, {inp_name: vec})
                probs_seq = out[1]
                first_prob = probs_seq[0]
                p1 = (
                    float(first_prob.get(1, 0.0))
                    if isinstance(first_prob, dict)
                    else float(first_prob[1])
                )
                p1 = min(max(p1, 1e-6), 1.0 - 1e-6)
                logits.append(math.log(p1 / (1.0 - p1)) + float(shift))

            avg_logit = sum(logits) / max(len(logits), 1)
            scaler = self.platt_scalers[head]
            z = float(scaler["a"]) * avg_logit + float(scaler["b"])
            z = max(-30.0, min(30.0, z))
            onnx_score = 1.0 / (1.0 + math.exp(-z))

            # Defense-in-depth: blend hard velocity/ring guard when sparse rolling features
            # explicitly breach deterministic limits while keeping ONNX as primary scorer.
            guard_results = score_fraud_fallback_rules(
                channel=channel,
                heads=[head],
                subtotal_vnd=subtotal_vnd,
                discount_amount_vnd=discount_amount_vnd,
                rolling_features=rolling_features,
            )
            guard_score = (
                guard_results[0].score if guard_results and guard_results[0].is_anomaly else 0.0
            )
            score = max(onnx_score, guard_score)
            is_anomaly = score >= threshold

            # Compute per-feature standardized deviation vs cohort baseline for real XAI ranking.
            baselines = self.cohort_baselines.get(head, {})
            raw_deltas: list[tuple[str, float, float]] = []
            for name in feat_names:
                if name not in rolling_features and name not in (
                    "discount_ratio",
                    "subtotal_vnd",
                    "discount_amount",
                ):
                    continue
                val = float(fmap.get(name, 0.0))
                base_val = float(baselines.get(name, 0.0))
                scale = max(abs(base_val), 1.0)
                rel_dev = (val - base_val) / scale
                if abs(rel_dev) > 1e-4 and val != 0.0:
                    raw_deltas.append((name, val, rel_dev))

            raw_deltas.sort(key=lambda item: abs(item[2]), reverse=True)
            total_dev = sum(abs(d) for _, _, d in raw_deltas[:5]) or 1.0
            contribs: list[FraudFeatureContribution] = []
            for name, val, rel_dev in raw_deltas[:5]:
                weight = round(min(0.99, max(0.01, (abs(rel_dev) / total_dev) * score)), 4)
                contribs.append(
                    FraudFeatureContribution(
                        feature=name,
                        value=round(val, 4),
                        contribution=weight,
                        direction="increase_risk" if rel_dev > 0 else "decrease_risk",
                    )
                )

            # Domain-bound OOD check for extreme inputs outside training distribution.
            is_ood = bool(
                subtotal_vnd > 50_000_000
                or fmap.get("discount_ratio", 0.0) > 0.85
                or float(rolling_features.get("user_orders_10m", 0.0)) >= 10.0
                or float(rolling_features.get("order_disc_peer_zscore", 0.0)) >= 8.0
                or float(rolling_features.get("ip_prior_orders_30d", 0.0)) >= 50.0
            )

            if head == "cod_refusal_ring":
                reason_vi = (
                    "Mô hình 3-seed ONNX phát hiện cụm IP/địa chỉ có dấu hiệu bom hàng COD."
                    if is_anomaly
                    else "Mô hình 3-seed ONNX đánh giá rủi ro bom hàng COD ở mức an toàn."
                )
            elif head == "contextual_pos_discount":
                reason_vi = (
                    "Mô hình 3-seed ONNX phát hiện chiết khấu POS bất thường so với bối cảnh quầy."
                    if is_anomaly
                    else "Mô hình 3-seed ONNX xác nhận mức chiết khấu POS trong ngưỡng bình thường."
                )
            else:
                reason_vi = (
                    "Mô hình 3-seed ONNX phát hiện chuỗi tách đơn trục lợi mã giảm giá."
                    if is_anomaly
                    else "Mô hình 3-seed ONNX không ghi nhận hành vi tách đơn bất thường."
                )

            results.append(
                FraudHeadResult(
                    anomaly_type=head,
                    score=round(score, 4),
                    threshold_used=threshold,
                    is_anomaly=is_anomaly,
                    is_ood=is_ood,
                    severity=_severity_from_score(score, threshold),
                    reason_vi=reason_vi,
                    top_features=contribs[:5],
                )
            )

        return results


class M5AbsaOnnxEngine:
    """Real M5 Distilled INT8 ONNX 5-aspect Vietnamese ABSA with calibrated probabilities & XAI."""

    model_version = "m5_absa_int8_onnx:v1.0.0"

    def __init__(self, model_dir: Path) -> None:
        ort = importlib.import_module("onnxruntime")
        tok_mod = importlib.import_module("tokenizers")
        cal = json.loads((model_dir / "calibration.json").read_text(encoding="utf-8"))
        self.temps: list[float] = [float(x) for x in cal["temps"]]
        self.det_thresholds: list[float] = [float(x) for x in cal["det_thresholds"]]
        self.pol_multipliers: list[list[float]] = [
            [float(v) for v in row] for row in cal["pol_multipliers"]
        ]
        self.aps_quantiles: list[float] = [float(x) for x in cal["aps_quantiles"]]

        self.tokenizer = tok_mod.Tokenizer.from_file(str(model_dir / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=256)
        opts = create_ort_session_options()
        self.session: Any = ort.InferenceSession(
            str(model_dir / "fashion_absa_distilled_int8.onnx"),
            sess_options=opts,
            providers=["CPUExecutionProvider"],
        )

    def predict(self, text: str) -> tuple[list[AspectPrediction], bool]:
        np = importlib.import_module("numpy")
        normalized_text = normalize_vi_review_text(text)
        enc = self.tokenizer.encode(normalized_text)
        ids = np.array([enc.ids], dtype=np.int64)
        mask = np.array([enc.attention_mask], dtype=np.int64)
        raw_out = self.session.run(None, {"input_ids": ids, "attention_mask": mask})
        logits: Any = np.asarray(raw_out[0], dtype=np.float32)
        token_scores: Any = np.asarray(raw_out[1], dtype=np.float32)

        predictions: list[AspectPrediction] = []
        has_uncertainty = False
        pol_labels: tuple[Literal["NEG", "NEU", "POS"], ...] = ("NEG", "NEU", "POS")

        for i, aspect in enumerate(ABSA_ASPECTS):
            scaled = logits[0, i] / self.temps[i]
            exps = np.exp(scaled - float(np.max(scaled)))
            probs = exps / float(np.sum(exps))
            detect_prob = float(max(0.0, min(1.0, 1.0 - float(probs[0]))))
            thr = self.det_thresholds[i]

            pol_raw = probs[1:] * np.array(self.pol_multipliers[i], dtype=np.float32)
            pol_sum = float(np.sum(pol_raw))
            pol_norm = (
                pol_raw / pol_sum
                if pol_sum > 1e-9
                else np.array([0.33, 0.34, 0.33], dtype=np.float32)
            )
            pol_probs: dict[Literal["NEG", "NEU", "POS"], float] = {
                "NEG": round(float(pol_norm[0]), 4),
                "NEU": round(float(pol_norm[1]), 4),
                "POS": round(float(pol_norm[2]), 4),
            }

            if detect_prob < thr:
                sentiment: AspectSentiment = "NONE"
            else:
                best_pol_idx = int(np.argmax(pol_norm))
                sentiment = pol_labels[best_pol_idx]
                if float(pol_norm[best_pol_idx]) < (1.0 - self.aps_quantiles[i]):
                    has_uncertainty = True

            class_id = _SENTIMENT_TO_CLASS_ID[sentiment]
            rationales: list[RationaleSpan] = []
            if sentiment != "NONE":
                t_scores = token_scores[0, i, :, class_id]
                raw_tokens: list[tuple[int, int, float]] = []
                for tok_idx, (c_start, c_end) in enumerate(enc.offsets):
                    if c_end <= c_start:
                        continue
                    snippet = normalized_text[c_start:c_end].strip()
                    if not snippet:
                        continue
                    raw_tokens.append((int(c_start), int(c_end), float(t_scores[tok_idx])))

                # Merge contiguous subwords into full Vietnamese words/phrases.
                merged_spans: list[tuple[float, int, int, str]] = []
                for c_start, c_end, w in raw_tokens:
                    if merged_spans and c_start <= merged_spans[-1][2]:
                        prev_w, prev_s, prev_e, _ = merged_spans[-1]
                        new_e = max(prev_e, c_end)
                        new_w = prev_w if abs(prev_w) >= abs(w) else w
                        merged_spans[-1] = (
                            new_w,
                            prev_s,
                            new_e,
                            normalized_text[prev_s:new_e].strip(),
                        )
                    else:
                        merged_spans.append(
                            (w, c_start, c_end, normalized_text[c_start:c_end].strip())
                        )

                merged_spans = [sp for sp in merged_spans if len(sp[3]) >= 2]
                merged_spans.sort(key=lambda item: abs(item[0]), reverse=True)
                seen_ranges: set[tuple[int, int]] = set()
                for w, c_start, c_end, snippet in merged_spans:
                    if (c_start, c_end) in seen_ranges:
                        continue
                    seen_ranges.add((c_start, c_end))
                    sign = -1.0 if sentiment == "NEG" else 1.0
                    rationales.append(
                        RationaleSpan(
                            text=snippet,
                            char_start=c_start,
                            char_end=c_end,
                            weight=round(sign * min(1.0, max(0.1, abs(w))), 4),
                        )
                    )
                    if len(rationales) >= 4:
                        break

            predictions.append(
                AspectPrediction(
                    aspect=aspect,
                    sentiment=sentiment,
                    class_id=class_id,
                    detect_prob=round(detect_prob, 4),
                    detect_threshold=thr,
                    polarity_probs=pol_probs,
                    rationales=rationales,
                )
            )

        return predictions, has_uncertainty


_M3_ENGINE: M3RecsysEngine | None = None
_M3_LOAD_TRIED = False
_M4_ENGINE: M4FraudOnnxEngine | None = None
_M4_LOAD_TRIED = False
_M5_ENGINE: M5AbsaOnnxEngine | None = None
_M5_LOAD_TRIED = False


def get_m3_engine() -> M3RecsysEngine | None:
    global _M3_ENGINE, _M3_LOAD_TRIED
    if not _M3_LOAD_TRIED:
        _M3_LOAD_TRIED = True
        bundle_dir = _resolve_models_root() / "m3_recsys" / "production_bundle"
        if (bundle_dir / "stage1_matrices.npz").exists():
            try:
                _M3_ENGINE = M3RecsysEngine(bundle_dir)
                logger.info("Mounted M3 RecSys NumPy bundle from %s", bundle_dir)
            except Exception as exc:
                logger.warning("M3 RecSys bundle load failed (using fallback): %s", exc)
    return _M3_ENGINE


def get_m4_engine() -> M4FraudOnnxEngine | None:
    global _M4_ENGINE, _M4_LOAD_TRIED
    if not _M4_LOAD_TRIED:
        _M4_LOAD_TRIED = True
        bundle_dir = _resolve_models_root() / "m4_fraud" / "prod_bundle"
        if (bundle_dir / "bundle_metadata.json").exists():
            try:
                _M4_ENGINE = M4FraudOnnxEngine(bundle_dir)
                logger.info("Mounted M4 Fraud 3-seed ONNX engine from %s", bundle_dir)
            except Exception as exc:
                logger.warning("M4 Fraud ONNX load failed (using fallback): %s", exc)
    return _M4_ENGINE


def get_m5_engine() -> M5AbsaOnnxEngine | None:
    global _M5_ENGINE, _M5_LOAD_TRIED
    if not _M5_LOAD_TRIED:
        _M5_LOAD_TRIED = True
        model_dir = _resolve_models_root() / "m5_absa"
        if (model_dir / "fashion_absa_distilled_int8.onnx").exists():
            try:
                _M5_ENGINE = M5AbsaOnnxEngine(model_dir)
                logger.info("Mounted M5 ABSA INT8 ONNX engine from %s", model_dir)
            except Exception as exc:
                logger.warning("M5 ABSA ONNX load failed (using fallback): %s", exc)
    return _M5_ENGINE


def reset_engines_for_tests() -> None:
    global _M3_ENGINE, _M3_LOAD_TRIED, _M4_ENGINE, _M4_LOAD_TRIED, _M5_ENGINE, _M5_LOAD_TRIED
    _M3_ENGINE = None
    _M3_LOAD_TRIED = False
    _M4_ENGINE = None
    _M4_LOAD_TRIED = False
    _M5_ENGINE = None
    _M5_LOAD_TRIED = False
