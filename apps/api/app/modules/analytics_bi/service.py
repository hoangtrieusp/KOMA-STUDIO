"""Business logic service for KOMA STUDIO Analytics & BI module."""

from __future__ import annotations

import json
import os
import sys
from datetime import date
from pathlib import Path
from typing import Any

import asyncpg
from koma_contracts import ErrorCode

from app.core.deps import raise_api_error
from app.modules.analytics_bi.repo import AnalyticsBIRepo
from app.modules.analytics_bi.schemas import (
    AffiliatePartnerItem,
    AnomalyAlertItem,
    AspectScorecardItem,
    BranchBreakdownItem,
    ChannelBreakdownItem,
    CohortSeriesPoint,
    DailyFunnelPoint,
    DailyRevenuePoint,
    ForecastResponse,
    FunnelConversionRates,
    FunnelResponse,
    FunnelTotals,
    ModulePingResponse,
    OverviewKPIs,
    OverviewResponse,
    QcProductAlertItem,
    SecurityHealthResponse,
    SkuForecastItem,
    UtmBreakdownItem,
    VocQcSummaryResponse,
    WarehouseHealthItem,
)

RSS_LIMIT_MB = 380


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


def _safe_pct(numerator: int, denominator: int) -> float:
    if denominator <= 0:
        return 0.0
    raw = (numerator / denominator) * 100.0
    return round(min(max(raw, 0.0), 100.0), 2)


def _safe_margin_pct(margin_vnd: int, revenue_vnd: int) -> float:
    if revenue_vnd <= 0:
        return 0.0
    return round((margin_vnd / revenue_vnd) * 100.0, 2)


def _parse_explanation_json(raw: Any) -> dict[str, object]:
    if isinstance(raw, dict):
        return {str(k): v for k, v in raw.items()}
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return {str(k): v for k, v in parsed.items()}
        except ValueError:
            return {"raw": raw}
    return {}


