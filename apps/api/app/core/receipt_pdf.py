"""Zero-dependency pure-stdlib PDF 1.4 electronic receipt generator.

Designed for ECOM430984 Section 3 on Render Free (512 MB RAM ceiling):
- Zero third-party or heavy ML imports (stdlib only).
- Strict integer VND invariant: every ``*_vnd`` field rejects bool/float/Decimal.
- Emits a valid ``%PDF-1.4`` byte stream with exact ``xref`` byte offsets,
  Type1 Helvetica / Helvetica-Bold / Courier fonts, PDF string escaping,
  HMAC-SHA256 digital signature, verification URL, and a deterministic
  SHA-256 vector verification matrix graphic.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime

# A4 portrait in PDF points (1 pt = 1/72 in)
PAGE_WIDTH = 595
PAGE_HEIGHT = 842
MARGIN_LEFT = 44
MARGIN_RIGHT = 551
CONTENT_WIDTH = MARGIN_RIGHT - MARGIN_LEFT


def _assert_int_vnd(name: str, value: object) -> int:
    """Enforce exact ``int`` (excluding ``bool``) for all VND monetary fields."""
    if type(value) is not int:
        raise TypeError(f"{name} must be an exact int (got {type(value).__name__}: {value!r})")
    if value < 0:
        raise ValueError(f"{name} must be non-negative (got {value})")
    return value


def format_vnd(amount_vnd: int) -> str:
    """Format integer VND with dot thousands separators, e.g. 1250000 -> '1.250.000 VND'."""
    _assert_int_vnd("amount_vnd", amount_vnd)
    return f"{amount_vnd:,}".replace(",", ".") + " VND"


def _to_pdf_ascii(text: str) -> str:
    """Normalize Unicode/Vietnamese text to printable ASCII for standard Type1 fonts."""
    if not text:
        return ""
    replacements = {
        "đ": "d",
        "Đ": "D",
        "–": "-",
        "—": "-",
        "‘": "'",
        "’": "'",
        "“": '"',
        "”": '"',
        "…": "...",
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_bytes = decomposed.encode("ascii", "ignore")
    cleaned = ascii_bytes.decode("ascii")
    return re.sub(r"[\x00-\x1f\x7f]+", " ", cleaned).strip()


def _pdf_escape(text: str) -> str:
    """Escape a string for use inside a PDF literal string ``(...)``."""
    safe = _to_pdf_ascii(text)
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _wrap_text(text: str, max_chars: int) -> list[str]:
    """Simple fixed-width wrapper for long URLs, signatures, or item names."""
    safe = _to_pdf_ascii(text)
    if max_chars <= 0 or len(safe) <= max_chars:
        return [safe]
    return [safe[i : i + max_chars] for i in range(0, len(safe), max_chars)]


def mask_customer_contact(value: str | None) -> str:
    """Mask email or phone string for privacy on downloadable receipts."""
    if not value:
        return "N/A"
    cleaned = value.strip()
    if "@" in cleaned:
        local, _, domain = cleaned.partition("@")
        prefix = local[:2] if len(local) >= 2 else local[:1]
        return f"{prefix}***@{domain}"
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) >= 4:
        return "*" * max(0, len(digits) - 4) + digits[-4:]
    return "***"


def compute_receipt_signature(
    *,
    secret_key: str,
    order_code: str,
    issued_at_iso: str,
    total_vnd: int,
    channel: str,
    branch_name: str,
) -> str:
    """Compute canonical HMAC-SHA256 hex signature for an electronic receipt."""
    _assert_int_vnd("total_vnd", total_vnd)
    if not secret_key:
        raise ValueError("secret_key must not be empty")
    canonical = "|".join(
        [
            order_code.strip(),
            issued_at_iso.strip(),
            str(total_vnd),
            channel.strip(),
            branch_name.strip(),
        ]
    )
    return hmac.new(
        secret_key.encode("utf-8"),
        canonical.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_receipt_signature(
    *,
    secret_key: str,
    signature_hex: str,
    order_code: str,
    issued_at_iso: str,
    total_vnd: int,
    channel: str,
    branch_name: str,
) -> bool:
    """Constant-time verification of a receipt HMAC-SHA256 signature."""
    expected = compute_receipt_signature(
        secret_key=secret_key,
        order_code=order_code,
        issued_at_iso=issued_at_iso,
        total_vnd=total_vnd,
        channel=channel,
        branch_name=branch_name,
    )
    return hmac.compare_digest(expected, signature_hex.strip().lower())


@dataclass(frozen=True, slots=True)
class ReceiptLineItem:
    """Single line item on an electronic receipt. All VND fields are exact ``int``."""

    sku: str
    name: str
    quantity: int
    unit_price_vnd: int
    discount_vnd: int = 0

    def __post_init__(self) -> None:
        if type(self.quantity) is not int or self.quantity <= 0:
            raise ValueError(f"quantity must be a positive int (got {self.quantity!r})")
        _assert_int_vnd("unit_price_vnd", self.unit_price_vnd)
        _assert_int_vnd("discount_vnd", self.discount_vnd)
        gross = self.unit_price_vnd * self.quantity
        if self.discount_vnd > gross:
            raise ValueError(
                f"discount_vnd ({self.discount_vnd}) exceeds gross line amount ({gross})"
            )

    @property
    def line_total_vnd(self) -> int:
        return self.unit_price_vnd * self.quantity - self.discount_vnd


@dataclass(frozen=True, slots=True)
class ReceiptPdfPayload:
    """Input data model for ``render_receipt_pdf``."""

    order_code: str
    issued_at: datetime | str
    branch_name: str
    channel: str
    customer_masked_info: str
    items: Sequence[ReceiptLineItem]
    subtotal_vnd: int
    discount_total_vnd: int
    shipping_fee_vnd: int
    total_vnd: int
    verify_url: str
    receipt_signature: str
    merchant_name: str = "KOMA STUDIO — Omnichannel Fashion"
    currency_label: str = "VND"
    payment_method: str = "Paid"
    verification_code: str = ""
    extra_notes: str = ""
    issued_at_iso: str = field(init=False)

    def __post_init__(self) -> None:
        if not self.order_code or not self.order_code.strip():
            raise ValueError("order_code must not be empty")
        if not self.verify_url or not self.verify_url.strip():
            raise ValueError("verify_url must not be empty")
        if not self.receipt_signature or not self.receipt_signature.strip():
            raise ValueError("receipt_signature must not be empty")
        if not self.items:
            raise ValueError("items must contain at least one ReceiptLineItem")

        _assert_int_vnd("subtotal_vnd", self.subtotal_vnd)
        _assert_int_vnd("discount_total_vnd", self.discount_total_vnd)
        _assert_int_vnd("shipping_fee_vnd", self.shipping_fee_vnd)
        _assert_int_vnd("total_vnd", self.total_vnd)

        if isinstance(self.issued_at, datetime):
            dt = self.issued_at
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=UTC)
            iso_str = dt.isoformat(timespec="seconds")
        elif isinstance(self.issued_at, str) and self.issued_at.strip():
            iso_str = self.issued_at.strip()
        else:
            raise ValueError("issued_at must be a datetime or non-empty ISO string")
        object.__setattr__(self, "issued_at_iso", iso_str)

        computed_total = self.subtotal_vnd - self.discount_total_vnd + self.shipping_fee_vnd
        if computed_total != self.total_vnd:
            raise ValueError(
                f"total_vnd ({self.total_vnd}) != subtotal_vnd ({self.subtotal_vnd}) "
                f"- discount_total_vnd ({self.discount_total_vnd}) "
                f"+ shipping_fee_vnd ({self.shipping_fee_vnd}) = {computed_total}"
            )


class _PdfCanvas:
    """Minimal helper building PDF 1.4 vector/text operator lines."""

    def __init__(self) -> None:
        self.ops: list[str] = []

    def set_fill_gray(self, gray: float) -> None:
        self.ops.append(f"{gray:.3f} g")

    def set_stroke_gray(self, gray: float) -> None:
        self.ops.append(f"{gray:.3f} G")

    def rect_fill(self, x: float, y: float, w: float, h: float) -> None:
        self.ops.append(f"{x:.2f} {y:.2f} {w:.2f} {h:.2f} re f")

    def rect_stroke(self, x: float, y: float, w: float, h: float, width: float = 0.7) -> None:
        self.ops.append(f"{width:.2f} w {x:.2f} {y:.2f} {w:.2f} {h:.2f} re S")

    def line(self, x1: float, y1: float, x2: float, y2: float, width: float = 0.6) -> None:
        self.ops.append(f"{width:.2f} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S")

    def text(self, x: float, y: float, content: str, *, font: str = "F1", size: int = 10) -> None:
        escaped = _pdf_escape(content)
        self.ops.append(f"BT /{font} {size} Tf 1 0 0 1 {x:.2f} {y:.2f} Tm ({escaped}) Tj ET")

    def text_right(
        self,
        right_x: float,
        y: float,
        content: str,
        *,
        font: str = "F1",
        size: int = 10,
    ) -> None:
        safe = _to_pdf_ascii(content)
        factor = 0.60 if font == "F3" else (0.55 if font == "F2" else 0.52)
        est_width = len(safe) * size * factor
        self.text(max(MARGIN_LEFT, right_x - est_width), y, safe, font=font, size=size)

    def draw_verification_matrix(
        self,
        x: float,
        y: float,
        size: float,
        seed_text: str,
        modules: int = 21,
    ) -> None:
        """Draw a deterministic QR-style SHA-256 verification matrix graphic."""
        cell = size / modules
        self.set_fill_gray(1.0)
        self.rect_fill(x - 4, y - 4, size + 8, size + 8)
        self.set_stroke_gray(0.25)
        self.rect_stroke(x - 4, y - 4, size + 8, size + 8, width=0.8)

        bits: list[bool] = []
        digest = hashlib.sha256(seed_text.encode("utf-8")).digest()
        counter = 0
        while len(bits) < modules * modules:
            block = hashlib.sha256(digest + counter.to_bytes(4, "big")).digest()
            for byte in block:
                for shift in range(8):
                    bits.append(bool((byte >> shift) & 1))
            counter += 1

        def is_finder(row: int, col: int) -> bool | None:
            for r0, c0 in ((0, 0), (0, modules - 7), (modules - 7, 0)):
                dr = row - r0
                dc = col - c0
                if 0 <= dr < 7 and 0 <= dc < 7:
                    if dr in (0, 6) or dc in (0, 6):
                        return True
                    if 2 <= dr <= 4 and 2 <= dc <= 4:
                        return True
                    return False
            return None

        self.set_fill_gray(0.08)
        idx = 0
        for row in range(modules):
            for col in range(modules):
                finder = is_finder(row, col)
                filled = finder if finder is not None else bits[idx]
                idx += 1
                if filled:
                    cx = x + col * cell
                    cy = y + (modules - 1 - row) * cell
                    self.rect_fill(cx, cy, cell + 0.1, cell + 0.1)

    def to_bytes(self) -> bytes:
        return ("\n".join(self.ops) + "\n").encode("ascii")


def _build_pdf_document(page_streams: Sequence[bytes]) -> bytes:
    """Assemble a valid ``%PDF-1.4`` byte stream with exact ``xref`` offsets."""
    objects: dict[int, bytes] = {}
    page_obj_ids = [6 + 2 * i for i in range(len(page_streams))]

    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    kids_str = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
    objects[2] = f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_streams)} >>".encode("ascii")
    objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    objects[4] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"
    objects[5] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"

    for i, stream in enumerate(page_streams):
        page_id = 6 + 2 * i
        content_id = 7 + 2 * i
        objects[page_id] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_WIDTH} {PAGE_HEIGHT}] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        ).encode("ascii")
        objects[content_id] = (
            f"<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"endstream"
        )

    total_objs = max(objects) + 1
    out = bytearray()
    out.extend(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")

    offsets: list[int] = [0] * total_objs
    for obj_id in range(1, total_objs):
        offsets[obj_id] = len(out)
        out.extend(f"{obj_id} 0 obj\n".encode("ascii"))
        out.extend(objects[obj_id])
        out.extend(b"\nendobj\n")

    xref_offset = len(out)
    out.extend(f"xref\n0 {total_objs}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for obj_id in range(1, total_objs):
        out.extend(f"{offsets[obj_id]:010d} 00000 n \n".encode("ascii"))

    out.extend(
        (
            f"trailer\n<< /Size {total_objs} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n"
        ).encode("ascii")
    )
    return bytes(out)


def _draw_page_header(
    canvas: _PdfCanvas,
    payload: ReceiptPdfPayload,
    page_num: int,
    total_pages: int,
) -> float:
    canvas.set_fill_gray(0.11)
    canvas.rect_fill(MARGIN_LEFT, 748, CONTENT_WIDTH, 52)
    canvas.set_fill_gray(1.0)
    canvas.text(MARGIN_LEFT + 14, 777, payload.merchant_name, font="F2", size=14)
    canvas.text(MARGIN_LEFT + 14, 760, "ELECTRONIC RECEIPT / HOA DON DIEN TU", font="F1", size=9)
    canvas.text_right(MARGIN_RIGHT - 14, 777, f"ORDER: {payload.order_code}", font="F2", size=11)
    canvas.text_right(MARGIN_RIGHT - 14, 760, f"Page {page_num}/{total_pages}", font="F1", size=9)

    canvas.set_fill_gray(0.0)
    y = 724.0
    canvas.text(MARGIN_LEFT, y, "Order Code:", font="F2", size=9)
    canvas.text(MARGIN_LEFT + 82, y, payload.order_code, font="F3", size=9)
    canvas.text(310, y, "Issued At:", font="F2", size=9)
    canvas.text(372, y, payload.issued_at_iso, font="F3", size=9)

    y -= 16
    canvas.text(MARGIN_LEFT, y, "Branch/Channel:", font="F2", size=9)
    canvas.text(
        MARGIN_LEFT + 82, y, f"{payload.branch_name} / {payload.channel}", font="F1", size=9
    )
    canvas.text(310, y, "Payment:", font="F2", size=9)
    canvas.text(372, y, payload.payment_method, font="F1", size=9)

    y -= 16
    canvas.text(MARGIN_LEFT, y, "Customer:", font="F2", size=9)
    canvas.text(MARGIN_LEFT + 82, y, payload.customer_masked_info, font="F1", size=9)
    if payload.verification_code:
        canvas.text(310, y, "Verify Code:", font="F2", size=9)
        canvas.text(372, y, payload.verification_code, font="F3", size=9)

    y -= 12
    canvas.set_stroke_gray(0.75)
    canvas.line(MARGIN_LEFT, y, MARGIN_RIGHT, y, width=0.8)
    return y - 16


def _draw_items_table_header(canvas: _PdfCanvas, y: float) -> float:
    canvas.set_fill_gray(0.93)
    canvas.rect_fill(MARGIN_LEFT, y - 5, CONTENT_WIDTH, 18)
    canvas.set_fill_gray(0.0)
    canvas.text(MARGIN_LEFT + 6, y, "SKU", font="F2", size=8)
    canvas.text(MARGIN_LEFT + 86, y, "ITEM DESCRIPTION", font="F2", size=8)
    canvas.text_right(380, y, "QTY", font="F2", size=8)
    canvas.text_right(460, y, "UNIT PRICE", font="F2", size=8)
    canvas.text_right(MARGIN_RIGHT - 6, y, "LINE TOTAL", font="F2", size=8)
    return y - 18


def render_receipt_pdf(payload: ReceiptPdfPayload) -> bytes:
    """Render a signed ``ReceiptPdfPayload`` into a downloadable ``%PDF-1.4`` byte stream."""
    if not isinstance(payload, ReceiptPdfPayload):
        raise TypeError("payload must be a ReceiptPdfPayload instance")

    items_per_first_or_mid_page = 24
    items_per_last_page = 16

    items = list(payload.items)
    chunks: list[list[ReceiptLineItem]] = []
    if len(items) <= items_per_last_page:
        chunks.append(items)
    else:
        cursor = 0
        while cursor < len(items):
            remaining = len(items) - cursor
            if remaining <= items_per_last_page:
                chunks.append(items[cursor:])
                break
            take = min(items_per_first_or_mid_page, remaining - 1)
            chunks.append(items[cursor : cursor + take])
            cursor += take

    total_pages = len(chunks)
    page_streams: list[bytes] = []

    for page_idx, chunk in enumerate(chunks):
        is_last = page_idx == total_pages - 1
        canvas = _PdfCanvas()
        y = _draw_page_header(canvas, payload, page_idx + 1, total_pages)
        y = _draw_items_table_header(canvas, y)

        for row_idx, item in enumerate(chunk):
            if row_idx % 2 == 1:
                canvas.set_fill_gray(0.97)
                canvas.rect_fill(MARGIN_LEFT, y - 5, CONTENT_WIDTH, 16)
            canvas.set_fill_gray(0.0)
            sku_text = _to_pdf_ascii(item.sku)[:14]
            name_text = _to_pdf_ascii(item.name)[:38]
            canvas.text(MARGIN_LEFT + 6, y, sku_text, font="F3", size=8)
            canvas.text(MARGIN_LEFT + 86, y, name_text, font="F1", size=8)
            canvas.text_right(380, y, str(item.quantity), font="F1", size=8)
            canvas.text_right(460, y, format_vnd(item.unit_price_vnd), font="F1", size=8)
            canvas.text_right(
                MARGIN_RIGHT - 6, y, format_vnd(item.line_total_vnd), font="F1", size=8
            )
            y -= 17

            if item.discount_vnd > 0:
                canvas.set_fill_gray(0.35)
                canvas.text(
                    MARGIN_LEFT + 86,
                    y + 4,
                    f"Line discount: -{format_vnd(item.discount_vnd)}",
                    font="F1",
                    size=7,
                )
                canvas.set_fill_gray(0.0)
                y -= 10

        canvas.set_stroke_gray(0.80)
        canvas.line(MARGIN_LEFT, y + 4, MARGIN_RIGHT, y + 4, width=0.6)

        if is_last:
            ty = min(y - 14, 290.0)
            canvas.text(335, ty, "Subtotal:", font="F1", size=9)
            canvas.text_right(
                MARGIN_RIGHT - 6, ty, format_vnd(payload.subtotal_vnd), font="F1", size=9
            )
            ty -= 15
            canvas.text(335, ty, "Discount:", font="F1", size=9)
            canvas.text_right(
                MARGIN_RIGHT - 6,
                ty,
                f"-{format_vnd(payload.discount_total_vnd)}",
                font="F1",
                size=9,
            )
            ty -= 15
            canvas.text(335, ty, "Shipping Fee:", font="F1", size=9)
            canvas.text_right(
                MARGIN_RIGHT - 6, ty, format_vnd(payload.shipping_fee_vnd), font="F1", size=9
            )
            ty -= 8
            canvas.set_stroke_gray(0.25)
            canvas.line(335, ty, MARGIN_RIGHT, ty, width=0.8)
            ty -= 16
            canvas.set_fill_gray(0.0)
            canvas.text(335, ty, "TOTAL (VND):", font="F2", size=11)
            canvas.text_right(
                MARGIN_RIGHT - 6, ty, format_vnd(payload.total_vnd), font="F2", size=11
            )

            box_y = 66.0
            box_h = 132.0
            canvas.set_fill_gray(0.98)
            canvas.rect_fill(MARGIN_LEFT, box_y, CONTENT_WIDTH, box_h)
            canvas.set_stroke_gray(0.35)
            canvas.rect_stroke(MARGIN_LEFT, box_y, CONTENT_WIDTH, box_h, width=0.8)

            matrix_seed = f"{payload.order_code}|{payload.receipt_signature}|{payload.verify_url}"
            canvas.draw_verification_matrix(MARGIN_LEFT + 14, box_y + 20, 88, matrix_seed)
            canvas.set_fill_gray(0.25)
            canvas.text(MARGIN_LEFT + 12, box_y + 6, "SHA-256 MATRIX", font="F2", size=6)

            info_x = MARGIN_LEFT + 120
            iy = box_y + box_h - 18
            canvas.set_fill_gray(0.0)
            canvas.text(info_x, iy, "DIGITAL SIGNATURE (HMAC-SHA256)", font="F2", size=9)
            iy -= 13
            for line in _wrap_text(payload.receipt_signature, 62):
                canvas.text(info_x, iy, line, font="F3", size=7)
                iy -= 10

            iy -= 6
            canvas.text(info_x, iy, "VERIFICATION URL", font="F2", size=9)
            iy -= 13
            for line in _wrap_text(payload.verify_url, 62):
                canvas.text(info_x, iy, line, font="F3", size=7)
                iy -= 10

            if payload.extra_notes:
                iy -= 6
                canvas.set_fill_gray(0.30)
                canvas.text(info_x, iy, _to_pdf_ascii(payload.extra_notes)[:68], font="F1", size=7)

            canvas.set_fill_gray(0.45)
            canvas.text(
                MARGIN_LEFT,
                38,
                "Generated by KOMA STUDIO pure-stdlib PDF 1.4 engine. "
                "Verify via URL and HMAC-SHA256 signature.",
                font="F1",
                size=7,
            )
        else:
            canvas.set_fill_gray(0.40)
            canvas.text_right(MARGIN_RIGHT - 6, 42, "Continued on next page...", font="F1", size=8)

        page_streams.append(canvas.to_bytes())

    return _build_pdf_document(page_streams)
