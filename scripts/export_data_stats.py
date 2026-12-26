"""Export live descriptive statistics and data-quality gates for KOMA STUDIO.

Usage:
    uv run python scripts/export_data_stats.py
    uv run python scripts/export_data_stats.py --json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import asyncpg
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")

CORE_TABLES: tuple[tuple[str, str | None], ...] = (
    ("categories", "created_at"),
    ("products", "created_at"),
    ("product_variants", "created_at"),
    ("product_images", "created_at"),
    ("warehouses", "created_at"),
    ("users", "created_at"),
    ("inventory_balances", "updated_at"),
    ("stock_reservations", "created_at"),
    ("stock_transfers", "created_at"),
    ("inventory_adjustments", "created_at"),
    ("orders", "created_at"),
    ("order_items", "created_at"),
    ("payment_attempts", "created_at"),
    ("user_events", "created_at"),
    ("daily_funnel_agg", "event_date"),
    ("product_reviews", "created_at"),
    ("review_absa_predictions", "created_at"),
    ("product_aspect_qc_summary", "updated_at"),
    ("anomaly_alerts", "created_at"),
    ("audit_events", "created_at"),
    ("vouchers", "created_at"),
    ("affiliate_partners", "created_at"),
    ("newsletter_subscribers", "created_at"),
)


def resolve_dsn() -> str:
    for candidate in (
        os.environ.get("DATABASE_URL"),
        os.environ.get("DATABASE_URL_SESSION"),
        dotenv_values(ROOT / "apps" / "api" / ".env").get("DATABASE_URL"),
        dotenv_values(ROOT / "scripts" / ".env").get("DATABASE_URL_SESSION"),
    ):
        if candidate and candidate.strip():
            return candidate.strip()
    raise RuntimeError("Missing DATABASE_URL or DATABASE_URL_SESSION in env/.env")


def _fmt_dt(val: Any) -> str:
    if val is None:
        return "—"
    if isinstance(val, datetime):
        return val.astimezone(VN_TZ).strftime("%Y-%m-%d %H:%M")
    return str(val)


async def collect_stats(dsn: str) -> dict[str, Any]:
    conn = await asyncpg.connect(dsn, statement_cache_size=0)
    try:
        table_stats: list[dict[str, Any]] = []
        for tbl, ts_col in CORE_TABLES:
            exists = await conn.fetchval(
                "SELECT to_regclass($1) IS NOT NULL",
                f"public.{tbl}",
            )
            if not exists:
                table_stats.append(
                    {"table": tbl, "rows": None, "min_ts": None, "max_ts": None}
                )
                continue
            if ts_col:
                has_col = await conn.fetchval(
                    """
                    SELECT EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
                    )
                    """,
                    tbl,
                    ts_col,
                )
                if has_col:
                    row = await conn.fetchrow(
                        f"SELECT COUNT(*)::bigint AS cnt, MIN({ts_col}) AS mn, "
                        f"MAX({ts_col}) AS mx FROM public.{tbl}"
                    )
                    table_stats.append(
                        {
                            "table": tbl,
                            "rows": int(row["cnt"]),
                            "min_ts": _fmt_dt(row["mn"]),
                            "max_ts": _fmt_dt(row["mx"]),
                        }
                    )
                    continue
            cnt = await conn.fetchval(f"SELECT COUNT(*)::bigint FROM public.{tbl}")
            table_stats.append(
                {"table": tbl, "rows": int(cnt), "min_ts": "—", "max_ts": "—"}
            )

        category_dist = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT c.slug, c.name, COUNT(p.id)::bigint AS product_count
                FROM public.categories c
                LEFT JOIN public.products p ON p.category_id = c.id
                GROUP BY c.slug, c.name
                ORDER BY product_count DESC, c.slug ASC
                """
            )
        ]

        order_status_dist = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT status::text AS status, COUNT(*)::bigint AS orders,
                       COALESCE(SUM(total_vnd), 0)::bigint AS gmv_vnd
                FROM public.orders
                GROUP BY status
                ORDER BY orders DESC
                """
            )
        ]

        order_channel_dist = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT channel::text AS channel, COUNT(*)::bigint AS orders,
                       COALESCE(SUM(total_vnd), 0)::bigint AS gmv_vnd
                FROM public.orders
                GROUP BY channel
                ORDER BY orders DESC
                """
            )
        ]

        monthly_orders = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT to_char(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') AS month,
                       COUNT(*)::bigint AS orders,
                       COALESCE(SUM(total_vnd), 0)::bigint AS gmv_vnd
                FROM public.orders
                GROUP BY 1
                ORDER BY 1 DESC
                LIMIT 12
                """
            )
        ]

        event_type_dist = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT event_type::text AS event_type,
                       COUNT(*)::bigint AS events,
                       COUNT(DISTINCT session_id)::bigint AS sessions
                FROM public.user_events
                GROUP BY event_type
                ORDER BY events DESC
                """
            )
        ]

        device_dist = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT COALESCE(NULLIF(LOWER(TRIM(device_type)), ''), 'unknown') AS device_type,
                       COUNT(*)::bigint AS events,
                       COUNT(DISTINCT session_id)::bigint AS sessions
                FROM public.user_events
                GROUP BY 1
                ORDER BY events DESC
                """
            )
        ]

        utm_source_dist = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT COALESCE(NULLIF(LOWER(TRIM(utm_source)), ''), 'direct') AS utm_source,
                       COUNT(*)::bigint AS events,
                       COUNT(DISTINCT session_id)::bigint AS sessions
                FROM public.user_events
                GROUP BY 1
                ORDER BY events DESC
                LIMIT 10
                """
            )
        ]

        utm_campaign_dist = [
            dict(r)
            for r in await conn.fetch(
                """
                SELECT COALESCE(
                           NULLIF(TRIM(utm_campaign), ''),
                           '(không có chiến dịch)'
                       ) AS utm_campaign,
                       COUNT(*)::bigint AS events,
                       COUNT(DISTINCT session_id)::bigint AS sessions
                FROM public.user_events
                GROUP BY 1
                ORDER BY events DESC
                LIMIT 10
                """
            )
        ]

        freshness = dict(
            await conn.fetchrow(
                """
                SELECT
                    (SELECT COUNT(*)::bigint FROM public.orders
                     WHERE created_at >= NOW() - INTERVAL '7 days') AS orders_7d,
                    (SELECT COUNT(*)::bigint FROM public.orders
                     WHERE created_at >= NOW() - INTERVAL '30 days') AS orders_30d,
                    (SELECT COUNT(*)::bigint FROM public.user_events
                     WHERE created_at >= NOW() - INTERVAL '7 days') AS events_7d,
                    (SELECT COUNT(*)::bigint FROM public.user_events
                     WHERE created_at >= NOW() - INTERVAL '30 days') AS events_30d,
                    (SELECT COUNT(*)::bigint FROM public.inventory_balances
                     WHERE on_hand < 0 OR reserved < 0) AS negative_inventory_rows,
                    (SELECT COUNT(*)::bigint FROM public.user_events
                     WHERE device_type IS NULL OR TRIM(device_type) = '') AS null_device_rows,
                    (SELECT EXTRACT(DAY FROM (MAX(created_at) - MIN(created_at)))::int
                     FROM public.orders) AS order_span_days,
                    (SELECT MAX(created_at) FROM public.orders) AS latest_order_at,
                    (SELECT MAX(created_at) FROM public.user_events) AS latest_event_at
                """
            )
        )
        freshness["latest_order_at"] = _fmt_dt(freshness["latest_order_at"])
        freshness["latest_event_at"] = _fmt_dt(freshness["latest_event_at"])

        sess_map = {r["event_type"]: int(r["sessions"]) for r in event_type_dist}
        pv = sess_map.get("page_view", 0)
        prod_v = sess_map.get("product_view", 0)
        atc = sess_map.get("add_to_cart", 0)
        bc = sess_map.get("begin_checkout", 0)
        pur = sess_map.get("purchase", 0)
        funnel_monotonic = (pv >= prod_v >= atc >= bc >= pur) or (
            prod_v >= atc >= bc >= pur and pv == 0
        )

        prod_rows = next((t["rows"] or 0 for t in table_stats if t["table"] == "products"), 0)
        order_rows = next((t["rows"] or 0 for t in table_stats if t["table"] == "orders"), 0)
        gates = {
            "products_ge_50": prod_rows >= 50,
            "orders_ge_500": order_rows >= 500,
            "span_ge_90d": (freshness["order_span_days"] or 0) >= 90,
            "orders_7d_gt_0": (freshness["orders_7d"] or 0) > 0,
            "events_7d_gt_0": (freshness["events_7d"] or 0) > 0,
            "zero_negative_inventory": (freshness["negative_inventory_rows"] or 0) == 0,
            "zero_null_device_type": (freshness["null_device_rows"] or 0) == 0,
            "funnel_monotonic": funnel_monotonic,
        }

        return {
            "generated_at_vn": datetime.now(VN_TZ).strftime("%Y-%m-%d %H:%M:%S +07:00"),
            "tables": table_stats,
            "categories": category_dist,
            "order_statuses": order_status_dist,
            "order_channels": order_channel_dist,
            "monthly_orders": list(reversed(monthly_orders)),
            "event_types": event_type_dist,
            "devices": device_dist,
            "utm_sources": utm_source_dist,
            "utm_campaigns": utm_campaign_dist,
            "freshness": freshness,
            "gates": gates,
        }
    finally:
        await conn.close()


