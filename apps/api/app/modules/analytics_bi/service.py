"""Business logic service for KOMA STUDIO Analytics & BI module."""

from __future__ import annotations

import asyncio
import base64
import csv
import io
import json
import os
import sys
import time
from collections import OrderedDict
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import date, timedelta
from pathlib import Path
from typing import Any, TypeVar
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode

from app.core.deps import raise_api_error
from app.modules.analytics_bi.repo import AnalyticsBIRepo
from app.modules.analytics_bi.schemas import (
    AffiliatePartnerItem,
    AnomalyAlertItem,
    AspectScorecardItem,
    BranchBreakdownItem,
    BrokenSizeRunItem,
    ChannelBreakdownItem,
    ChannelReturnBreakdownItem,
    CohortSeriesPoint,
    CustomerMixSummary,
    DailyFunnelPoint,
    DailyRevenuePoint,
    DeadStockItem,
    DeadStockSummary,
    ForecastResponse,
    FunnelConversionRates,
    FunnelResponse,
    FunnelTotals,
    MerchandisingResponse,
    ModulePingResponse,
    OverviewDeltas,
    OverviewKPIs,
    OverviewResponse,
    QcProductAlertItem,
    RoundingMeta,
    SampleReviewItem,
    SecurityHealthResponse,
    SizeStockCell,
    SkuForecastItem,
    TopProductItem,
    TransferOpportunityItem,
    UtmBreakdownItem,
    VocQcSummaryResponse,
    WarehouseHealthItem,
)

RSS_LIMIT_MB = 380
ALLOWED_CHANNELS: frozenset[str] = frozenset({"WEB", "SHOPEE", "TIKTOK", "POS"})
ALLOWED_WAREHOUSES: frozenset[str] = frozenset({"HUB-HCM", "HCM-Q1", "HCM-TD", "HN-CG"})
MAX_DATE_RANGE_DAYS = 366
ANALYTICS_CACHE_MAX_ENTRIES = 128
ANALYTICS_CACHE_TTL_SEC = 45.0
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r", "\n")

T = TypeVar("T")