def _read_runtime_memory_mb() -> tuple[float, float]:
    """Read current process RSS and Linux cgroup memory in MB (zero heavy deps)."""
    rss_mb = 0.0
    cgroup_mb = 0.0

    # Linux /proc/self/status VmRSS
    proc_status = Path("/proc/self/status")
    if proc_status.exists():
        try:
            for line in proc_status.read_text(encoding="utf-8").splitlines():
                if line.startswith("VmRSS:"):
                    parts = line.split()
                    if len(parts) >= 2:
                        rss_mb = round(int(parts[1]) / 1024.0, 2)
                    break
        except OSError:
            pass

    if rss_mb == 0.0 and sys.platform != "win32":
        try:
            import resource

            ru = resource.getrusage(resource.RUSAGE_SELF)
            divisor = 1024.0 * 1024.0 if sys.platform == "darwin" else 1024.0
            rss_mb = round(ru.ru_maxrss / divisor, 2)
        except Exception:
            pass

    if rss_mb == 0.0 and os.name == "nt":
        # Lightweight Windows fallback via ctypes GetProcessMemoryInfo
        try:
            import ctypes
            from ctypes import wintypes

            class _ProcessMemoryCounters(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            counters = _ProcessMemoryCounters()
            counters.cb = ctypes.sizeof(_ProcessMemoryCounters)
            kernel32 = ctypes.windll.kernel32
            psapi = ctypes.windll.psapi
            kernel32.GetCurrentProcess.restype = wintypes.HANDLE
            psapi.GetProcessMemoryInfo.argtypes = [
                wintypes.HANDLE,
                ctypes.POINTER(_ProcessMemoryCounters),
                wintypes.DWORD,
            ]
            psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
            handle = kernel32.GetCurrentProcess()
            if psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                rss_mb = round(counters.WorkingSetSize / (1024.0 * 1024.0), 2)
        except Exception:
            rss_mb = 0.0

    for cg_path in (
        Path("/sys/fs/cgroup/memory.current"),
        Path("/sys/fs/cgroup/memory/memory.usage_in_bytes"),
    ):
        if cg_path.exists():
            try:
                cgroup_mb = round(int(cg_path.read_text(encoding="utf-8").strip()) / 1_048_576.0, 2)
                break
            except (OSError, ValueError):
                pass

    if cgroup_mb == 0.0:
        cgroup_mb = rss_mb

    return rss_mb, cgroup_mb


def _validate_date_range(start_date: date | None, end_date: date | None) -> None:
    if start_date is not None and end_date is not None and start_date > end_date:
        raise_api_error(
            400,
            ErrorCode.VALIDATION_ERROR,
            "start_date must be less than or equal to end_date",
        )


def _compute_28d_quantiles(units_sold_7d: int) -> tuple[int, int, int]:
    """Deterministic 28-day demand quantiles (q10 <= q50 <= q90) from 7d velocity."""
    base_28d = max(0, int(units_sold_7d)) * 4
    q10 = int(round(base_28d * 0.75))
    q50 = base_28d
    q90 = int(round(base_28d * 1.30))
    if q50 < q10:
        q50 = q10
    if q90 < q50:
        q90 = q50
    return q10, q50, q90


async def get_overview_analytics(
    pool: asyncpg.Pool,
    *,
    start_date: date | None,
    end_date: date | None,
    channel: str | None,
    warehouse_code: str | None,
) -> OverviewResponse:
    _validate_date_range(start_date, end_date)
    norm_channel = channel.strip().upper() if channel and channel.strip() else None
    norm_wh = warehouse_code.strip().upper() if warehouse_code and warehouse_code.strip() else None

    async with pool.acquire() as conn:
        repo = AnalyticsBIRepo(conn)
        cross_row = None
        if norm_channel is not None or norm_wh is not None:
            cross_row = await repo.fetch_cross_filtered_overview_totals(
                start_date=start_date,
                end_date=end_date,
                channel=norm_channel,
                warehouse_code=norm_wh,
            )

        if cross_row is not None and "order_count" in cross_row:
            order_count = int(cross_row["order_count"])
            gross_revenue_vnd = int(cross_row["gross_revenue_vnd"])
            net_revenue_vnd = min(int(cross_row["net_revenue_vnd"]), gross_revenue_vnd)
            cogs_vnd = int(cross_row["cogs_vnd"])
            marketplace_fee_vnd = int(cross_row["fee_vnd"])
            tax_withheld_vnd = int(cross_row["tax_withheld_vnd"])
            daily_rows = (
                await repo.fetch_cross_filtered_daily_series(
                    start_date=start_date,
                    end_date=end_date,
                    channel=norm_channel,
                    warehouse_code=norm_wh,
                )
                if order_count > 0
                else []
            )
            channel_rows = (
                await repo.fetch_channel_breakdown_by_warehouse(
                    start_date=start_date,
                    end_date=end_date,
                    warehouse_code=norm_wh,
                )
                if norm_wh is not None
                else await repo.fetch_channel_breakdown(
                    start_date=start_date, end_date=end_date, channel=None
                )
            )
            branch_rows = (
                await repo.fetch_branch_breakdown_by_channel(
                    start_date=start_date,
                    end_date=end_date,
                    channel=norm_channel,
                )
                if norm_channel is not None
                else await repo.fetch_branch_breakdown(
                    start_date=start_date, end_date=end_date, warehouse_code=None
                )
            )
        else:
            rev_row = await repo.fetch_revenue_totals(
                start_date=start_date, end_date=end_date, channel=norm_channel
            )
            branch_row = await repo.fetch_branch_margin_totals(
                start_date=start_date, end_date=end_date, warehouse_code=norm_wh
            )
            payout_row = await repo.fetch_marketplace_payout_totals(
                start_date=start_date, end_date=end_date, channel=norm_channel
            )
            daily_rows = await repo.fetch_daily_revenue_series(
                start_date=start_date, end_date=end_date, channel=norm_channel
            )
            order_count = int(rev_row["order_count"]) if rev_row else 0
            gross_revenue_vnd = int(rev_row["gross_revenue_vnd"]) if rev_row else 0
            raw_net = int(branch_row["net_revenue_vnd"]) if branch_row else 0
            net_revenue_vnd = min(raw_net, gross_revenue_vnd) if gross_revenue_vnd > 0 else raw_net
            cogs_vnd = int(branch_row["cogs_vnd"]) if branch_row else 0
            marketplace_fee_vnd = int(payout_row["fee_vnd"]) if payout_row else 0
            tax_withheld_vnd = int(payout_row["tax_withheld_vnd"]) if payout_row else 0
            channel_rows = await repo.fetch_channel_breakdown(
                start_date=start_date, end_date=end_date, channel=norm_channel
            )
            branch_rows = await repo.fetch_branch_breakdown(
                start_date=start_date, end_date=end_date, warehouse_code=norm_wh
            )

        cohort_rows = await repo.fetch_cohort_series(start_date=start_date, end_date=end_date)

    gross_margin_vnd = int(net_revenue_vnd - cogs_vnd)
    aov_vnd = int(gross_revenue_vnd // order_count) if order_count > 0 else 0

    kpis = OverviewKPIs(
        gross_revenue_vnd=gross_revenue_vnd,
        net_revenue_vnd=net_revenue_vnd,
        cogs_vnd=cogs_vnd,
        gross_margin_vnd=gross_margin_vnd,
        gross_margin_pct=_safe_margin_pct(gross_margin_vnd, net_revenue_vnd),
        marketplace_fee_vnd=marketplace_fee_vnd,
        tax_withheld_vnd=tax_withheld_vnd,
        order_count=order_count,
        aov_vnd=aov_vnd,
    )

    daily_series = [
        DailyRevenuePoint(
            revenue_date=r["revenue_date"],
            order_count=int(r["order_count"]),
            gross_subtotal_vnd=int(r["gross_subtotal_vnd"]),
            discount_total_vnd=int(r["discount_total_vnd"]),
            gross_revenue_vnd=int(r["gross_revenue_vnd"]),
        )
        for r in daily_rows
    ]

    channel_breakdown = [
        ChannelBreakdownItem(
            channel=str(r["channel"]),
            order_count=int(r["order_count"]),
            gross_subtotal_vnd=int(r["gross_subtotal_vnd"]),
            discount_total_vnd=int(r["discount_total_vnd"]),
            gross_revenue_vnd=int(r["gross_revenue_vnd"]),
            fee_vnd=int(r["fee_vnd"]),
            tax_withheld_vnd=int(r["tax_withheld_vnd"]),
            net_payout_vnd=int(r["net_payout_vnd"]),
        )
        for r in channel_rows
    ]

    branch_breakdown: list[BranchBreakdownItem] = []
    for r in branch_rows:
        b_net = int(r["net_revenue_vnd"])
        b_cogs = int(r["cogs_vnd"])
        b_margin = int(b_net - b_cogs)
        branch_breakdown.append(
            BranchBreakdownItem(
                warehouse_id=r["warehouse_id"],
                warehouse_code=str(r["warehouse_code"]),
                warehouse_name=str(r["warehouse_name"]),
                net_revenue_vnd=b_net,
                cogs_vnd=b_cogs,
                gross_margin_vnd=b_margin,
                margin_pct=_safe_margin_pct(b_margin, b_net),
            )
        )

    cohort_series = [
        CohortSeriesPoint(
            cohort_month=r["cohort_month"],
            customer_count=int(r["customer_count"]),
            cohort_ltv_vnd=int(r["cohort_ltv_vnd"]),
        )
        for r in cohort_rows
    ]

    return OverviewResponse(
        start_date=start_date,
        end_date=end_date,
        channel=norm_channel,
        warehouse_code=norm_wh,
        kpis=kpis,
        daily_series=daily_series,
        channel_breakdown=channel_breakdown,
        branch_breakdown=branch_breakdown,
        cohort_series=cohort_series,
    )


async def get_funnel_analytics(
    pool: asyncpg.Pool,
    *,
    start_date: date | None,
    end_date: date | None,
    utm_source: str | None,
) -> FunnelResponse:
    _validate_date_range(start_date, end_date)
    norm_utm = utm_source.strip() if utm_source and utm_source.strip() else None

    async with pool.acquire() as conn:
        repo = AnalyticsBIRepo(conn)
        totals_row = await repo.fetch_funnel_totals(
            start_date=start_date, end_date=end_date, utm_source=norm_utm
        )
        utm_rows = await repo.fetch_funnel_utm_breakdown(
            start_date=start_date, end_date=end_date, utm_source=norm_utm
        )
        daily_rows = await repo.fetch_daily_funnel(
            start_date=start_date, end_date=end_date, utm_source=norm_utm
        )
        if totals_row is None or (
            int(totals_row["page_views"]) == 0
            and int(totals_row["product_views"]) == 0
            and int(totals_row["add_to_carts"]) == 0
            and int(totals_row["begin_checkouts"]) == 0
            and int(totals_row["purchases"]) == 0
        ):
            agg_totals = await repo.fetch_daily_funnel_agg_totals(
                start_date=start_date, end_date=end_date, utm_source=norm_utm
            )
            if agg_totals is not None and int(agg_totals["page_views"]) > 0:
                totals_row = agg_totals
                utm_rows = await repo.fetch_daily_funnel_agg_utm_breakdown(
                    start_date=start_date, end_date=end_date, utm_source=norm_utm
                )
                daily_rows = await repo.fetch_daily_funnel_agg_series(
                    start_date=start_date, end_date=end_date, utm_source=norm_utm
                )
        affiliate_rows = await repo.fetch_affiliate_partners(
            start_date=start_date, end_date=end_date
        )

    pv = int(totals_row["page_views"]) if totals_row else 0
    prod_v = int(totals_row["product_views"]) if totals_row else 0
    atc = int(totals_row["add_to_carts"]) if totals_row else 0
    bc = int(totals_row["begin_checkouts"]) if totals_row else 0
    purch = int(totals_row["purchases"]) if totals_row else 0

    totals = FunnelTotals(
        page_views=pv,
        product_views=prod_v,
        add_to_carts=atc,
        begin_checkouts=bc,
        purchases=purch,
    )

    conversion_rates = FunnelConversionRates(
        view_to_product_pct=_safe_pct(prod_v, pv),
        product_to_cart_pct=_safe_pct(atc, prod_v),
        cart_to_checkout_pct=_safe_pct(bc, atc),
        checkout_to_purchase_pct=_safe_pct(purch, bc),
        overall_conversion_pct=_safe_pct(purch, pv),
    )

    utm_breakdown = [
        UtmBreakdownItem(
            utm_source=str(r["utm_source"]),
            page_views=int(r["page_views"]),
            product_views=int(r["product_views"]),
            add_to_carts=int(r["add_to_carts"]),
            begin_checkouts=int(r["begin_checkouts"]),
            purchases=int(r["purchases"]),
            conversion_rate_pct=_safe_pct(int(r["purchases"]), int(r["page_views"])),
        )
        for r in utm_rows
    ]

    daily_funnel = [
        DailyFunnelPoint(
            event_date=r["event_date"],
            page_views=int(r["page_views"]),
            product_views=int(r["product_views"]),
            add_to_carts=int(r["add_to_carts"]),
            begin_checkouts=int(r["begin_checkouts"]),
            purchases=int(r["purchases"]),
        )
        for r in daily_rows
    ]

    affiliate_partners = [
        AffiliatePartnerItem(
            id=r["id"],
            code=str(r["code"]),
            display_name=str(r["display_name"]),
            commission_rate_bps=int(r["commission_rate_bps"]),
            status=str(r["status"]),
            orders_count=(
                int(r["orders_count"])
                if "orders_count" in r and r["orders_count"] is not None
                else 0
            ),
            revenue_vnd=(
                int(r["revenue_vnd"])
                if "revenue_vnd" in r and r["revenue_vnd"] is not None
                else 0
            ),
            commission_vnd=(
                int(r["commission_vnd"])
                if "commission_vnd" in r and r["commission_vnd"] is not None
                else 0
            ),
        )
        for r in affiliate_rows
    ]

    return FunnelResponse(
        start_date=start_date,
        end_date=end_date,
        utm_source=norm_utm,
        totals=totals,
        conversion_rates=conversion_rates,
        utm_breakdown=utm_breakdown,
        daily_funnel=daily_funnel,
        affiliate_partners=affiliate_partners,
    )


async def get_forecast_analytics(
    pool: asyncpg.Pool,
    *,
    warehouse_code: str | None,
    limit: int,
) -> ForecastResponse:
    norm_wh = warehouse_code.strip().upper() if warehouse_code and warehouse_code.strip() else None

    async with pool.acquire() as conn:
        repo = AnalyticsBIRepo(conn)
        wh_rows = await repo.fetch_warehouse_health(warehouse_code=norm_wh)
        sku_rows = await repo.fetch_top_sku_velocity(warehouse_code=norm_wh, limit=limit)

    warehouse_health = [
        WarehouseHealthItem(
            warehouse_id=r["warehouse_id"],
            warehouse_code=str(r["warehouse_code"]),
            warehouse_name=str(r["warehouse_name"]),
            total_skus=int(r["total_skus"]),
            stockout_skus=int(r["stockout_skus"]),
            low_stock_skus=int(r["low_stock_skus"]),
            inventory_value_vnd=int(r["inventory_value_vnd"]),
            latitude=float(r["latitude"]) if r["latitude"] is not None else None,
            longitude=float(r["longitude"]) if r["longitude"] is not None else None,
            address=str(r["address"]) if r["address"] is not None else None,
        )
        for r in wh_rows
    ]

    top_sku_forecasts: list[SkuForecastItem] = []
    for r in sku_rows:
        units_7d = int(r["units_sold_7d"])
        q10, q50, q90 = _compute_28d_quantiles(units_7d)
        raw_avail = r["available_qty"] if "available_qty" in r else None
        available_qty = int(raw_avail) if raw_avail is not None else 0
        daily_rate = q50 / 28.0 if q50 > 0 else 0.0
        days_of_cover = round(available_qty / daily_rate, 1) if daily_rate > 0 else None
        suggested_reorder_qty = max(0, q90 - available_qty)
        if (available_qty <= 0 and q50 > 0) or (
            days_of_cover is not None and days_of_cover < 10.0
        ):
            stock_status = "URGENT"
        elif (days_of_cover is not None and days_of_cover < 21.0) or suggested_reorder_qty >= 10:
            stock_status = "WATCH"
        elif days_of_cover is not None and days_of_cover <= 60.0:
            stock_status = "HEALTHY"
        else:
            stock_status = "OVERSTOCK"

        top_sku_forecasts.append(
            SkuForecastItem(
                variant_id=r["variant_id"],
                product_id=r["product_id"] if "product_id" in r else None,
                sku=str(r["sku"]),
                product_name=str(r["product_name"]),
                product_slug=str(r["product_slug"]),
                size=str(r["size"]) if r["size"] is not None else None,
                color=str(r["color"]) if r["color"] is not None else None,
                warehouse_id=r["warehouse_id"],
                warehouse_code=str(r["warehouse_code"]),
                warehouse_name=str(r["warehouse_name"]),
                units_sold_7d=units_7d,
                net_sales_7d_vnd=int(r["net_sales_7d_vnd"]),
                forecast_28d_q10=q10,
                forecast_28d_q50=q50,
                forecast_28d_q90=q90,
                available_qty=available_qty,
                days_of_cover=days_of_cover,
                suggested_reorder_qty=suggested_reorder_qty,
                stock_status=stock_status,
            )
        )

    top_sku_forecasts.sort(
        key=lambda item: (
            -item.suggested_reorder_qty,
            item.days_of_cover if item.days_of_cover is not None else 9999.0,
            -item.units_sold_7d,
        )
    )

    return ForecastResponse(
        warehouse_code=norm_wh,
        limit=limit,
        warehouse_health=warehouse_health,
        top_sku_forecasts=top_sku_forecasts,
    )


async def get_security_health_analytics(
    pool: asyncpg.Pool,
    *,
    limit: int,
) -> SecurityHealthResponse:
    async with pool.acquire() as conn:
        repo = AnalyticsBIRepo(conn)
        open_alerts_count, severity_counts = await repo.fetch_alert_counts()
        alert_rows = await repo.fetch_recent_alerts(limit=limit)
        order_row = await repo.fetch_order_health_counts()
        payment_row = await repo.fetch_payment_health_counts()
        audit_events_count, audit_chain_intact = await repo.fetch_audit_chain_status()

    alerts: list[AnomalyAlertItem] = []
    for r in alert_rows:
        raw_short = r["short_id"] if "short_id" in r else None
        raw_code = r["order_code"] if "order_code" in r else None
        raw_total = r["order_total_vnd"] if "order_total_vnd" in r else None
        raw_ch = r["order_channel"] if "order_channel" in r else None
        alerts.append(
            AnomalyAlertItem(
                id=r["id"],
                short_id=str(raw_short) if raw_short is not None else str(r["id"])[-8:],
                entity_type=str(r["entity_type"]),
                entity_id=r["entity_id"],
                order_code=str(raw_code) if raw_code is not None else None,
                order_total_vnd=int(raw_total) if raw_total is not None else None,
                order_channel=str(raw_ch) if raw_ch is not None else None,
                warehouse_id=r["warehouse_id"],
                warehouse_code=(
                    str(r["warehouse_code"]) if r["warehouse_code"] is not None else None
                ),
                warehouse_name=(
                    str(r["warehouse_name"]) if r["warehouse_name"] is not None else None
                ),
                anomaly_type=str(r["anomaly_type"]),
                severity=str(r["severity"]),
                score=round(float(r["score"]), 4),
                status=str(r["status"]),
                model_version=str(r["model_version"]) if r["model_version"] is not None else None,
                scored_at=r["scored_at"],
                explanation_json=_parse_explanation_json(r["explanation_json"]),
            )
        )

    total_orders = int(order_row["total_orders"]) if order_row else 0
    cancelled_orders = int(order_row["cancelled_orders"]) if order_row else 0
    returned_orders = int(order_row["returned_orders"]) if order_row else 0

    total_attempts = int(payment_row["total_attempts"]) if payment_row else 0
    failed_attempts = int(payment_row["failed_attempts"]) if payment_row else 0

    rss_mb, cgroup_mb = _read_runtime_memory_mb()

    return SecurityHealthResponse(
        open_alerts_count=open_alerts_count,
        severity_counts=severity_counts,
        alerts=alerts,
        order_cancel_rate_pct=_safe_pct(cancelled_orders, total_orders),
        order_return_rate_pct=_safe_pct(returned_orders, total_orders),
        payment_failure_rate_pct=_safe_pct(failed_attempts, total_attempts),
        audit_events_count=audit_events_count,
        audit_chain_intact=audit_chain_intact,
        runtime_rss_mb=rss_mb,
        runtime_cgroup_mb=cgroup_mb,
        rss_limit_mb=RSS_LIMIT_MB,
    )


async def get_voc_qc_summary(
    pool: asyncpg.Pool,
    *,
    limit: int,
) -> VocQcSummaryResponse:
    async with pool.acquire() as conn:
        repo = AnalyticsBIRepo(conn)
        cov_row = await repo.fetch_voc_coverage()
        scorecard_rows = await repo.fetch_voc_aspect_scorecard()
        alert_rows = await repo.fetch_voc_qc_alerts(limit=limit)

    aspect_scorecard = [
        AspectScorecardItem(
            aspect_key=str(r["aspect_key"]),
            n_active=int(r["n_active"]),
            n_pos=int(r["n_pos"]),
            n_neu=int(r["n_neu"]),
            n_neg=int(r["n_neg"]),
            pos_pct=_safe_pct(int(r["n_pos"]), int(r["n_active"])),
            neu_pct=_safe_pct(int(r["n_neu"]), int(r["n_active"])),
            neg_pct=_safe_pct(int(r["n_neg"]), int(r["n_active"])),
            flagged_products_count=int(r["flagged_products_count"]),
        )
        for r in scorecard_rows
    ]

    qc_alerts = [
        QcProductAlertItem(
            product_id=r["product_id"],
            spu_code=str(r["spu_code"]) if r["spu_code"] is not None else None,
            product_name=str(r["product_name"]),
            aspect_key=str(r["aspect_key"]),
            n_active=int(r["n_active"]),
            n_neg=int(r["n_neg"]),
            eb_neg_rate=round(float(r["eb_neg_rate"]), 4),
            qc_alert_level=str(r["qc_alert_level"]),
            sample_comments=[str(c) for c in (r["sample_comments"] or []) if str(c).strip()],
        )
        for r in alert_rows
    ]

    return VocQcSummaryResponse(
        analyzed_reviews=int(cov_row["analyzed_reviews"]) if cov_row else 0,
        total_reviews=int(cov_row["total_reviews"]) if cov_row else 0,
        total_qc_rows=int(cov_row["total_qc_rows"]) if cov_row else 0,
        flagged_qc_rows=int(cov_row["flagged_qc_rows"]) if cov_row else 0,
        aspect_scorecard=aspect_scorecard,
        qc_alerts=qc_alerts,
    )