def render_markdown(stats: dict[str, Any]) -> str:
    lines: list[str] = [
        f"# Thống kê Mô tả Dữ liệu Live (Snapshot: {stats['generated_at_vn']})",
        "",
        "## 1. Kiểm định Cổng Chất lượng Dữ liệu (Data Quality Gates)",
        "",
        "| Cổng kiểm định | Kết quả |",
        "| :--- | :--- |",
    ]
    for k, ok in stats["gates"].items():
        lines.append(f"| `{k}` | {'PASS' if ok else 'FAIL'} |")

    f = stats["freshness"]
    lines.extend([
        "",
        (
            f"- **Đơn hàng 7 ngày gần nhất**: `{f['orders_7d']:,}` | "
            f"**30 ngày gần nhất**: `{f['orders_30d']:,}` | "
            f"**Đơn mới nhất**: `{f['latest_order_at']}`"
        ),
        (
            f"- **Sự kiện web 7 ngày gần nhất**: `{f['events_7d']:,}` | "
            f"**30 ngày gần nhất**: `{f['events_30d']:,}` | "
            f"**Sự kiện mới nhất**: `{f['latest_event_at']}`"
        ),
        (
            f"- **Chuỗi thời gian đơn hàng**: `{f['order_span_days']}` ngày | "
            f"**Tồn kho âm**: `{f['negative_inventory_rows']}` | "
            f"**`device_type` rỗng**: `{f['null_device_rows']}`"
        ),
        "",
        "## 2. Quy mô từng bảng (Row Counts & Time Range +07:00)",
        "",
        "| Bảng | Số dòng | Mốc đầu (+07:00) | Mốc cuối (+07:00) |",
        "| :--- | ---: | :--- | :--- |",
    ])
    for t in stats["tables"]:
        rows = f"{t['rows']:,}" if t["rows"] is not None else "N/A"
        min_ts = t["min_ts"] or "—"
        max_ts = t["max_ts"] or "—"
        lines.append(f"| `public.{t['table']}` | {rows} | {min_ts} | {max_ts} |")

    lines.extend([
        "",
        "## 3. Phân bố Sản phẩm theo Danh mục",
        "",
        "| Danh mục | Slug | Số sản phẩm |",
        "| :--- | :--- | ---: |",
    ])
    for c in stats["categories"]:
        lines.append(f"| {c['name']} | `{c['slug']}` | {c['product_count']:,} |")

    lines.extend([
        "",
        "## 4. Phân bố Đơn hàng theo Kênh & Trạng thái",
        "",
        "| Kênh bán | Số đơn | Tổng giá trị (VND) |",
        "| :--- | ---: | ---: |",
    ])
    for r in stats["order_channels"]:
        lines.append(f"| `{r['channel']}` | {r['orders']:,} | {r['gmv_vnd']:,} |")

    lines.extend([
        "",
        "| Trạng thái đơn | Số đơn | Tổng giá trị (VND) |",
        "| :--- | ---: | ---: |",
    ])
    for r in stats["order_statuses"]:
        lines.append(f"| `{r['status']}` | {r['orders']:,} | {r['gmv_vnd']:,} |")

    lines.extend([
        "",
        "## 5. Chuỗi thời gian Đơn hàng theo Tháng (gần nhất)",
        "",
        "| Tháng | Số đơn | Tổng GMV (VND) |",
        "| :--- | ---: | ---: |",
    ])
    for r in stats["monthly_orders"]:
        lines.append(f"| `{r['month']}` | {r['orders']:,} | {r['gmv_vnd']:,} |")

    lines.extend([
        "",
        "## 6. Dữ liệu Hành vi Web (`user_events`): Phễu, Thiết bị & UTM",
        "",
        "| Sự kiện | Tổng lượt | Phiên duy nhất |",
        "| :--- | ---: | ---: |",
    ])
    for r in stats["event_types"]:
        lines.append(f"| `{r['event_type']}` | {r['events']:,} | {r['sessions']:,} |")

    lines.extend([
        "",
        "| Thiết bị (`device_type`) | Tổng lượt | Phiên duy nhất |",
        "| :--- | ---: | ---: |",
    ])
    for r in stats["devices"]:
        lines.append(f"| `{r['device_type']}` | {r['events']:,} | {r['sessions']:,} |")

    lines.extend([
        "",
        "| Nguồn (`utm_source`) | Tổng lượt | Phiên duy nhất |",
        "| :--- | ---: | ---: |",
    ])
    for r in stats["utm_sources"]:
        lines.append(f"| `{r['utm_source']}` | {r['events']:,} | {r['sessions']:,} |")

    lines.extend([
        "",
        "| Chiến dịch (`utm_campaign`) | Tổng lượt | Phiên duy nhất |",
        "| :--- | ---: | ---: |",
    ])
    for r in stats["utm_campaigns"]:
        lines.append(f"| `{r['utm_campaign']}` | {r['events']:,} | {r['sessions']:,} |")

    return "\n".join(lines) + "\n"


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Export KOMA STUDIO descriptive data stats.")
    parser.add_argument("--json", action="store_true", help="Output raw JSON instead of Markdown.")
    parser.add_argument("--out", type=Path, default=None, help="Optional output file path.")
    args = parser.parse_args()

    dsn = resolve_dsn()
    stats = asyncio.run(collect_stats(dsn))
    output = (
        json.dumps(stats, ensure_ascii=False, indent=2)
        if args.json
        else render_markdown(stats)
    )

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(output, encoding="utf-8")
        print(f"Wrote stats to {args.out}")
    else:
        print(output)


if __name__ == "__main__":
    main()