class AnalyticsProblemError(Exception):
    """Domain validation/contract error formatted as RFC 9457 application/problem+json."""

    def __init__(
        self,
        *,
        status_code: int,
        title: str,
        detail: str,
        problem_type: str = "https://koma.studio/problems/invalid-parameter",
        code: str = "VALIDATION_ERROR",
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.title = title
        self.detail = detail
        self.problem_type = problem_type
        self.code = code


class _BoundedAnalyticsCache:
    """In-process bounded LRU/TTL cache with per-key singleflight locks (Render 512MB safe)."""

    def __init__(
        self,
        *,
        max_entries: int = ANALYTICS_CACHE_MAX_ENTRIES,
        ttl_sec: float = ANALYTICS_CACHE_TTL_SEC,
    ) -> None:
        self._max_entries = max_entries
        self._ttl_sec = ttl_sec
        self._store: OrderedDict[tuple[Any, ...], tuple[float, Any]] = OrderedDict()
        self._locks: dict[tuple[Any, ...], asyncio.Lock] = {}
        self.hits = 0
        self.misses = 0

    def _evict_expired(self, now: float) -> None:
        expired = [k for k, (exp, _) in self._store.items() if exp <= now]
        for k in expired:
            self._store.pop(k, None)

    async def get_or_load(
        self,
        key: tuple[Any, ...],
        loader: Callable[[], Awaitable[T]],
    ) -> T:
        now = time.monotonic()
        entry = self._store.get(key)
        if entry is not None and entry[0] > now:
            self._store.move_to_end(key)
            self.hits += 1
            return entry[1]  # type: ignore[no-any-return]

        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            now = time.monotonic()
            entry = self._store.get(key)
            if entry is not None and entry[0] > now:
                self._store.move_to_end(key)
                self.hits += 1
                return entry[1]  # type: ignore[no-any-return]

            self.misses += 1
            value = await loader()
            self._evict_expired(now)
            self._store[key] = (now + self._ttl_sec, value)
            self._store.move_to_end(key)
            while len(self._store) > self._max_entries:
                evicted_key, _ = self._store.popitem(last=False)
                self._locks.pop(evicted_key, None)
            return value

    def clear(self) -> None:
        self._store.clear()
        self._locks.clear()
        self.hits = 0
        self.misses = 0

    def stats(self) -> dict[str, int]:
        return {
            "entries": len(self._store),
            "max_entries": self._max_entries,
            "hits": self.hits,
            "misses": self.misses,
        }


_ANALYTICS_CACHE = _BoundedAnalyticsCache()


def clear_analytics_cache() -> None:
    _ANALYTICS_CACHE.clear()


def get_analytics_cache_stats() -> dict[str, int]:
    return _ANALYTICS_CACHE.stats()


def sanitize_csv_cell(value: object) -> str:
    """Neutralize CSV formula injection (CWE-1236) and normalize control chars."""
    if value is None:
        return ""
    text = str(value).replace("\r\n", " ").replace("\r", " ").replace("\n", " ")
    stripped = text.lstrip(" \t")
    if not text:
        return ""
    if text[0] in _FORMULA_PREFIXES or (stripped and stripped[0] in ("=", "+", "-", "@")):
        return "'" + text
    return text


def encode_dead_stock_cursor(tied_capital_vnd: int, variant_id: UUID) -> str:
    payload = json.dumps(
        {"c": int(tied_capital_vnd), "v": str(variant_id)},
        separators=(",", ":"),
    ).encode("utf-8")
    return base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")


def decode_dead_stock_cursor(cursor: str) -> tuple[int, UUID]:
    raw = cursor.strip()
    if not raw or len(raw) > 256:
        raise AnalyticsProblemError(
            status_code=400,
            title="Invalid Pagination Cursor",
            detail="cursor parameter is empty or exceeds maximum length",
            problem_type="https://koma.studio/problems/invalid-cursor",
        )
    try:
        padded = raw + "=" * (-len(raw) % 4)
        decoded = base64.urlsafe_b64decode(padded.encode("ascii"))
        obj = json.loads(decoded.decode("utf-8"))
        if not isinstance(obj, dict) or "c" not in obj or "v" not in obj:
            raise ValueError("Missing cursor keys")
        tied_capital = obj["c"]
        if isinstance(tied_capital, bool) or not isinstance(tied_capital, int) or tied_capital < 0:
            raise ValueError("Invalid tied_capital cursor value")
        variant_id = UUID(str(obj["v"]))
        return tied_capital, variant_id
    except Exception as exc:
        raise AnalyticsProblemError(
            status_code=400,
            title="Invalid Pagination Cursor",
            detail="Malformed dead-stock pagination cursor",
            problem_type="https://koma.studio/problems/invalid-cursor",
        ) from exc


def _normalize_channel(channel: str | None) -> str | None:
    if channel is None or not channel.strip():
        return None
    norm = channel.strip().upper()
    if norm not in ALLOWED_CHANNELS:
        raise AnalyticsProblemError(
            status_code=400,
            title="Invalid Channel Filter",
            detail=f"Unsupported channel '{norm}'. Allowed: {', '.join(sorted(ALLOWED_CHANNELS))}",
        )
    return norm


def _normalize_warehouse_code(warehouse_code: str | None) -> str | None:
    if warehouse_code is None or not warehouse_code.strip():
        return None
    norm = warehouse_code.strip().upper()
    if norm not in ALLOWED_WAREHOUSES:
        raise AnalyticsProblemError(
            status_code=400,
            title="Invalid Warehouse Filter",
            detail=(
                f"Unsupported warehouse_code '{norm}'. "
                f"Allowed: {', '.join(sorted(ALLOWED_WAREHOUSES))}"
            ),
        )
    return norm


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


def _safe_pop_pct(current: int, previous: int) -> float | None:
    if previous <= 0:
        return None
    return round(((current - previous) / previous) * 100.0, 2)


def _safe_pop_pp(current_pct: float, previous_pct: float) -> float:
    return round(current_pct - previous_pct, 2)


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
    if start_date is not None and end_date is not None:
        if start_date > end_date:
            raise_api_error(
                400,
                ErrorCode.VALIDATION_ERROR,
                "start_date must be less than or equal to end_date",
            )
        if (end_date - start_date).days > MAX_DATE_RANGE_DAYS:
            raise AnalyticsProblemError(
                status_code=400,
                title="Date Range Exceeds Limit",
                detail=f"Date range cannot exceed {MAX_DATE_RANGE_DAYS} days",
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


async def _fetch_window_kpis(
    repo: AnalyticsBIRepo,
    *,
    start_date: date | None,
    end_date: date | None,
    channel: str | None,
    warehouse_code: str | None,
) -> tuple[OverviewKPIs, list[asyncpg.Record], list[asyncpg.Record]]:
    """Fetch KPIs, daily series, and channel enrichment for a single date window."""
    cross_row = None
    if channel is not None or warehouse_code is not None:
        cross_row = await repo.fetch_cross_filtered_overview_totals(
            start_date=start_date,
            end_date=end_date,
            channel=channel,
            warehouse_code=warehouse_code,
        )

    if cross_row is not None and "order_count" in cross_row:
        order_count = int(cross_row["order_count"])
        gross_subtotal_vnd = (
            int(cross_row["gross_subtotal_vnd"]) if "gross_subtotal_vnd" in cross_row else 0
        )
        discount_total_vnd = (
            int(cross_row["discount_total_vnd"]) if "discount_total_vnd" in cross_row else 0
        )
        refund_total_vnd = (
            int(cross_row["refund_total_vnd"]) if "refund_total_vnd" in cross_row else 0
        )
        gross_revenue_vnd = int(cross_row["gross_revenue_vnd"])
        net_revenue_vnd = min(int(cross_row["net_revenue_vnd"]), gross_revenue_vnd)
        cogs_vnd = int(cross_row["cogs_vnd"])
        marketplace_fee_vnd = int(cross_row["fee_vnd"])
        tax_withheld_vnd = int(cross_row["tax_withheld_vnd"])
        daily_rows = (
            await repo.fetch_cross_filtered_daily_series(
                start_date=start_date,
                end_date=end_date,
                channel=channel,
                warehouse_code=warehouse_code,
            )
            if order_count > 0
            else []
        )
    else:
        rev_row = await repo.fetch_revenue_totals(
            start_date=start_date, end_date=end_date, channel=channel
        )
        branch_row = await repo.fetch_branch_margin_totals(
            start_date=start_date, end_date=end_date, warehouse_code=warehouse_code
        )
        payout_row = await repo.fetch_marketplace_payout_totals(
            start_date=start_date, end_date=end_date, channel=channel
        )
        daily_rows = await repo.fetch_daily_revenue_series(
            start_date=start_date, end_date=end_date, channel=channel
        )
        order_count = int(rev_row["order_count"]) if rev_row else 0
        gross_subtotal_vnd = (
            int(rev_row["gross_subtotal_vnd"])
            if rev_row and "gross_subtotal_vnd" in rev_row
            else 0
        )
        discount_total_vnd = (
            int(rev_row["discount_total_vnd"])
            if rev_row and "discount_total_vnd" in rev_row
            else 0
        )
        refund_total_vnd = 0
        gross_revenue_vnd = int(rev_row["gross_revenue_vnd"]) if rev_row else 0
        raw_net = int(branch_row["net_revenue_vnd"]) if branch_row else 0
        net_revenue_vnd = min(raw_net, gross_revenue_vnd) if gross_revenue_vnd > 0 else raw_net
        cogs_vnd = int(branch_row["cogs_vnd"]) if branch_row else 0
        marketplace_fee_vnd = int(payout_row["fee_vnd"]) if payout_row else 0
        tax_withheld_vnd = int(payout_row["tax_withheld_vnd"]) if payout_row else 0

    enrich_rows = await repo.fetch_channel_pnl_enrichment(
        start_date=start_date,
        end_date=end_date,
        channel=channel,
        warehouse_code=warehouse_code,
    )

    total_scoped_orders = sum(int(r["total_orders"]) for r in enrich_rows if "total_orders" in r)
    total_cancelled = sum(
        int(r["cancelled_orders"]) for r in enrich_rows if "cancelled_orders" in r
    )
    total_returned = sum(int(r["returned_orders"]) for r in enrich_rows if "returned_orders" in r)
    enrich_refund_vnd = sum(int(r["refund_vnd"]) for r in enrich_rows if "refund_vnd" in r)
    if refund_total_vnd == 0 and enrich_refund_vnd > 0:
        refund_total_vnd = enrich_refund_vnd
    if gross_subtotal_vnd == 0 and gross_revenue_vnd > 0:
        gross_subtotal_vnd = gross_revenue_vnd + discount_total_vnd

    gross_margin_vnd = int(net_revenue_vnd - cogs_vnd)
    net_payout_vnd = int(max(0, gross_revenue_vnd - marketplace_fee_vnd - tax_withheld_vnd))
    cm1_vnd = int(net_payout_vnd - cogs_vnd)
    cm1_margin_pct = _safe_margin_pct(cm1_vnd, gross_revenue_vnd)
    shipping_delta_vnd = int(max(0, gross_revenue_vnd - net_revenue_vnd))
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
        gross_subtotal_vnd=int(gross_subtotal_vnd),
        discount_total_vnd=int(discount_total_vnd),
        refund_total_vnd=int(refund_total_vnd),
        net_payout_vnd=net_payout_vnd,
        cm1_vnd=cm1_vnd,
        cm1_margin_pct=cm1_margin_pct,
        cm2_vnd=cm1_vnd,
        cm2_margin_pct=cm1_margin_pct,
        opex_basis="MISSING",
        reported_cm2_is_cm1=True,
        shipping_and_other_delta_vnd=shipping_delta_vnd,
        cancel_rate_pct=_safe_pct(total_cancelled, total_scoped_orders),
        return_rate_pct=_safe_pct(total_returned, total_scoped_orders),
    )
    return kpis, daily_rows, enrich_rows


def _build_kpis_from_pop_slice(
    row: asyncpg.Record,
    prefix: str,
    enrich_rows: list[asyncpg.Record],
) -> OverviewKPIs:
    order_count = int(row[f"{prefix}_order_count"])
    gross_subtotal_vnd = int(row[f"{prefix}_gross_subtotal_vnd"])
    discount_total_vnd = int(row[f"{prefix}_discount_total_vnd"])
    gross_revenue_vnd = int(row[f"{prefix}_gross_revenue_vnd"])
    raw_net = int(row[f"{prefix}_net_revenue_vnd"])
    net_revenue_vnd = min(raw_net, gross_revenue_vnd) if gross_revenue_vnd > 0 else raw_net
    cogs_vnd = int(row[f"{prefix}_cogs_vnd"])
    marketplace_fee_vnd = int(row[f"{prefix}_fee_vnd"])
    tax_withheld_vnd = int(row[f"{prefix}_tax_withheld_vnd"])
    refund_total_vnd = int(row[f"{prefix}_refund_total_vnd"])

    total_scoped_orders = sum(int(r["total_orders"]) for r in enrich_rows if "total_orders" in r)
    total_cancelled = sum(
        int(r["cancelled_orders"]) for r in enrich_rows if "cancelled_orders" in r
    )
    total_returned = sum(int(r["returned_orders"]) for r in enrich_rows if "returned_orders" in r)
    enrich_refund_vnd = sum(int(r["refund_vnd"]) for r in enrich_rows if "refund_vnd" in r)
    if refund_total_vnd == 0 and enrich_refund_vnd > 0:
        refund_total_vnd = enrich_refund_vnd
    if gross_subtotal_vnd == 0 and gross_revenue_vnd > 0:
        gross_subtotal_vnd = gross_revenue_vnd + discount_total_vnd

    gross_margin_vnd = int(net_revenue_vnd - cogs_vnd)
    net_payout_vnd = int(max(0, gross_revenue_vnd - marketplace_fee_vnd - tax_withheld_vnd))
    cm1_vnd = int(net_payout_vnd - cogs_vnd)
    cm1_margin_pct = _safe_margin_pct(cm1_vnd, gross_revenue_vnd)
    shipping_delta_vnd = int(max(0, gross_revenue_vnd - net_revenue_vnd))
    aov_vnd = int(gross_revenue_vnd // order_count) if order_count > 0 else 0

    return OverviewKPIs(
        gross_revenue_vnd=gross_revenue_vnd,
        net_revenue_vnd=net_revenue_vnd,
        cogs_vnd=cogs_vnd,
        gross_margin_vnd=gross_margin_vnd,
        gross_margin_pct=_safe_margin_pct(gross_margin_vnd, net_revenue_vnd),
        marketplace_fee_vnd=marketplace_fee_vnd,
        tax_withheld_vnd=tax_withheld_vnd,
        order_count=order_count,
        aov_vnd=aov_vnd,
        gross_subtotal_vnd=gross_subtotal_vnd,
        discount_total_vnd=discount_total_vnd,
        refund_total_vnd=refund_total_vnd,
        net_payout_vnd=net_payout_vnd,
        cm1_vnd=cm1_vnd,
        cm1_margin_pct=cm1_margin_pct,
        cm2_vnd=cm1_vnd,
        cm2_margin_pct=cm1_margin_pct,
        opex_basis="MISSING",
        reported_cm2_is_cm1=True,
        shipping_and_other_delta_vnd=shipping_delta_vnd,
        cancel_rate_pct=_safe_pct(total_cancelled, total_scoped_orders),
        return_rate_pct=_safe_pct(total_returned, total_scoped_orders),
    )


async def get_overview_analytics(
    pool: asyncpg.Pool,
    *,
    start_date: date | None,
    end_date: date | None,
    channel: str | None,
    warehouse_code: str | None,
) -> OverviewResponse:
    _validate_date_range(start_date, end_date)
    norm_channel = _normalize_channel(channel)
    norm_wh = _normalize_warehouse_code(warehouse_code)

    cache_key = ("overview", id(pool), start_date, end_date, norm_channel, norm_wh)

    async def _load() -> OverviewResponse:
        return await _load_overview_analytics(
            pool,
            start_date=start_date,
            end_date=end_date,
            norm_channel=norm_channel,
            norm_wh=norm_wh,
        )

    return await _ANALYTICS_CACHE.get_or_load(cache_key, _load)


async def _load_overview_analytics(
    pool: asyncpg.Pool,
    *,
    start_date: date | None,
    end_date: date | None,
    norm_channel: str | None,
    norm_wh: str | None,
) -> OverviewResponse:
    async with pool.acquire() as conn:
        repo = AnalyticsBIRepo(conn)
        previous_kpis: OverviewKPIs | None = None
        deltas: OverviewDeltas | None = None
        prev_daily_rows: list[asyncpg.Record] = []

        single_pass_used = False
        if start_date is not None and end_date is not None:
            window_days = (end_date - start_date).days + 1
            prev_end = start_date - timedelta(days=1)
            prev_start = prev_end - timedelta(days=window_days - 1)
            pop_row = await repo.fetch_overview_pop_single_pass(
                prev_start=prev_start,
                prev_end=prev_end,
                start_date=start_date,
                end_date=end_date,
                channel=norm_channel,
                warehouse_code=norm_wh,
            )
            if pop_row is not None and "curr_order_count" in pop_row:
                single_pass_used = True
                enrich_rows = await repo.fetch_channel_pnl_enrichment(
                    start_date=start_date,
                    end_date=end_date,
                    channel=norm_channel,
                    warehouse_code=norm_wh,
                )
                kpis = _build_kpis_from_pop_slice(pop_row, "curr", enrich_rows)
                if norm_channel is not None or norm_wh is not None:
                    daily_rows = (
                        await repo.fetch_cross_filtered_daily_series(
                            start_date=start_date,
                            end_date=end_date,
                            channel=norm_channel,
                            warehouse_code=norm_wh,
                        )
                        if kpis.order_count > 0
                        else []
                    )
                else:
                    daily_rows = await repo.fetch_daily_revenue_series(
                        start_date=start_date,
                        end_date=end_date,
                        channel=norm_channel,
                    )

                prev_order_count = int(pop_row["prev_order_count"])
                if prev_order_count > 0:
                    prev_enrich = await repo.fetch_channel_pnl_enrichment(
                        start_date=prev_start,
                        end_date=prev_end,
                        channel=norm_channel,
                        warehouse_code=norm_wh,
                    )
                    previous_kpis = _build_kpis_from_pop_slice(pop_row, "prev", prev_enrich)
                    if norm_channel is not None or norm_wh is not None:
                        prev_daily_rows = await repo.fetch_cross_filtered_daily_series(
                            start_date=prev_start,
                            end_date=prev_end,
                            channel=norm_channel,
                            warehouse_code=norm_wh,
                        )
                    else:
                        prev_daily_rows = await repo.fetch_daily_revenue_series(
                            start_date=prev_start,
                            end_date=prev_end,
                            channel=norm_channel,
                        )
                    curr_cr = round(kpis.cancel_rate_pct + kpis.return_rate_pct, 2)
                    prev_cr = round(
                        previous_kpis.cancel_rate_pct + previous_kpis.return_rate_pct, 2
                    )
                    deltas = OverviewDeltas(
                        prev_start_date=prev_start,
                        prev_end_date=prev_end,
                        net_revenue_pct=_safe_pop_pct(
                            kpis.net_revenue_vnd, previous_kpis.net_revenue_vnd
                        ),
                        net_payout_pct=_safe_pop_pct(
                            kpis.net_payout_vnd, previous_kpis.net_payout_vnd
                        ),
                        order_count_pct=_safe_pop_pct(kpis.order_count, previous_kpis.order_count),
                        aov_pct=_safe_pop_pct(kpis.aov_vnd, previous_kpis.aov_vnd),
                        gross_margin_pp=_safe_pop_pp(
                            kpis.gross_margin_pct, previous_kpis.gross_margin_pct
                        ),
                        cm2_margin_pp=_safe_pop_pp(
                            kpis.cm2_margin_pct, previous_kpis.cm2_margin_pct
                        ),
                        cancel_return_rate_pp=_safe_pop_pp(curr_cr, prev_cr),
                    )

        if not single_pass_used:
            kpis, daily_rows, enrich_rows = await _fetch_window_kpis(
                repo,
                start_date=start_date,
                end_date=end_date,
                channel=norm_channel,
                warehouse_code=norm_wh,
            )

            # Fallback PoP comparison (used by legacy mocks without single-pass columns)
            if start_date is not None and end_date is not None:
                window_days = (end_date - start_date).days + 1
                prev_end = start_date - timedelta(days=1)
                prev_start = prev_end - timedelta(days=window_days - 1)
                prev_kpis_candidate, prev_daily_rows, _ = await _fetch_window_kpis(
                    repo,
                    start_date=prev_start,
                    end_date=prev_end,
                    channel=norm_channel,
                    warehouse_code=norm_wh,
                )
                if prev_kpis_candidate.order_count > 0:
                    previous_kpis = prev_kpis_candidate
                    curr_cr = round(kpis.cancel_rate_pct + kpis.return_rate_pct, 2)
                    prev_cr = round(
                        previous_kpis.cancel_rate_pct + previous_kpis.return_rate_pct, 2
                    )
                    deltas = OverviewDeltas(
                        prev_start_date=prev_start,
                        prev_end_date=prev_end,
                        net_revenue_pct=_safe_pop_pct(
                            kpis.net_revenue_vnd, previous_kpis.net_revenue_vnd
                        ),
                        net_payout_pct=_safe_pop_pct(
                            kpis.net_payout_vnd, previous_kpis.net_payout_vnd
                        ),
                        order_count_pct=_safe_pop_pct(kpis.order_count, previous_kpis.order_count),
                        aov_pct=_safe_pop_pct(kpis.aov_vnd, previous_kpis.aov_vnd),
                        gross_margin_pp=_safe_pop_pp(
                            kpis.gross_margin_pct, previous_kpis.gross_margin_pct
                        ),
                        cm2_margin_pp=_safe_pop_pp(
                            kpis.cm2_margin_pct, previous_kpis.cm2_margin_pct
                        ),
                        cancel_return_rate_pp=_safe_pop_pp(curr_cr, prev_cr),
                    )

        if norm_wh is not None:
            channel_rows = await repo.fetch_channel_breakdown_by_warehouse(
                start_date=start_date,
                end_date=end_date,
                warehouse_code=norm_wh,
            )
        else:
            channel_rows = await repo.fetch_channel_breakdown(
                start_date=start_date,
                end_date=end_date,
                channel=None if norm_channel is not None else norm_channel,
            )

        if norm_channel is not None:
            branch_rows = await repo.fetch_branch_breakdown_by_channel(
                start_date=start_date,
                end_date=end_date,
                channel=norm_channel,
            )
        else:
            branch_rows = await repo.fetch_branch_breakdown(
                start_date=start_date,
                end_date=end_date,
                warehouse_code=None if norm_wh is not None else norm_wh,
            )

        # Channel enrichment for all channels within active warehouse scope
        all_ch_enrich_rows = (
            enrich_rows
            if norm_channel is None
            else await repo.fetch_channel_pnl_enrichment(
                start_date=start_date,
                end_date=end_date,
                channel=None,
                warehouse_code=norm_wh,
            )
        )

        cohort_rows = await repo.fetch_cohort_series(start_date=start_date, end_date=end_date)
        top_prod_rows = await repo.fetch_top_products(
            start_date=start_date,
            end_date=end_date,
            channel=norm_channel,
            warehouse_code=norm_wh,
            limit=10,
        )
        cust_mix_row = await repo.fetch_customer_mix(
            start_date=start_date,
            end_date=end_date,
            channel=norm_channel,
            warehouse_code=norm_wh,
        )

    enrich_by_channel = {
        str(r["channel"]).upper(): r for r in all_ch_enrich_rows if "channel" in r
    }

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

    previous_daily_series = [
        DailyRevenuePoint(
            revenue_date=r["revenue_date"],
            order_count=int(r["order_count"]),
            gross_subtotal_vnd=int(r["gross_subtotal_vnd"]),
            discount_total_vnd=int(r["discount_total_vnd"]),
            gross_revenue_vnd=int(r["gross_revenue_vnd"]),
        )
        for r in prev_daily_rows
    ]

    channel_breakdown: list[ChannelBreakdownItem] = []
    for r in channel_rows:
        ch = str(r["channel"])
        ch_orders = int(r["order_count"])
        ch_gross = int(r["gross_revenue_vnd"])
        ch_fee = int(r["fee_vnd"])
        ch_tax = int(r["tax_withheld_vnd"])
        raw_payout = int(r["net_payout_vnd"])
        ch_payout = (
            raw_payout if raw_payout > 0 else int(max(0, ch_gross - ch_fee - ch_tax))
        )
        er = enrich_by_channel.get(ch.upper())
        ch_cogs = int(er["cogs_vnd"]) if er and "cogs_vnd" in er else 0
        ch_refund = int(er["refund_vnd"]) if er and "refund_vnd" in er else 0
        ch_total_ord = int(er["total_orders"]) if er and "total_orders" in er else ch_orders
        ch_cancelled = int(er["cancelled_orders"]) if er and "cancelled_orders" in er else 0
        ch_returned = int(er["returned_orders"]) if er and "returned_orders" in er else 0
        ch_cm1 = int(ch_payout - ch_cogs)
        ch_cm1_pct = _safe_margin_pct(ch_cm1, ch_gross)
        channel_breakdown.append(
            ChannelBreakdownItem(
                channel=ch,
                order_count=ch_orders,
                gross_subtotal_vnd=int(r["gross_subtotal_vnd"]),
                discount_total_vnd=int(r["discount_total_vnd"]),
                gross_revenue_vnd=ch_gross,
                fee_vnd=ch_fee,
                tax_withheld_vnd=ch_tax,
                net_payout_vnd=ch_payout,
                cogs_vnd=ch_cogs,
                cm1_vnd=ch_cm1,
                cm1_margin_pct=ch_cm1_pct,
                cm2_vnd=ch_cm1,
                cm2_margin_pct=ch_cm1_pct,
                aov_vnd=int(ch_gross // ch_orders) if ch_orders > 0 else 0,
                cancel_rate_pct=_safe_pct(ch_cancelled, ch_total_ord),
                return_rate_pct=_safe_pct(ch_returned, ch_total_ord),
                refund_vnd=ch_refund,
            )
        )

    branch_breakdown: list[BranchBreakdownItem] = []
    for r in branch_rows:
        b_net = int(r["net_revenue_vnd"])
        b_cogs = int(r["cogs_vnd"])
        b_margin = int(b_net - b_cogs)
        code = str(r["warehouse_code"])
        is_hub = bool(r["is_hub"]) if "is_hub" in r else (code.upper() == "HUB-HCM")
        branch_breakdown.append(
            BranchBreakdownItem(
                warehouse_id=r["warehouse_id"],
                warehouse_code=code,
                warehouse_name=str(r["warehouse_name"]),
                is_hub=is_hub,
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

    top_products: list[TopProductItem] = []
    for r in top_prod_rows:
        if "product_id" not in r:
            continue
        p_net = int(r["net_revenue_vnd"])
        p_cogs = int(r["cogs_vnd"])
        p_gm = int(p_net - p_cogs)
        top_products.append(
            TopProductItem(
                product_id=r["product_id"],
                spu_code=str(r["spu_code"]) if r["spu_code"] is not None else None,
                product_name=str(r["product_name"]),
                category_name=str(r["category_name"]) if r["category_name"] is not None else None,
                units_sold=int(r["units_sold"]),
                net_revenue_vnd=p_net,
                cogs_vnd=p_cogs,
                gross_margin_vnd=p_gm,
                gross_margin_pct=_safe_margin_pct(p_gm, p_net),
                total_sizes=int(r["total_sizes"]),
                low_or_oos_sizes=int(r["low_or_oos_sizes"]),
                available_total=int(r["available_total"]),
            )
        )

    customer_mix: CustomerMixSummary | None = None
    if cust_mix_row is not None and "new_orders" in cust_mix_row:
        new_ord = int(cust_mix_row["new_orders"])
        ret_ord = int(cust_mix_row["returning_orders"])
        guest_ord = int(cust_mix_row["guest_orders"])
        new_cust = int(cust_mix_row["new_customers"])
        ret_cust = int(cust_mix_row["returning_customers"])
        new_rev = int(cust_mix_row["new_revenue_vnd"])
        ret_rev = int(cust_mix_row["returning_revenue_vnd"])
        guest_rev = int(cust_mix_row["guest_revenue_vnd"])
        total_rev = new_rev + ret_rev + guest_rev
        total_cust = new_cust + ret_cust
        customer_mix = CustomerMixSummary(
            new_orders=new_ord,
            returning_orders=ret_ord,
            guest_orders=guest_ord,
            new_customers=new_cust,
            returning_customers=ret_cust,
            new_revenue_vnd=new_rev,
            returning_revenue_vnd=ret_rev,
            guest_revenue_vnd=guest_rev,
            returning_revenue_share_pct=_safe_pct(ret_rev, total_rev),
            repeat_customer_rate_pct=_safe_pct(ret_cust, total_cust),
        )

    return_reasons_by_channel = [
        ChannelReturnBreakdownItem(
            channel=str(r["channel"]),
            total_orders=int(r["total_orders"]),
            cancelled_orders=int(r["cancelled_orders"]),
            returned_orders=int(r["returned_orders"]),
            cancel_rate_pct=_safe_pct(int(r["cancelled_orders"]), int(r["total_orders"])),
            return_rate_pct=_safe_pct(int(r["returned_orders"]), int(r["total_orders"])),
            defective_returns=int(r["defective_returns"]),
            non_defective_returns=int(r["non_defective_returns"]),
            refund_vnd=int(r["refund_vnd"]),
        )
        for r in all_ch_enrich_rows
        if "channel" in r and "total_orders" in r
    ]

    return OverviewResponse(
        start_date=start_date,
        end_date=end_date,
        channel=norm_channel,
        warehouse_code=norm_wh,
        kpis=kpis,
        previous_kpis=previous_kpis,
        deltas=deltas,
        daily_series=daily_series,
        previous_daily_series=previous_daily_series,
        channel_breakdown=channel_breakdown,
        branch_breakdown=branch_breakdown,
        cohort_series=cohort_series,
        top_products=top_products,
        customer_mix=customer_mix,
        return_reasons_by_channel=return_reasons_by_channel,
        rounding_meta=RoundingMeta(),
    )


async def get_merchandising_analytics(
    pool: asyncpg.Pool,
    *,
    warehouse_code: str | None,
    limit: int,
    cursor: str | None = None,
) -> MerchandisingResponse:
    norm_wh = _normalize_warehouse_code(warehouse_code)
    cursor_tied_capital_vnd: int | None = None
    cursor_variant_id: UUID | None = None
    if cursor is not None and cursor.strip():
        cursor_tied_capital_vnd, cursor_variant_id = decode_dead_stock_cursor(cursor)

    cache_key = (
        "merchandising",
        id(pool),
        norm_wh,
        limit,
        cursor_tied_capital_vnd,
        cursor_variant_id,
    )

    async def _load() -> MerchandisingResponse:
        async with pool.acquire() as conn:
            repo = AnalyticsBIRepo(conn)
            broken_rows = await repo.fetch_broken_size_runs(warehouse_code=norm_wh, limit=limit)
            dead_sum_row = await repo.fetch_dead_stock_summary(warehouse_code=norm_wh)
            dead_item_rows = await repo.fetch_dead_stock_items(
                warehouse_code=norm_wh,
                limit=limit + 1,
                cursor_tied_capital_vnd=cursor_tied_capital_vnd,
                cursor_variant_id=cursor_variant_id,
            )
            transfer_rows = await repo.fetch_transfer_opportunities(
                warehouse_code=norm_wh, limit=limit
            )

        broken_size_runs: list[BrokenSizeRunItem] = []
        for r in broken_rows:
            cells: list[SizeStockCell] = []
            for pair in r["size_pairs"] or []:
                parts = str(pair).split(":", 1)
                sz = parts[0]
                avail = int(parts[1]) if len(parts) > 1 and parts[1].lstrip("-").isdigit() else 0
                st = "OOS" if avail <= 0 else ("LOW" if avail <= 10 else "OK")
                cells.append(SizeStockCell(size=sz, available=avail, status=st))
            broken_size_runs.append(
                BrokenSizeRunItem(
                    product_id=r["product_id"],
                    spu_code=str(r["spu_code"]) if r["spu_code"] is not None else None,
                    product_name=str(r["product_name"]),
                    color=str(r["color"]) if r["color"] is not None else None,
                    warehouse_code=str(r["warehouse_code"]),
                    is_hub=bool(r["is_hub"]),
                    total_sizes=int(r["total_sizes"]),
                    low_or_oos_sizes=int(r["low_or_oos_sizes"]),
                    total_available=int(r["total_available"]),
                    min_size_available=int(r["min_size_available"]),
                    size_breakdown=cells,
                )
            )

        has_more = len(dead_item_rows) > limit
        page_rows = dead_item_rows[:limit]
        dead_items = [
            DeadStockItem(
                variant_id=r["variant_id"],
                sku=str(r["sku"]),
                product_name=str(r["product_name"]),
                size=str(r["size"]) if r["size"] is not None else None,
                color=str(r["color"]) if r["color"] is not None else None,
                warehouse_code=str(r["warehouse_code"]),
                available_qty=int(r["available_qty"]),
                unit_cost_vnd=int(r["unit_cost_vnd"]),
                tied_capital_vnd=int(r["tied_capital_vnd"]),
                units_sold_30d=int(r["units_sold_30d"]),
            )
            for r in page_rows
        ]
        next_cursor = (
            encode_dead_stock_cursor(dead_items[-1].tied_capital_vnd, dead_items[-1].variant_id)
            if has_more and dead_items
            else None
        )

        has_dead_sum = dead_sum_row is not None and "total_dead_skus" in dead_sum_row
        aging_buckets: dict[str, int] = {}
        if dead_sum_row is not None and "age_30_59d" in dead_sum_row:
            aging_buckets = {
                "30_59d": int(dead_sum_row["age_30_59d"]),
                "60_89d": int(dead_sum_row["age_60_89d"]),
                "90_119d": int(dead_sum_row["age_90_119d"]),
                "120d_plus": int(dead_sum_row["age_120d_plus"]),
            }

        dead_stock = DeadStockSummary(
            total_dead_skus=int(dead_sum_row["total_dead_skus"]) if has_dead_sum else 0,
            total_dead_units=int(dead_sum_row["total_dead_units"]) if has_dead_sum else 0,
            tied_capital_vnd=int(dead_sum_row["tied_capital_vnd"]) if has_dead_sum else 0,
            aging_buckets=aging_buckets,
            next_cursor=next_cursor,
            has_more=has_more,
            items=dead_items,
        )

        transfer_opportunities = [
            TransferOpportunityItem(
                variant_id=r["variant_id"],
                sku=str(r["sku"]),
                product_name=str(r["product_name"]),
                size=str(r["size"]) if r["size"] is not None else None,
                color=str(r["color"]) if r["color"] is not None else None,
                donor_warehouse_code=str(r["donor_warehouse_code"]),
                donor_available=int(r["donor_available"]),
                receiver_warehouse_code=str(r["receiver_warehouse_code"]),
                receiver_available=int(r["receiver_available"]),
                suggested_transfer_qty=int(r["suggested_transfer_qty"]),
            )
            for r in transfer_rows
        ]

        return MerchandisingResponse(
            warehouse_code=norm_wh,
            broken_size_runs=broken_size_runs,
            dead_stock=dead_stock,
            transfer_opportunities=transfer_opportunities,
        )

    return await _ANALYTICS_CACHE.get_or_load(cache_key, _load)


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
    norm_wh = _normalize_warehouse_code(warehouse_code)

    async with pool.acquire() as conn:
        repo = AnalyticsBIRepo(conn)
        wh_rows = await repo.fetch_warehouse_health(warehouse_code=norm_wh)
        sku_rows = await repo.fetch_top_sku_velocity(warehouse_code=norm_wh, limit=limit)

    warehouse_health = [
        WarehouseHealthItem(
            warehouse_id=r["warehouse_id"],
            warehouse_code=str(r["warehouse_code"]),
            warehouse_name=str(r["warehouse_name"]),
            is_hub=(
                bool(r["is_hub"])
                if "is_hub" in r
                else (str(r["warehouse_code"]).upper() == "HUB-HCM")
            ),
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

    qc_alerts: list[QcProductAlertItem] = []
    for r in alert_rows:
        raw_reviews = r["sample_reviews_json"]
        if isinstance(raw_reviews, str):
            try:
                parsed_reviews = json.loads(raw_reviews)
            except Exception:
                parsed_reviews = []
        elif isinstance(raw_reviews, list):
            parsed_reviews = raw_reviews
        else:
            parsed_reviews = []

        sample_reviews: list[SampleReviewItem] = []
        for rv in parsed_reviews:
            if not isinstance(rv, dict):
                continue
            comment_text = str(rv.get("comment") or "").strip()
            if not comment_text:
                continue
            try:
                sample_reviews.append(
                    SampleReviewItem(
                        review_id=UUID(str(rv["review_id"])),
                        reviewer_name=str(rv.get("reviewer_name") or "Khách mua hàng"),
                        rating=int(rv.get("rating") or 0),
                        created_at=rv["created_at"],
                        order_code=str(rv["order_code"]) if rv.get("order_code") else None,
                        verified_purchase=bool(rv.get("verified_purchase", False)),
                        comment=comment_text,
                    )
                )
            except Exception:
                continue

        qc_alerts.append(
            QcProductAlertItem(
                product_id=r["product_id"],
                spu_code=str(r["spu_code"]) if r["spu_code"] is not None else None,
                product_name=str(r["product_name"]),
                aspect_key=str(r["aspect_key"]),
                n_active=int(r["n_active"]),
                n_neg=int(r["n_neg"]),
                eb_neg_rate=round(float(r["eb_neg_rate"]), 4),
                qc_alert_level=str(r["qc_alert_level"]),
                sample_comments=[rv.comment for rv in sample_reviews[:2]],
                sample_reviews=sample_reviews,
            )
        )

    return VocQcSummaryResponse(
        analyzed_reviews=int(cov_row["analyzed_reviews"]) if cov_row else 0,
        total_reviews=int(cov_row["total_reviews"]) if cov_row else 0,
        total_qc_rows=int(cov_row["total_qc_rows"]) if cov_row else 0,
        flagged_qc_rows=int(cov_row["flagged_qc_rows"]) if cov_row else 0,
        aspect_scorecard=aspect_scorecard,
        qc_alerts=qc_alerts,
    )


def _format_csv_row(values: list[object]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n")
    writer.writerow([sanitize_csv_cell(v) for v in values])
    return buf.getvalue().encode("utf-8")


async def stream_po_csv(
    pool: asyncpg.Pool,
    *,
    warehouse_code: str | None,
    limit: int = 50,
    include_bom: bool = True,
) -> AsyncIterator[bytes]:
    """Stream CWE-1236-sanitized Purchase Order recommendation CSV."""
    forecast = await get_forecast_analytics(
        pool,
        warehouse_code=warehouse_code,
        limit=limit,
    )
    if include_bom:
        yield b"\xef\xbb\xbf"
    yield _format_csv_row(
        [
            "SKU",
            "Product",
            "Size",
            "Color",
            "Warehouse",
            "Available_Qty",
            "Forecast_28d_Q50",
            "Forecast_28d_Q90",
            "Suggested_Reorder_Qty",
            "Stock_Status",
        ]
    )
    for item in forecast.top_sku_forecasts:
        yield _format_csv_row(
            [
                item.sku,
                item.product_name,
                item.size or "",
                item.color or "",
                item.warehouse_code,
                item.available_qty,
                item.forecast_28d_q50,
                item.forecast_28d_q90,
                item.suggested_reorder_qty,
                item.stock_status,
            ]
        )


async def stream_transfers_csv(
    pool: asyncpg.Pool,
    *,
    warehouse_code: str | None,
    limit: int = 50,
    include_bom: bool = True,
) -> AsyncIterator[bytes]:
    """Stream CWE-1236-sanitized Cross-Branch Transfer recommendation CSV."""
    merch = await get_merchandising_analytics(
        pool,
        warehouse_code=warehouse_code,
        limit=limit,
    )
    if include_bom:
        yield b"\xef\xbb\xbf"
    yield _format_csv_row(
        [
            "SKU",
            "Product",
            "Size",
            "Color",
            "Donor_Warehouse",
            "Donor_Available",
            "Receiver_Warehouse",
            "Receiver_Available",
            "Suggested_Transfer_Qty",
        ]
    )
    for item in merch.transfer_opportunities:
        yield _format_csv_row(
            [
                item.sku,
                item.product_name,
                item.size or "",
                item.color or "",
                item.donor_warehouse_code,
                item.donor_available,
                item.receiver_warehouse_code,
                item.receiver_available,
                item.suggested_transfer_qty,
            ]
        )


_WAREHOUSE_VI_LABELS: dict[str, str] = {
    "HUB-HCM": "Kho Tổng Thủ Đức",
    "HCM-Q1": "Cửa hàng Quận 1",
    "HCM-TD": "Cửa hàng Thủ Đức",
    "HN-CG": "Cửa hàng Cầu Giấy",
}

_STOCK_STATUS_VI_LABELS: dict[str, str] = {
    "STOCKOUT": "Hết hàng",
    "OUT_OF_STOCK": "Hết hàng",
    "URGENT": "Nhập gấp",
    "CRITICAL": "Nhập gấp",
    "WATCH": "Theo dõi",
    "LOW": "Theo dõi",
    "HEALTHY": "An toàn",
    "OK": "An toàn",
    "OVERSTOCK": "Tồn cao",
}

_STOCK_STATUS_PRIORITY: dict[str, int] = {
    "STOCKOUT": 0,
    "OUT_OF_STOCK": 0,
    "URGENT": 1,
    "CRITICAL": 1,
    "WATCH": 2,
    "LOW": 2,
    "HEALTHY": 3,
    "OK": 3,
    "OVERSTOCK": 4,
}


async def build_po_xlsx(
    pool: asyncpg.Pool,
    *,
    warehouse_code: str | None,
    limit: int = 50,
) -> bytes:
    """Build a styled Vietnamese Excel (.xlsx) workbook for PO recommendations."""
    from datetime import datetime, timezone

    from app.modules.analytics_bi.xlsx_builder import build_xlsx_bytes

    forecast = await get_forecast_analytics(
        pool,
        warehouse_code=warehouse_code,
        limit=limit,
    )
    sorted_items = sorted(
        forecast.top_sku_forecasts,
        key=lambda x: (
            _STOCK_STATUS_PRIORITY.get((x.stock_status or "").upper(), 5),
            -x.suggested_reorder_qty,
        ),
    )
    scope_label = (
        _WAREHOUSE_VI_LABELS.get(warehouse_code, warehouse_code)
        if warehouse_code
        else "Tất cả chi nhánh"
    )
    now_str = datetime.now(timezone(timedelta(hours=7))).strftime("%d/%m/%Y %H:%M")

    rows: list[list[object]] = [
        [
            item.sku,
            item.product_name,
            item.size or "—",
            item.color or "—",
            _WAREHOUSE_VI_LABELS.get(item.warehouse_code, item.warehouse_code),
            int(item.available_qty),
            int(item.forecast_28d_q50),
            int(item.forecast_28d_q90),
            int(item.suggested_reorder_qty),
            _STOCK_STATUS_VI_LABELS.get((item.stock_status or "").upper(), item.stock_status),
        ]
        for item in sorted_items
    ]

    return build_xlsx_bytes(
        sheet_name="DeXuatNhapHang",
        title="KOMA STUDIO — ĐỀ XUẤT NHẬP HÀNG (28 NGÀY)",
        subtitle=f"Phạm vi: {scope_label} · Ngày xuất: {now_str} · Tổng số mã: {len(rows)}",
        headers=[
            "Mã SKU",
            "Tên sản phẩm",
            "Kích cỡ",
            "Màu sắc",
            "Chi nhánh / Kho",
            "Tồn hiện tại",
            "Dự báo 28 ngày",
            "Mức tối đa 28 ngày",
            "Đề xuất nhập thêm",
            "Trạng thái",
        ],
        rows=rows,
        numeric_cols={5, 6, 7, 8},
    )


async def build_transfers_xlsx(
    pool: asyncpg.Pool,
    *,
    warehouse_code: str | None,
    limit: int = 50,
) -> bytes:
    """Build a styled Vietnamese Excel (.xlsx) workbook for cross-branch transfers."""
    from datetime import datetime, timezone

    from app.modules.analytics_bi.xlsx_builder import build_xlsx_bytes

    merch = await get_merchandising_analytics(
        pool,
        warehouse_code=warehouse_code,
        limit=limit,
    )
    scope_label = (
        _WAREHOUSE_VI_LABELS.get(warehouse_code, warehouse_code)
        if warehouse_code
        else "Tất cả chi nhánh"
    )
    now_str = datetime.now(timezone(timedelta(hours=7))).strftime("%d/%m/%Y %H:%M")

    rows: list[list[object]] = [
        [
            item.sku,
            item.product_name,
            item.size or "—",
            item.color or "—",
            _WAREHOUSE_VI_LABELS.get(item.donor_warehouse_code, item.donor_warehouse_code),
            int(item.donor_available),
            _WAREHOUSE_VI_LABELS.get(item.receiver_warehouse_code, item.receiver_warehouse_code),
            int(item.receiver_available),
            int(item.suggested_transfer_qty),
        ]
        for item in merch.transfer_opportunities
    ]

    return build_xlsx_bytes(
        sheet_name="PhieuDieuChuyen",
        title="KOMA STUDIO — ĐỀ XUẤT ĐIỀU CHUYỂN NỘI BỘ",
        subtitle=(
            f"Phạm vi: {scope_label} · Ngày xuất: {now_str} · Tổng dòng điều chuyển: {len(rows)}"
        ),
        headers=[
            "Mã SKU",
            "Tên sản phẩm",
            "Kích cỡ",
            "Màu sắc",
            "Kho xuất hàng",
            "Tồn kho xuất",
            "Kho nhận hàng",
            "Tồn kho nhận",
            "Số lượng đề xuất chuyển",
        ],
        rows=rows,
        numeric_cols={5, 7, 8},
    )
