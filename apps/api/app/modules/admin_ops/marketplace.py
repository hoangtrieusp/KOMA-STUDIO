"""Shopee & TikTok Shop payout reconciliation, catalog export, and Seller Center CSV import."""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode

from app.core.config import get_settings
from app.core.deps import CurrentUser, enforce_branch_scope, raise_api_error
from app.modules.admin_ops.schemas import (
    MarketplaceChannel,
    MarketplaceChannelSummary,
    MarketplaceImportError,
    MarketplaceOrderImportResponse,
    MarketplacePayoutResponse,
    MarketplacePayoutRow,
    MarketplaceWebhookOrderRequest,
    MarketplaceWebhookOrderResponse,
)
from app.modules.admin_ops.service import append_audit_event
from app.modules.analytics_bi.xlsx_builder import build_xlsx_bytes

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r", "\n")
_DEFAULT_VAT_RATE = 0.08

_HEADER_ALIASES: dict[str, tuple[str, ...]] = {
    "order_code": ("order_code", "ma don hang", "mã đơn hàng", "order id", "order_id", "ma_don"),
    "sku": ("sku", "ma sku", "mã sku", "seller sku", "seller_sku", "sku phân loại hàng"),
    "qty": ("qty", "quantity", "so luong", "số lượng"),
    "unit_price_vnd": (
        "unit_price_vnd",
        "unit_price",
        "gia ban",
        "giá bán",
        "sku unit original price",
        "gia niem yet",
    ),
    "platform_fee_vnd": (
        "platform_fee_vnd",
        "platform_fee",
        "phi san",
        "phí sàn",
        "service fee",
        "commission fee",
    ),
    "platform_tax_withheld_vnd": (
        "platform_tax_withheld_vnd",
        "tax_withheld_vnd",
        "thue san khau tru",
        "thuế sàn khấu trừ",
        "withholding tax",
    ),
    "shipping_recipient": (
        "shipping_recipient",
        "recipient",
        "nguoi nhan",
        "người nhận",
        "buyer username",
    ),
    "shipping_address": (
        "shipping_address",
        "address",
        "dia chi",
        "địa chỉ",
        "delivery address",
    ),
    "tracking_code": ("tracking_code", "ma van don", "mã vận đơn", "tracking number"),
    "shipping_carrier": ("shipping_carrier", "don vi van chuyen", "đơn vị vận chuyển", "carrier"),
}


def _sanitize_csv_cell(value: object) -> str:
    if value is None:
        return ""
    text = str(value).replace("\r\n", " ").replace("\r", " ").replace("\n", " ")
    stripped = text.lstrip(" \t")
    if text and (
        text[0] in _FORMULA_PREFIXES or (stripped and stripped[0] in ("=", "+", "-", "@"))
    ):
        return "'" + text
    return text


def _parse_int_vnd(raw: str | None, default: int = 0) -> int:
    if raw is None:
        return default
    cleaned = raw.strip().replace(",", "").replace(".", "").replace("₫", "").replace("VND", "")
    cleaned = cleaned.replace(" ", "")
    if not cleaned:
        return default
    return int(cleaned)


def _normalize_row(raw_row: dict[str | None, str | None]) -> dict[str, str]:
    lowered = {
        str(k).strip().lower(): (v.strip() if v is not None else "")
        for k, v in raw_row.items()
        if k is not None
    }
    normalized: dict[str, str] = {}
    for canonical, aliases in _HEADER_ALIASES.items():
        for alias in aliases:
            if alias in lowered and lowered[alias] != "":
                normalized[canonical] = lowered[alias]
                break
        normalized.setdefault(canonical, "")
    return normalized


def _build_public_image_url(image_key: str | None) -> str:
    if not image_key:
        return ""
    if image_key.startswith("http://") or image_key.startswith("https://"):
        return image_key
    settings = get_settings()
    base = settings.supabase_url.rstrip("/")
    bucket = settings.supabase_storage_bucket.strip("/")
    key = image_key.lstrip("/")
    return f"{base}/storage/v1/object/public/{bucket}/{key}-md.webp"


