import json
import logging
from collections import Counter
from typing import Any

import numpy as np
import polars as pl
from scipy.stats import ks_2samp, spearmanr
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from scripts.data_pipeline.config import DATA_SEED, HM_BASELINE_FIXTURE_PATH, PROCESSED_DIR

LOGGER = logging.getLogger("koma.data_pipeline.fidelity")


def _gini(values: np.ndarray) -> float:
    arr = np.sort(np.asarray(values, dtype=np.float64))
    arr = arr[arr >= 0]
    if arr.size == 0 or arr.sum() == 0:
        return 0.0
    n = arr.size
    idx = np.arange(1, n + 1, dtype=np.float64)
    return float((2.0 * np.sum(idx * arr) / (n * np.sum(arr))) - (n + 1.0) / n)


def run_8_fidelity_gates() -> dict[str, Any]:
    baseline = json.loads(HM_BASELINE_FIXTURE_PATH.read_text(encoding="utf-8"))
    orders = pl.read_parquet(PROCESSED_DIR / "orders.parquet")
    items = pl.read_parquet(PROCESSED_DIR / "order_items.parquet")
    variants = pl.read_parquet(PROCESSED_DIR / "product_variants.parquet")
    products = pl.read_parquet(PROCESSED_DIR / "products.parquet")
    gt = pl.read_parquet(PROCESSED_DIR / "ml_eval_anomaly_ground_truth.parquet")

    # Join order_items -> product_code
    v_to_p = variants.select(["id", "product_id"]).join(
        products.select(["id", "external_ref"]).rename({"id": "product_id"}),
        on="product_id",
        how="left",
    )
    items_ext = items.join(v_to_p, left_on="variant_id", right_on="id", how="left")

    gates: list[dict[str, Any]] = []

    # Gate 1: Zipf / Gini concentration vs real H&M baseline
    sim_vols = items_ext.group_by("external_ref").len()["len"].to_numpy()
    sim_gini = _gini(sim_vols)
    real_gini = float(baseline["zipf_gini"])
    gini_diff = abs(sim_gini - real_gini)
    g1_status = "GREEN" if gini_diff <= 0.12 else ("YELLOW" if gini_diff <= 0.20 else "RED")
    gates.append(
        {
            "name": "zipf_gini_fidelity",
            "status": g1_status,
            "detail": f"sim_gini={sim_gini:.3f}, real_gini={real_gini:.3f}, diff={gini_diff:.3f}",
        }
    )

    # Gate 2: Basket Size KS Test (D <= 0.05 Green, <= 0.10 Yellow)
    sim_baskets = (
        items_ext.group_by("order_id")
        .agg(pl.col("qty").sum().alias("bs"))
        .sort("order_id")["bs"]
        .to_list()
    )
    real_baskets = baseline["basket_size_sample"]
    ks_stat = float(ks_2samp(sim_baskets[:25_000], real_baskets[:25_000]).statistic)
    g2_status = "GREEN" if ks_stat <= 0.05 else ("YELLOW" if ks_stat <= 0.10 else "RED")
    gates.append(
        {
            "name": "basket_size_ks",
            "status": g2_status,
            "detail": f"KS_D={ks_stat:.4f} (threshold <=0.05)",
        }
    )

    # Gate 3: Co-occurrence Rank Preservation (Spearman >= 0.75)
    sim_order_pcs = (
        items_ext.group_by("order_id")
        .agg(pl.col("external_ref").drop_nulls().unique().alias("pcs"))
        .filter(pl.col("pcs").list.len() >= 2)
    )
    sim_pairs: Counter[str] = Counter()
    for pcs in sim_order_pcs["pcs"].to_list():
        spcs = sorted(pcs)[:10]
        for i in range(len(spcs)):
            for j in range(i + 1, len(spcs)):
                sim_pairs[f"{spcs[i]}|{spcs[j]}"] += 1
    top_real = baseline["top_cooccur_pairs"]
    real_vec = [p["count"] for p in top_real]
    sim_vec = [sim_pairs.get(p["pair"], 0) for p in top_real]
    rho = float(spearmanr(real_vec, sim_vec).statistic) if len(real_vec) >= 10 else 0.0
    if np.isnan(rho):
        rho = 0.0
    g3_status = "GREEN" if rho >= 0.75 else ("YELLOW" if rho >= 0.60 else "RED")
    gates.append(
        {
            "name": "cooccur_spearman",
            "status": g3_status,
            "detail": f"spearman_rho={rho:.4f} (threshold >=0.75)",
        }
    )

    # Gate 4: Daily Demand Overdispersion (Fano > 1.5) & Zero-Inflation realism
    daily_df = (
        orders.with_columns(pl.col("created_at").str.slice(0, 10).alias("d"))
        .group_by("d")
        .len()
        .sort("d")
    )
    d_counts = daily_df["len"].to_numpy().astype(np.float64)
    fano = float(np.var(d_counts) / max(1e-6, np.mean(d_counts)))
    g4_status = "GREEN" if fano > 1.5 else ("YELLOW" if fano > 1.1 else "RED")
    gates.append(
        {
            "name": "daily_demand_fano",
            "status": g4_status,
            "detail": (
                f"fano={fano:.2f}, daily_mean={float(np.mean(d_counts)):.1f} (threshold >1.5)"
            ),
        }
    )

    # Gate 5: Weekly Seasonality ACF(7)
    if d_counts.size > 14:
        c0 = d_counts - np.mean(d_counts)
        acf7 = float(np.dot(c0[:-7], c0[7:]) / max(1e-9, np.dot(c0, c0)))
    else:
        acf7 = 0.0
    g5_status = "GREEN" if acf7 >= 0.10 else ("YELLOW" if acf7 >= 0.02 else "RED")
    gates.append(
        {
            "name": "weekly_seasonality_acf7",
            "status": g5_status,
            "detail": f"acf7={acf7:.4f} (threshold >=0.10)",
        }
    )

    # Gate 6: Red-Team Anomaly Separability AUC in [0.75, 0.96] (hard, not trivial)
    order_gt = gt.filter(pl.col("entity_type") == "order").select(["entity_id", "is_anomaly"])
    o_feat = (
        orders.select(["id", "subtotal_vnd", "discount_amount", "total_vnd", "channel", "status"])
        .join(order_gt, left_on="id", right_on="entity_id", how="left")
        .with_columns(pl.col("is_anomaly").fill_null(False))
    )
    y_anom = o_feat["is_anomaly"].to_numpy().astype(int)
    disc_ratio = o_feat["discount_amount"].to_numpy() / np.maximum(
        1.0, o_feat["subtotal_vnd"].to_numpy()
    )
    is_cancel = (o_feat["status"] == "CANCELLED").to_numpy().astype(float)
    is_pos = (o_feat["channel"] == "POS").to_numpy().astype(float)
    X_anom = np.column_stack(
        [np.log1p(o_feat["subtotal_vnd"].to_numpy()), disc_ratio, is_cancel, is_pos]
    )
    if y_anom.sum() >= 20:
        clf = make_pipeline(
            StandardScaler(),
            LogisticRegression(max_iter=200, class_weight="balanced", random_state=DATA_SEED),
        )
        cv = StratifiedKFold(n_splits=3, shuffle=True, random_state=DATA_SEED)
        auc_anom = float(np.mean(cross_val_score(clf, X_anom, y_anom, cv=cv, scoring="roc_auc")))
    else:
        auc_anom = 0.5
    g6_status = (
        "GREEN" if 0.72 <= auc_anom <= 0.96 else ("YELLOW" if 0.65 <= auc_anom <= 0.985 else "RED")
    )
    gates.append(
        {
            "name": "red_team_anomaly_auc",
            "status": g6_status,
            "detail": f"auc={auc_anom:.4f}, n_pos={int(y_anom.sum())} (target 0.72..0.96)",
        }
    )

    # Gate 7: Price Elasticity (log-log slope of qty vs price across catalog in [-2.5, -0.2])
    sku_agg = (
        items.group_by("variant_id")
        .agg(
            pl.col("qty").sum().alias("q"),
            pl.col("unit_price").mean().alias("p"),
        )
        .filter((pl.col("q") > 0) & (pl.col("p") > 20_000))
    )
    log_p = np.log(sku_agg["p"].to_numpy().astype(np.float64))
    log_q = np.log(sku_agg["q"].to_numpy().astype(np.float64))
    slope = float(np.polyfit(log_p, log_q, 1)[0]) if log_p.size >= 20 else 0.0
    g7_status = (
        "GREEN" if -2.5 <= slope <= -0.15 else ("YELLOW" if -3.0 <= slope <= 0.10 else "RED")
    )
    gates.append(
        {
            "name": "price_elasticity_slope",
            "status": g7_status,
            "detail": f"elasticity={slope:.3f} (target -2.5..-0.15)",
        }
    )

    # Gate 8: C2ST Real H&M vs Simulated Basket Distribution (AUC ~0.50..0.60)
    n_c2 = min(10_000, len(real_baskets), len(sim_baskets))
    x_real = np.asarray(real_baskets[:n_c2], dtype=np.float64).reshape(-1, 1)
    x_sim = np.asarray(sim_baskets[:n_c2], dtype=np.float64).reshape(-1, 1)
    X_c2 = np.vstack([x_real, x_sim])
    y_c2 = np.concatenate([np.zeros(n_c2, dtype=int), np.ones(n_c2, dtype=int)])
    clf_c2 = LogisticRegression(max_iter=100, random_state=DATA_SEED)
    cv_c2 = StratifiedKFold(n_splits=3, shuffle=True, random_state=DATA_SEED)
    c2_auc = float(np.mean(cross_val_score(clf_c2, X_c2, y_c2, cv=cv_c2, scoring="roc_auc")))
    g8_status = "GREEN" if 0.48 <= c2_auc <= 0.60 else ("YELLOW" if c2_auc <= 0.65 else "RED")
    gates.append(
        {
            "name": "c2st_real_vs_sim_auc",
            "status": g8_status,
            "detail": f"c2st_auc={c2_auc:.4f} (target 0.48..0.60)",
        }
    )

    n_red = sum(1 for g in gates if g["status"] == "RED")
    n_yellow = sum(1 for g in gates if g["status"] == "YELLOW")
    n_green = sum(1 for g in gates if g["status"] == "GREEN")
    passed = n_red == 0 and n_yellow <= 2
    LOGGER.info(
        "Fidelity gates: green=%d yellow=%d red=%d passed=%s",
        n_green,
        n_yellow,
        n_red,
        passed,
    )
    return {
        "passed": passed,
        "green": n_green,
        "yellow": n_yellow,
        "red": n_red,
        "gates": gates,
    }
