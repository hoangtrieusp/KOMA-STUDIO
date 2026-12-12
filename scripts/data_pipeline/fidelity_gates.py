import json
import logging
from collections import Counter, defaultdict, deque
from datetime import datetime
from typing import Any

import numpy as np
import polars as pl
from scipy.stats import ks_2samp, spearmanr
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_score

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
    rng_sample = np.random.default_rng(DATA_SEED)
    sim_baskets = (
        items_ext.group_by("order_id")
        .agg(pl.col("qty").sum().alias("bs"))
        .sort("order_id")["bs"]
        .to_numpy()
        .copy()
    )
    real_baskets = np.asarray(baseline["basket_size_sample"], dtype=np.float64).copy()
    rng_sample.shuffle(sim_baskets)
    rng_sample.shuffle(real_baskets)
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

    # Gate 6: Red-Team Anomaly Separability (strictly pre-outcome causal features + temporal split)
    splits = pl.read_parquet(PROCESSED_DIR / "ml_eval_recsys_eval_splits.parquet").select(
        ["order_id", "split"]
    )
    order_gt = (
        gt.filter(pl.col("entity_type") == "order")
        .select(["entity_id", "is_anomaly", "is_hard_negative"])
        .unique(subset=["entity_id"], keep="first")
    )
    o_feat = (
        orders.select(
            [
                "id",
                "user_id",
                "cashier_id",
                "ip_hmac",
                "shipping_address",
                "subtotal_vnd",
                "discount_amount",
                "channel",
                "created_at",
            ]
        )
        .join(splits, left_on="id", right_on="order_id", how="left")
        .join(order_gt, left_on="id", right_on="entity_id", how="left")
        .with_columns(
            pl.col("is_anomaly").fill_null(False),
            pl.col("is_hard_negative").fill_null(False),
            pl.col("split").fill_null("train"),
        )
        .sort(["created_at", "id"])
    )

    # Strictly causal rolling behavioral & graph features (computed from history < created_at)
    user_ts_1h: dict[str, deque[float]] = defaultdict(deque)
    user_disc_24h: dict[str, deque[float]] = defaultdict(deque)
    ip_users_30d: dict[str, deque[tuple[float, str]]] = defaultdict(deque)
    addr_users_30d: dict[str, deque[tuple[float, str]]] = defaultdict(deque)
    cashier_disc_30d: dict[str, deque[tuple[float, float]]] = defaultdict(deque)

    feats: list[list[float]] = []
    for row in o_feat.iter_rows(named=True):
        ts_sec = datetime.fromisoformat(str(row["created_at"])).timestamp()
        uid = str(row["user_id"])
        sub = float(row["subtotal_vnd"] or 0)
        disc = float(row["discount_amount"] or 0)
        disc_ratio = disc / max(1.0, sub)
        is_pos = 1.0 if row["channel"] == "POS" else 0.0

        u1h = user_ts_1h[uid]
        while u1h and ts_sec - u1h[0] > 3600.0:
            u1h.popleft()
        prior_u1h = float(len(u1h))

        u24 = user_disc_24h[uid]
        while u24 and ts_sec - u24[0] > 86400.0:
            u24.popleft()
        prior_u24_disc = float(len(u24))

        ip_h = str(row["ip_hmac"] or "")
        ip_q = ip_users_30d[ip_h]
        while ip_q and ts_sec - ip_q[0][0] > 30.0 * 86400.0:
            ip_q.popleft()
        prior_ip_users = float(len({u for _, u in ip_q if u != uid})) if ip_h else 0.0

        addr = str(row["shipping_address"] or "")
        addr_q = addr_users_30d[addr]
        while addr_q and ts_sec - addr_q[0][0] > 30.0 * 86400.0:
            addr_q.popleft()
        prior_addr_users = float(len({u for _, u in addr_q if u != uid})) if addr else 0.0

        cid = str(row["cashier_id"] or "")
        if cid and is_pos > 0.5:
            cq = cashier_disc_30d[cid]
            while cq and ts_sec - cq[0][0] > 30.0 * 86400.0:
                cq.popleft()
            prior_cashier_rate = float(np.mean([r for _, r in cq])) if cq else 0.02
            cq.append((ts_sec, disc_ratio))
        else:
            prior_cashier_rate = 0.0

        feats.append(
            [
                float(np.log1p(sub)),
                disc_ratio,
                is_pos,
                prior_u1h,
                prior_u24_disc,
                prior_ip_users,
                prior_addr_users,
                prior_cashier_rate,
            ]
        )

        # Update causal state AFTER extracting features for current order
        u1h.append(ts_sec)
        if disc > 0:
            u24.append(ts_sec)
        if ip_h:
            ip_q.append((ts_sec, uid))
        if addr:
            addr_q.append((ts_sec, uid))

    X_anom = np.asarray(feats, dtype=np.float64)
    y_anom = o_feat["is_anomaly"].to_numpy().astype(int)
    split_arr = o_feat["split"].to_numpy()
    hard_neg_arr = o_feat["is_hard_negative"].to_numpy().astype(bool)

    train_mask = split_arr == "train"
    test_mask = split_arr == "test"
    if y_anom[train_mask].sum() >= 20 and y_anom[test_mask].sum() >= 10:
        clf = HistGradientBoostingClassifier(
            max_depth=4,
            max_iter=120,
            learning_rate=0.05,
            min_samples_leaf=20,
            random_state=DATA_SEED,
        )
        clf.fit(X_anom[train_mask], y_anom[train_mask])
        probs_test = clf.predict_proba(X_anom[test_mask])[:, 1]
        y_test = y_anom[test_mask]
        auc_anom = float(roc_auc_score(y_test, probs_test))
        pr_auc = float(average_precision_score(y_test, probs_test))
        top50_idx = np.argsort(-probs_test)[:50]
        hn_fp_top50 = int(hard_neg_arr[test_mask][top50_idx].sum())
    else:
        auc_anom = 0.5
        pr_auc = 0.0
        hn_fp_top50 = 0

    g6_status = (
        "GREEN"
        if (0.72 <= auc_anom <= 0.99 and pr_auc >= 0.25)
        else ("YELLOW" if (0.65 <= auc_anom <= 0.995 and pr_auc >= 0.15) else "RED")
    )
    gates.append(
        {
            "name": "red_team_anomaly_auc",
            "status": g6_status,
            "detail": (
                f"temporal_roc={auc_anom:.4f}, pr_auc={pr_auc:.4f}, "
                f"hn_fp_top50={hn_fp_top50}, n_test_pos={int(y_anom[test_mask].sum())} "
                "(target roc 0.72..0.99, pr >=0.25)"
            ),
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
