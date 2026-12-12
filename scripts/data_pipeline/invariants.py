import json
import logging
from typing import Any

import psycopg

from scripts.data_pipeline.config import (
    REPORTS_DIR,
    TARGET_PRODUCTS,
    TARGET_VARIANTS,
    PipelineEnv,
    verify_ean13,
)

LOGGER = logging.getLogger("koma.data_pipeline.invariants")


def _fetch_one(cur: psycopg.Cursor) -> tuple[Any, ...]:
    row = cur.fetchone()
    if row is None:
        raise RuntimeError("Expected single-row query result, got None")
    return row


def run_18_invariants(env: PipelineEnv) -> dict[str, Any]:
    results: list[tuple[str, bool, str]] = []
    with psycopg.connect(env.dsn_session) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM public.products")
            n_prod = int(_fetch_one(cur)[0])
            cur.execute("SELECT count(*) FROM public.product_variants")
            n_var = int(_fetch_one(cur)[0])
            results.append(
                (
                    "catalog_counts",
                    n_prod == TARGET_PRODUCTS and n_var == TARGET_VARIANTS,
                    f"products={n_prod}, variants={n_var}",
                )
            )

            cur.execute("SELECT ean13 FROM public.product_variants")
            bad_ean = sum(1 for (code,) in cur.fetchall() if not verify_ean13(code))
            results.append(("ean13_vn_mod10", bad_ean == 0, f"invalid={bad_ean}"))

            cur.execute(
                "SELECT count(*) FROM public.product_images WHERE image_key NOT LIKE 'products/%'"
            )
            bad_img = int(_fetch_one(cur)[0])
            results.append(("image_key_contract", bad_img == 0, f"invalid={bad_img}"))

            cur.execute(
                """
                SELECT count(*) FROM public.inventory_balances b
                LEFT JOIN (
                  SELECT variant_id, warehouse_id, sum(delta_on_hand) AS s
                  FROM public.inventory_ledger GROUP BY 1, 2
                ) l USING (variant_id, warehouse_id)
                WHERE b.on_hand <> COALESCE(l.s, 0)
                """
            )
            inv_mismatch = int(_fetch_one(cur)[0])
            results.append(
                ("inventory_ledger_reconciled", inv_mismatch == 0, f"mismatches={inv_mismatch}")
            )

            cur.execute(
                """
                SELECT count(*) FROM public.inventory_balances
                WHERE on_hand < 0 OR reserved < 0 OR available < 0
                """
            )
            neg_stock = int(_fetch_one(cur)[0])
            results.append(("no_negative_stock", neg_stock == 0, f"negative={neg_stock}"))

            cur.execute(
                """
                SELECT count(*) FROM public.orders o
                JOIN (
                    SELECT order_id, sum(qty * unit_price) AS s
                    FROM public.order_items GROUP BY 1
                ) i ON i.order_id = o.id
                WHERE o.subtotal_vnd <> i.s
                """
            )
            sub_mismatch = int(_fetch_one(cur)[0])
            results.append(
                ("order_subtotal_exact", sub_mismatch == 0, f"mismatches={sub_mismatch}")
            )

            cur.execute(
                """
                SELECT count(*) FROM public.orders o
                JOIN (
                    SELECT order_id, sum(voucher_discount_allocated) AS d
                    FROM public.order_items GROUP BY 1
                ) i ON i.order_id = o.id
                WHERE o.discount_amount <> i.d
                """
            )
            disc_mismatch = int(_fetch_one(cur)[0])
            results.append(
                ("hamilton_discount_exact", disc_mismatch == 0, f"mismatches={disc_mismatch}")
            )

            cur.execute(
                """
                SELECT count(*) FROM public.orders
                WHERE total_vnd <> subtotal_vnd - discount_amount + shipping_fee_vnd
                """
            )
            tot_mismatch = int(_fetch_one(cur)[0])
            results.append(("order_total_exact", tot_mismatch == 0, f"mismatches={tot_mismatch}"))

            cur.execute(
                """
                SELECT count(*) FROM public.orders
                WHERE channel IN ('SHOPEE', 'TIKTOK')
                  AND (
                      platform_fee_vnd <= 0
                      OR platform_tax_withheld_vnd <> round(total_vnd * 0.015)::bigint
                  )
                """
            )
            bad_mkt = int(_fetch_one(cur)[0])
            results.append(("marketplace_fee_and_tax_1_5pct", bad_mkt == 0, f"invalid={bad_mkt}"))

            cur.execute("SELECT count(*) FROM public.payment_ledger WHERE signed_amount_vnd < 0")
            neg_ledger = int(_fetch_one(cur)[0])
            results.append(
                ("payment_ledger_signed_entries", neg_ledger > 0, f"negative_entries={neg_ledger}")
            )

            cur.execute(
                """
                SELECT count(*) FROM public.products p
                JOIN public.product_variants v ON v.product_id = p.id
                WHERE p.spu_code = 'KOMA-DEMO-15K' AND v.sale_price = 15000
                """
            )
            demo_15k = int(_fetch_one(cur)[0])
            results.append(("fixture_koma_demo_15k", demo_15k >= 1, f"variants={demo_15k}"))

            cur.execute(
                """
                SELECT count(*) FROM public.inventory_balances b
                JOIN public.warehouses w ON w.id = b.warehouse_id
                WHERE w.code = 'HCM-Q1' AND b.available = 1
                """
            )
            demo_q1 = int(_fetch_one(cur)[0])
            results.append(("fixture_hcm_q1_available_1", demo_q1 >= 1, f"skus={demo_q1}"))

            cur.execute(
                """
                SELECT count(*) FROM public.inventory_balances b
                JOIN public.warehouses w ON w.id = b.warehouse_id
                WHERE w.code = 'HCM-TD' AND b.available >= 10
                """
            )
            demo_bopis = int(_fetch_one(cur)[0])
            results.append(("fixture_hcm_td_bopis", demo_bopis >= 1, f"skus={demo_bopis}"))

            cur.execute(
                """
                SELECT count(*) FROM public.products p
                LEFT JOIN public.product_reviews r ON r.product_id = p.id
                WHERE p.is_active = TRUE AND r.id IS NULL
                """
            )
            cold_start = int(_fetch_one(cur)[0])
            results.append(
                ("fixture_cold_start_zero_reviews", cold_start >= 5, f"products={cold_start}")
            )

            cur.execute(
                """
                SELECT count(*) FROM public.product_reviews r
                JOIN public.orders o ON o.id = r.order_id
                WHERE r.verified_purchase = TRUE AND o.status <> 'COMPLETED'
                """
            )
            bad_rev = int(_fetch_one(cur)[0])
            results.append(("verified_reviews_completed_only", bad_rev == 0, f"invalid={bad_rev}"))

            cur.execute(
                """
                SELECT
                  (
                      SELECT count(*) FROM public.users
                      WHERE phone_hmac IS NOT NULL AND length(phone_hmac) <> 64
                  )
                  + (SELECT count(*) FROM public.consent_logs WHERE length(ip_hmac) <> 64)
                """
            )
            bad_pii = int(_fetch_one(cur)[0])
            results.append(("pii_and_ip_hmac_64hex", bad_pii == 0, f"invalid={bad_pii}"))

            cur.execute(
                "SELECT prev_hash, event_hash FROM public.audit_events ORDER BY created_at, id"
            )
            chain = cur.fetchall()
            broken = sum(1 for i in range(1, len(chain)) if chain[i][0] != chain[i - 1][1])
            results.append(
                (
                    "audit_hash_chain_intact",
                    len(chain) > 0 and broken == 0,
                    f"rows={len(chain)}, broken={broken}",
                )
            )

            cur.execute(
                """
                SELECT
                  round(100.0 * count(*) FILTER (WHERE c >= 2) / NULLIF(count(*), 0), 2),
                  round(pg_database_size(current_database()) / 1048576.0, 2)
                FROM (SELECT order_id, count(*) AS c FROM public.order_items GROUP BY 1) t
                """
            )
            multi_pct, db_mb = _fetch_one(cur)
            multi_pct_f = float(multi_pct or 0)
            db_mb_f = float(db_mb or 0)
            results.append(
                (
                    "multi_item_and_db_under_220mb",
                    multi_pct_f >= 30.0 and db_mb_f < 220.0,
                    f"multi_item={multi_pct_f}%, db_mb={db_mb_f}MB",
                )
            )

    passed = sum(1 for _, ok, _ in results if ok)
    report = {
        "passed": passed,
        "total": len(results),
        "db_size_mb": db_mb_f,
        "multi_item_pct": multi_pct_f,
        "checks": [{"name": n, "ok": ok, "detail": d} for n, ok, d in results],
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    (REPORTS_DIR / "data_quality_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    md_lines = [
        "# KOMA STUDIO — Phase 1 Data Quality Report",
        "",
        f"- **Invariants:** `{passed}/{len(results)}`",
        f"- **Supabase DB Size:** `{db_mb_f} MB` (limit `< 220 MB`)",
        f"- **Multi-item Orders (Item-CF density):** `{multi_pct_f}%`",
        "",
        "| Check | Status | Detail |",
        "| :--- | :--- | :--- |",
    ]
    for name, ok, detail in results:
        md_lines.append(f"| `{name}` | {'PASS' if ok else 'FAIL'} | {detail} |")
    (REPORTS_DIR / "data_quality_report.md").write_text(
        "\n".join(md_lines) + "\n", encoding="utf-8"
    )

    if passed != len(results):
        failed = [n for n, ok, _ in results if not ok]
        raise RuntimeError(f"Invariants failed ({passed}/{len(results)}): {failed}")
    LOGGER.info("All %d/%d data invariants passed (db=%.2f MB)", passed, len(results), db_mb_f)
    return report