async def get_marketplace_payouts(
    pool: asyncpg.Pool,
    *,
    channel: MarketplaceChannel | None = None,
    days: int = 30,
) -> MarketplacePayoutResponse:
    async with pool.acquire() as conn:
        daily_records = await conn.fetch(
            """
            WITH anchor AS (
                SELECT COALESCE(MAX(order_date), CURRENT_DATE) AS max_dt
                FROM public.mv_marketplace_payout_daily
            )
            SELECT
                m.order_date,
                m.channel,
                COALESCE(m.gross_vnd, 0)::bigint AS gross_vnd,
                COALESCE(m.fee_vnd, 0)::bigint AS fee_vnd,
                COALESCE(m.tax_withheld_vnd, 0)::bigint AS tax_withheld_vnd,
                COALESCE(m.net_payout_vnd, 0)::bigint AS net_payout_vnd
            FROM public.mv_marketplace_payout_daily m
            CROSS JOIN anchor a
            WHERE m.channel IN ('SHOPEE', 'TIKTOK')
              AND ($1::text IS NULL OR m.channel = $1)
              AND m.order_date >= (a.max_dt - ($2::int - 1))
            ORDER BY m.order_date DESC, m.channel ASC
            """,
            channel,
            days,
        )

        order_counts = await conn.fetch(
            """
            WITH anchor AS (
                SELECT COALESCE(MAX(order_date), CURRENT_DATE) AS max_dt
                FROM public.mv_marketplace_payout_daily
            )
            SELECT
                o.channel,
                COUNT(*)::int AS total_orders
            FROM public.orders o
            CROSS JOIN anchor a
            WHERE o.channel IN ('SHOPEE', 'TIKTOK')
              AND ($1::text IS NULL OR o.channel = $1)
              AND (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= (a.max_dt - ($2::int - 1))
            GROUP BY o.channel
            """,
            channel,
            days,
        )

    counts_by_channel = {str(r["channel"]): int(r["total_orders"]) for r in order_counts}

    agg: dict[MarketplaceChannel, dict[str, int]] = {}
    daily_rows: list[MarketplacePayoutRow] = []
    for r in daily_records:
        ch_str = str(r["channel"]).upper()
        if ch_str not in ("SHOPEE", "TIKTOK"):
            continue
        ch: MarketplaceChannel = "SHOPEE" if ch_str == "SHOPEE" else "TIKTOK"
        gross = int(r["gross_vnd"])
        fee = int(r["fee_vnd"])
        tax = int(r["tax_withheld_vnd"])
        net = int(r["net_payout_vnd"])
        daily_rows.append(
            MarketplacePayoutRow(
                order_date=r["order_date"].isoformat(),
                channel=ch,
                gross_vnd=gross,
                fee_vnd=fee,
                tax_withheld_vnd=tax,
                net_payout_vnd=net,
            )
        )
        bucket = agg.setdefault(
            ch, {"gross_vnd": 0, "fee_vnd": 0, "tax_withheld_vnd": 0, "net_payout_vnd": 0}
        )
        bucket["gross_vnd"] += gross
        bucket["fee_vnd"] += fee
        bucket["tax_withheld_vnd"] += tax
        bucket["net_payout_vnd"] += net

    target_channels: tuple[MarketplaceChannel, ...] = (
        (channel,) if channel else ("SHOPEE", "TIKTOK")
    )
    summaries: list[MarketplaceChannelSummary] = []
    for ch in target_channels:
        b = agg.get(ch, {"gross_vnd": 0, "fee_vnd": 0, "tax_withheld_vnd": 0, "net_payout_vnd": 0})
        gross = b["gross_vnd"]
        fee = b["fee_vnd"]
        tax = b["tax_withheld_vnd"]
        eff_pct = round(((fee + tax) / gross) * 100.0, 2) if gross > 0 else 0.0
        summaries.append(
            MarketplaceChannelSummary(
                channel=ch,
                total_orders=counts_by_channel.get(ch, 0),
                gross_vnd=gross,
                fee_vnd=fee,
                tax_withheld_vnd=tax,
                net_payout_vnd=b["net_payout_vnd"],
                effective_fee_pct=eff_pct,
            )
        )

    return MarketplacePayoutResponse(
        days=days,
        channel=channel,
        summaries=summaries,
        daily_rows=daily_rows,
    )


