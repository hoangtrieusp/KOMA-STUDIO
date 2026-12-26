"""Pure CSV & Excel (.xlsx) export formatters for Analytics BI.

Keeps serialization, CWE-1236 formula-injection sanitization, Vietnamese labels,
and urgency sorting decoupled from database I/O in `service.py`.
"""

from __future__ import annotations

import csv
import io
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone

from app.modules.analytics_bi.schemas import (
    ForecastResponse,
    MerchandisingResponse,
)
from app.modules.analytics_bi.xlsx_builder import build_xlsx_bytes

_FORMULA_PREFIXES = ("=", "+", "-", "@", "|", "\t", "\r", "\n")
_INVISIBLE_LEAD_CHARS = " \t\ufeff\u200b\u200c\u200d"

WAREHOUSE_VI_LABELS: dict[str, str] = {
    "HUB-HCM": "Kho Tổng Thủ Đức",
    "HCM-Q1": "Cửa hàng Quận 1",
    "HCM-TD": "Cửa hàng Thủ Đức",
    "HN-CG": "Cửa hàng Cầu Giấy",
}

STOCK_STATUS_VI_LABELS: dict[str, str] = {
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

STOCK_STATUS_PRIORITY: dict[str, int] = {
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


def sanitize_csv_cell(value: object) -> str:
    """Neutralize CSV formula injection (CWE-1236) and normalize control chars."""
    if value is None:
        return ""
    text = str(value).replace("\r\n", " ").replace("\r", " ").replace("\n", " ")
    stripped = text.lstrip(_INVISIBLE_LEAD_CHARS)
    if not text:
        return ""
    if text[0] in _FORMULA_PREFIXES or (stripped and stripped[0] in ("=", "+", "-", "@", "|")):
        return "'" + text
    return text


def format_csv_row(values: list[object]) -> bytes:
    """Encode a single CSV row as UTF-8 CRLF bytes with CWE-1236 sanitization."""
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n")
    writer.writerow([sanitize_csv_cell(v) for v in values])
    return buf.getvalue().encode("utf-8")


def iter_po_csv_chunks(
    forecast: ForecastResponse,
    *,
    include_bom: bool = True,
) -> Iterator[bytes]:
    """Yield UTF-8 CSV chunks for Purchase Order recommendations."""
    if include_bom:
        yield b"\xef\xbb\xbf"
    yield format_csv_row(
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
        yield format_csv_row(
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


def iter_transfers_csv_chunks(
    merch: MerchandisingResponse,
    *,
    include_bom: bool = True,
) -> Iterator[bytes]:
    """Yield UTF-8 CSV chunks for Cross-Branch Transfer recommendations."""
    if include_bom:
        yield b"\xef\xbb\xbf"
    yield format_csv_row(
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
        yield format_csv_row(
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


def _now_vn_timestamp() -> str:
    return datetime.now(timezone(timedelta(hours=7))).strftime("%d/%m/%Y %H:%M")


def _scope_label(warehouse_code: str | None) -> str:
    if not warehouse_code:
        return "Tất cả chi nhánh"
    return WAREHOUSE_VI_LABELS.get(warehouse_code, warehouse_code)


def render_po_xlsx(
    forecast: ForecastResponse,
    *,
    warehouse_code: str | None = None,
) -> bytes:
    """Render a styled Vietnamese Excel (.xlsx) workbook for PO recommendations."""
    sorted_items = sorted(
        forecast.top_sku_forecasts,
        key=lambda x: (
            STOCK_STATUS_PRIORITY.get((x.stock_status or "").upper(), 5),
            -x.suggested_reorder_qty,
        ),
    )
    rows: list[list[object]] = [
        [
            item.sku,
            item.product_name,
            item.size or "—",
            item.color or "—",
            WAREHOUSE_VI_LABELS.get(item.warehouse_code, item.warehouse_code),
            int(item.available_qty),
            int(item.forecast_28d_q50),
            int(item.forecast_28d_q90),
            int(item.suggested_reorder_qty),
            STOCK_STATUS_VI_LABELS.get((item.stock_status or "").upper(), item.stock_status),
        ]
        for item in sorted_items
    ]

    return build_xlsx_bytes(
        sheet_name="DeXuatNhapHang",
        title="KOMA STUDIO — ĐỀ XUẤT NHẬP HÀNG (28 NGÀY)",
        subtitle=(
            f"Phạm vi: {_scope_label(warehouse_code)} · "
            f"Ngày xuất: {_now_vn_timestamp()} · Tổng số mã: {len(rows)}"
        ),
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


def render_transfers_xlsx(
    merch: MerchandisingResponse,
    *,
    warehouse_code: str | None = None,
) -> bytes:
    """Render a styled Vietnamese Excel (.xlsx) workbook for cross-branch transfers."""
    rows: list[list[object]] = [
        [
            item.sku,
            item.product_name,
            item.size or "—",
            item.color or "—",
            WAREHOUSE_VI_LABELS.get(item.donor_warehouse_code, item.donor_warehouse_code),
            int(item.donor_available),
            WAREHOUSE_VI_LABELS.get(item.receiver_warehouse_code, item.receiver_warehouse_code),
            int(item.receiver_available),
            int(item.suggested_transfer_qty),
        ]
        for item in merch.transfer_opportunities
    ]

    return build_xlsx_bytes(
        sheet_name="PhieuDieuChuyen",
        title="KOMA STUDIO — ĐỀ XUẤT ĐIỀU CHUYỂN NỘI BỘ",
        subtitle=(
            f"Phạm vi: {_scope_label(warehouse_code)} · "
            f"Ngày xuất: {_now_vn_timestamp()} · Tổng dòng điều chuyển: {len(rows)}"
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