async def export_marketplace_catalog(
    pool: asyncpg.Pool,
    *,
    channel: MarketplaceChannel,
    fmt: Literal["xlsx", "csv"],
    warehouse_code: str = "HUB-HCM",
) -> tuple[bytes, str, str]:
    wh_code = warehouse_code.strip().upper() or "HUB-HCM"
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT
                pv.sku,
                p.name AS product_name,
                COALESCE(c.name, 'Thời trang') AS category_name,
                pv.color,
                pv.size,
                pv.list_price::bigint AS list_price_vnd,
                pv.sale_price::bigint AS sale_price_vnd,
                pv.ean13,
                COALESCE(GREATEST(0, inv.available), 0)::int AS available_qty,
                (
                    SELECT pi.image_key
                    FROM public.product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.is_primary DESC, pi.sort_order ASC
                    LIMIT 1
                ) AS image_key
            FROM public.product_variants pv
            JOIN public.products p ON p.id = pv.product_id
            LEFT JOIN public.categories c ON c.id = p.category_id
            LEFT JOIN public.warehouses w ON w.code = $1
            LEFT JOIN public.inventory_balances inv
              ON inv.variant_id = pv.id AND inv.warehouse_id = w.id
            WHERE p.is_active = TRUE
              AND pv.is_active = TRUE
            ORDER BY p.name ASC, pv.sku ASC
            """,
            wh_code,
        )

    if channel == "SHOPEE":
        headers = [
            "Mã SKU",
            "Tên sản phẩm",
            "Ngành hàng",
            "Phân loại (Màu / Size)",
            "Giá niêm yết (VND)",
            "Giá bán sàn (VND)",
            "Tồn kho khả dụng",
            "EAN-13",
            "Link ảnh bìa",
        ]
        sheet_title = f"KOMA STUDIO — Danh mục đăng hàng loạt Shopee ({wh_code})"
    else:
        headers = [
            "Seller SKU",
            "Product Name",
            "Category",
            "Variation",
            "Retail Price (VND)",
            "Sale Price (VND)",
            "Available Stock",
            "Barcode",
            "Main Image URL",
        ]
        sheet_title = f"KOMA STUDIO — TikTok Shop Mass Upload ({wh_code})"

    data_rows: list[list[object]] = [
        [
            str(r["sku"]),
            str(r["product_name"]),
            str(r["category_name"]),
            f"{r['color']} / {r['size']}",
            int(r["list_price_vnd"]),
            int(r["sale_price_vnd"]),
            int(r["available_qty"]),
            str(r["ean13"] or ""),
            _build_public_image_url(str(r["image_key"]) if r["image_key"] else None),
        ]
        for r in rows
    ]

    date_tag = datetime.now(UTC).strftime("%Y%m%d")
    ch_slug = channel.lower()
    if fmt == "xlsx":
        content = build_xlsx_bytes(
            sheet_name=f"{channel}_Catalog",
            title=sheet_title,
            subtitle=(
                f"Xuất lúc {datetime.now(UTC).strftime('%Y-%m-%d %H:%M UTC')}"
                f" · {len(data_rows)} SKU"
            ),
            headers=headers,
            rows=data_rows,
            numeric_cols={4, 5, 6},
        )
        return (
            content,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"koma-{ch_slug}-mass-upload-{wh_code.lower()}-{date_tag}.xlsx",
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for row in data_rows:
        writer.writerow([_sanitize_csv_cell(v) for v in row])
    csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return (
        csv_bytes,
        "text/csv; charset=utf-8",
        f"koma-{ch_slug}-mass-upload-{wh_code.lower()}-{date_tag}.csv",
    )


async def import_marketplace_orders_csv(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    channel: MarketplaceChannel,
    warehouse_code: str,
    csv_bytes: bytes,
    dry_run: bool = False,
) -> MarketplaceOrderImportResponse:
    wh_code = warehouse_code.strip().upper() or "HUB-HCM"
    try:
        decoded = csv_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise_api_error(400, ErrorCode.VALIDATION_ERROR, "File CSV phải mã hóa UTF-8 hợp lệ.")

    reader = csv.DictReader(io.StringIO(decoded))
    if not reader.fieldnames:
        raise_api_error(400, ErrorCode.VALIDATION_ERROR, "File CSV trống hoặc thiếu dòng tiêu đề.")

    parsed_rows: list[tuple[int, dict[str, str]]] = [
        (idx, _normalize_row(raw)) for idx, raw in enumerate(reader, start=2)
    ]
    if not parsed_rows:
        raise_api_error(
            400, ErrorCode.VALIDATION_ERROR, "Không có dòng đơn hàng nào trong file CSV."
        )

    imported = 0
    skipped = 0
    failed = 0
    total_gross = 0
    total_net = 0
    errors: list[MarketplaceImportError] = []

    async with pool.acquire() as conn:
        wh = await conn.fetchrow(
            "SELECT id, code FROM public.warehouses WHERE code = $1",
            wh_code,
        )
        if wh is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, f"Không tìm thấy kho {wh_code}.")
        warehouse_id: UUID = wh["id"]

        enforce_branch_scope(user, warehouse_id)

        for row_num, row in parsed_rows:
            order_code = row["order_code"].strip().upper()
            sku = row["sku"].strip().upper()
            if not order_code or not sku:
                failed += 1
                errors.append(
                    MarketplaceImportError(
                        row_number=row_num,
                        order_code=order_code,
                        sku=sku,
                        reason="Thiếu Mã đơn hàng (order_code) hoặc Mã SKU (sku).",
                    )
                )
                continue

            try:
                qty = _parse_int_vnd(row["qty"], default=0)
                if qty <= 0:
                    raise ValueError("qty <= 0")
            except ValueError:
                failed += 1
                errors.append(
                    MarketplaceImportError(
                        row_number=row_num,
                        order_code=order_code,
                        sku=sku,
                        reason="Số lượng (qty) phải là số nguyên dương.",
                    )
                )
                continue

            existing_id = await conn.fetchval(
                "SELECT id FROM public.orders WHERE order_code = $1",
                order_code,
            )
            if existing_id is not None:
                skipped += 1
                continue

            variant = await conn.fetchrow(
                """
                SELECT id, sku, sale_price, unit_cost
                FROM public.product_variants
                WHERE UPPER(sku) = $1 AND is_active = TRUE
                """,
                sku,
            )
            if variant is None:
                failed += 1
                errors.append(
                    MarketplaceImportError(
                        row_number=row_num,
                        order_code=order_code,
                        sku=sku,
                        reason=f"Không tìm thấy SKU '{sku}' đang hoạt động trong hệ thống.",
                    )
                )
                continue

            try:
                unit_price = _parse_int_vnd(
                    row["unit_price_vnd"], default=int(variant["sale_price"])
                )
                if unit_price <= 0:
                    unit_price = int(variant["sale_price"])
                subtotal = unit_price * qty
                default_fee = int(round(subtotal * (0.215 if channel == "SHOPEE" else 0.235)))
                platform_fee = _parse_int_vnd(row["platform_fee_vnd"], default=default_fee)
                default_tax = int(round(subtotal * 0.015))
                platform_tax = _parse_int_vnd(row["platform_tax_withheld_vnd"], default=default_tax)
            except ValueError:
                failed += 1
                errors.append(
                    MarketplaceImportError(
                        row_number=row_num,
                        order_code=order_code,
                        sku=sku,
                        reason="Giá bán / phí sàn / thuế không đúng định dạng số nguyên VND.",
                    )
                )
                continue

            net_vnd = max(0, subtotal - platform_fee - platform_tax)
            if dry_run:
                imported += 1
                total_gross += subtotal
                total_net += net_vnd
                continue

            try:
                async with conn.transaction():
                    order_row = await conn.fetchrow(
                        """
                        INSERT INTO public.orders (
                            order_code,
                            channel,
                            fulfillment_method,
                            warehouse_id,
                            status,
                            payment_status,
                            subtotal_vnd,
                            discount_amount,
                            shipping_fee_vnd,
                            platform_fee_vnd,
                            platform_tax_withheld_vnd,
                            total_vnd,
                            shipping_recipient,
                            shipping_address,
                            shipping_carrier,
                            tracking_code,
                            paid_at
                        )
                        VALUES (
                            $1, $2, 'SHIPPING', $3, 'CONFIRMED', 'PAID',
                            $4, 0, 0, $5, $6, $4,
                            $7, $8, $9, $10, NOW()
                        )
                        RETURNING id
                        """,
                        order_code,
                        channel,
                        warehouse_id,
                        subtotal,
                        platform_fee,
                        platform_tax,
                        row["shipping_recipient"] or f"Khách {channel}",
                        row["shipping_address"] or f"Đơn sàn {channel}",
                        row["shipping_carrier"] or channel,
                        row["tracking_code"] or None,
                    )
                    assert order_row is not None
                    order_id: UUID = order_row["id"]
                    vat_amount = int(
                        round(subtotal * _DEFAULT_VAT_RATE / (1.0 + _DEFAULT_VAT_RATE))
                    )
                    await conn.execute(
                        """
                        INSERT INTO public.order_items (
                            order_id, variant_id, qty, unit_price, unit_cost,
                            vat_rate, vat_amount, voucher_discount_allocated
                        )
                        VALUES ($1, $2, $3, $4, $5, $6, $7, 0)
                        """,
                        order_id,
                        variant["id"],
                        qty,
                        unit_price,
                        int(variant["unit_cost"]),
                        _DEFAULT_VAT_RATE,
                        vat_amount,
                    )
                    await conn.execute(
                        (
                            "SELECT public.pos_deduct_stock_atomic("
                            "$1::uuid, $2::uuid, $3::int, $4::uuid)"
                        ),
                        variant["id"],
                        warehouse_id,
                        qty,
                        order_id,
                    )
                    await append_audit_event(
                        conn,
                        actor_id=user.user_id,
                        action="MARKETPLACE_ORDER_IMPORTED",
                        entity_type="order",
                        entity_id=order_id,
                        payload={
                            "channel": channel,
                            "order_code": order_code,
                            "sku": sku,
                            "qty": qty,
                            "warehouse_code": wh_code,
                        },
                    )
                imported += 1
                total_gross += subtotal
                total_net += net_vnd
            except asyncpg.PostgresError as exc:
                failed += 1
                errors.append(
                    MarketplaceImportError(
                        row_number=row_num,
                        order_code=order_code,
                        sku=sku,
                        reason=f"Lỗi ghi đơn/trừ tồn kho: {str(exc) or type(exc).__name__}",
                    )
                )

    return MarketplaceOrderImportResponse(
        channel=channel,
        warehouse_code=wh_code,
        dry_run=dry_run,
        imported_orders=imported,
        skipped_duplicates=skipped,
        failed_rows=failed,
        total_gross_vnd=total_gross,
        total_net_vnd=total_net,
        errors=errors[:50],
    )


def compute_marketplace_webhook_signature(raw_body: bytes) -> str:
    """Compute HMAC-SHA256 hex digest for Shopee/TikTok Shop webhook payload verification."""
    secret = get_settings().admin_secret.get_secret_value().encode("utf-8")
    return hmac.new(secret, raw_body, hashlib.sha256).hexdigest()


def verify_marketplace_webhook_signature(raw_body: bytes, signature: str | None) -> bool:
    """Constant-time verification of X-Marketplace-Signature (accepts optional sha256= prefix)."""
    if not signature:
        return False
    provided = signature.strip()
    if provided.lower().startswith("sha256="):
        provided = provided[7:].strip()
    expected = compute_marketplace_webhook_signature(raw_body)
    return hmac.compare_digest(expected, provided)


async def process_marketplace_webhook_order(
    pool: asyncpg.Pool,
    *,
    payload: MarketplaceWebhookOrderRequest,
    actor_id: UUID | None,
    hmac_verified: bool,
    actor: CurrentUser | None = None,
) -> MarketplaceWebhookOrderResponse:
    """Idempotently ingest an external Shopee/TikTok order and atomically deduct hub stock."""
    wh_code = payload.warehouse_code.strip().upper() or "HUB-HCM"
    order_code = payload.external_order_code.strip()

    async with pool.acquire() as conn:
        wh = await conn.fetchrow(
            "SELECT id, code FROM public.warehouses WHERE code = $1 AND is_active = TRUE",
            wh_code,
        )
        if wh is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, f"Không tìm thấy kho xuất {wh_code}.")
        warehouse_id: UUID = wh["id"]
        if actor is not None:
            enforce_branch_scope(actor, warehouse_id)

        existing_id = await conn.fetchval(
            "SELECT id FROM public.orders WHERE order_code = $1",
            order_code,
        )
        if existing_id is not None:
            return MarketplaceWebhookOrderResponse(
                status="DUPLICATE_SKIPPED",
                channel=payload.channel,
                order_code=order_code,
                order_id=existing_id,
                warehouse_code=wh_code,
                total_items_qty=sum(item.qty for item in payload.items),
                gross_vnd=0,
                net_payout_vnd=0,
                stock_deducted=False,
                hmac_verified=hmac_verified,
                audit_event_hash=None,
                message=(
                    f"Đơn {order_code} đã tồn tại — bỏ qua để chống trừ kho trùng (idempotent)."
                ),
            )

        resolved_items: list[tuple[UUID, str, int, int, int]] = []
        gross_vnd = 0
        total_qty = 0
        for item in payload.items:
            sku = item.sku.strip()
            variant = await conn.fetchrow(
                """
                SELECT id, sku, sale_price, unit_cost
                FROM public.product_variants
                WHERE sku = $1 AND is_active = TRUE
                """,
                sku,
            )
            if variant is None:
                raise_api_error(
                    404,
                    ErrorCode.NOT_FOUND,
                    f"SKU '{sku}' không tồn tại trong danh mục sản phẩm.",
                )
            unit_price = (
                int(item.unit_price_vnd)
                if item.unit_price_vnd is not None
                else int(variant["sale_price"])
            )
            unit_cost = int(variant["unit_cost"])
            resolved_items.append((variant["id"], sku, item.qty, unit_price, unit_cost))
            gross_vnd += unit_price * item.qty
            total_qty += item.qty

        platform_fee = int(payload.platform_fee_vnd)
        platform_tax = int(payload.platform_tax_withheld_vnd)
        net_payout = max(0, gross_vnd - platform_fee - platform_tax)

        if payload.dry_run:
            for variant_id, sku, qty, _, _ in resolved_items:
                bal = await conn.fetchrow(
                    """
                    SELECT (qty_on_hand - qty_reserved) AS available_qty
                    FROM public.inventory_balances
                    WHERE variant_id = $1 AND warehouse_id = $2
                    """,
                    variant_id,
                    warehouse_id,
                )
                if bal is not None and int(bal["available_qty"]) < qty:
                    raise_api_error(
                        409,
                        ErrorCode.CONFLICT,
                        (
                            f"Không đủ tồn kho cho SKU {sku} tại {wh_code} "
                            f"(còn {int(bal['available_qty'])}, cần {qty}) — "
                            "đã chặn bán âm kho."
                        ),
                    )
            return MarketplaceWebhookOrderResponse(
                status="DRY_RUN_OK",
                channel=payload.channel,
                order_code=order_code,
                order_id=None,
                warehouse_code=wh_code,
                total_items_qty=total_qty,
                gross_vnd=gross_vnd,
                net_payout_vnd=net_payout,
                stock_deducted=False,
                hmac_verified=hmac_verified,
                audit_event_hash=None,
                message=(
                    f"Kiểm tra webhook {payload.channel} ({order_code}) hợp lệ "
                    f"— chưa ghi đơn và chưa trừ tồn kho {wh_code}."
                ),
            )

        try:
            async with conn.transaction():
                order_row = await conn.fetchrow(
                    """
                    INSERT INTO public.orders (
                        order_code,
                        channel,
                        fulfillment_method,
                        warehouse_id,
                        status,
                        payment_status,
                        subtotal_vnd,
                        discount_amount,
                        shipping_fee_vnd,
                        platform_fee_vnd,
                        platform_tax_withheld_vnd,
                        total_vnd,
                        shipping_recipient,
                        shipping_address,
                        shipping_carrier,
                        tracking_code,
                        paid_at
                    )
                    VALUES (
                        $1, $2, 'SHIPPING', $3, 'CONFIRMED', 'PAID',
                        $4, 0, 0, $5, $6, $4,
                        $7, $8, $9, $10, NOW()
                    )
                    RETURNING id
                    """,
                    order_code,
                    payload.channel,
                    warehouse_id,
                    gross_vnd,
                    platform_fee,
                    platform_tax,
                    payload.shipping_recipient or f"Khách {payload.channel}",
                    payload.shipping_address or f"Đơn webhook {payload.channel}",
                    payload.shipping_carrier or payload.channel,
                    payload.tracking_code,
                )
                assert order_row is not None
                order_id: UUID = order_row["id"]

                for variant_id, _sku, qty, unit_price, unit_cost in resolved_items:
                    line_subtotal = unit_price * qty
                    vat_amount = int(
                        round(line_subtotal * _DEFAULT_VAT_RATE / (1.0 + _DEFAULT_VAT_RATE))
                    )
                    await conn.execute(
                        """
                        INSERT INTO public.order_items (
                            order_id, variant_id, qty, unit_price, unit_cost,
                            vat_rate, vat_amount, voucher_discount_allocated
                        )
                        VALUES ($1, $2, $3, $4, $5, $6, $7, 0)
                        """,
                        order_id,
                        variant_id,
                        qty,
                        unit_price,
                        unit_cost,
                        _DEFAULT_VAT_RATE,
                        vat_amount,
                    )
                    await conn.execute(
                        (
                            "SELECT public.pos_deduct_stock_atomic("
                            "$1::uuid, $2::uuid, $3::int, $4::uuid)"
                        ),
                        variant_id,
                        warehouse_id,
                        qty,
                        order_id,
                    )

                event_hash = await append_audit_event(
                    conn,
                    actor_id=actor_id,
                    action="MARKETPLACE_WEBHOOK_ORDER_SYNCED",
                    entity_type="order",
                    entity_id=order_id,
                    payload={
                        "channel": payload.channel,
                        "order_code": order_code,
                        "warehouse_code": wh_code,
                        "items": [{"sku": sku, "qty": qty} for _, sku, qty, _, _ in resolved_items],
                        "hmac_verified": hmac_verified,
                    },
                )
        except asyncpg.PostgresError as exc:
            raise_api_error(
                409,
                ErrorCode.CONFLICT,
                (
                    f"Không đủ tồn kho tại kho {wh_code} — đã chặn bán âm kho (overselling). "
                    f"Chi tiết: {str(exc) or type(exc).__name__}"
                ),
            )

    return MarketplaceWebhookOrderResponse(
        status="SYNCED",
        channel=payload.channel,
        order_code=order_code,
        order_id=order_id,
        warehouse_code=wh_code,
        total_items_qty=total_qty,
        gross_vnd=gross_vnd,
        net_payout_vnd=net_payout,
        stock_deducted=True,
        hmac_verified=hmac_verified,
        audit_event_hash=event_hash,
        message=(
            f"Đã đồng bộ đơn {payload.channel} ({order_code}) và trừ kho nguyên tử "
            f"{total_qty} sản phẩm tại {wh_code}."
        ),
    )


async def simulate_marketplace_webhook_order(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    payload: MarketplaceWebhookOrderRequest,
) -> MarketplaceWebhookOrderResponse:
    """Admin-triggered end-to-end signed webhook simulation for Shopee / TikTok Shop."""
    raw_bytes = payload.model_dump_json().encode("utf-8")
    signature = compute_marketplace_webhook_signature(raw_bytes)
    verified = verify_marketplace_webhook_signature(raw_bytes, signature)
    return await process_marketplace_webhook_order(
        pool,
        payload=payload,
        actor_id=user.user_id,
        hmac_verified=verified,
        actor=user,
    )
