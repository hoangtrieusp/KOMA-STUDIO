"""Contract tests for pure-stdlib electronic receipt PDF generator."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import pytest
from app.core.receipt_pdf import (
    ReceiptLineItem,
    ReceiptPdfPayload,
    compute_receipt_signature,
    mask_customer_contact,
    render_receipt_pdf,
    verify_receipt_signature,
)


def _sample_payload(**overrides: Any) -> ReceiptPdfPayload:
    issued_at = datetime(2026, 12, 19, 14, 30, 0, tzinfo=UTC)
    order_code = "ORD-20261219-0042"
    subtotal_vnd = 1_250_000
    discount_total_vnd = 50_000
    shipping_fee_vnd = 30_000
    total_vnd = subtotal_vnd - discount_total_vnd + shipping_fee_vnd
    sig = compute_receipt_signature(
        secret_key="test-hmac-secret-ecom430984",
        order_code=order_code,
        issued_at_iso=issued_at.isoformat(timespec="seconds"),
        total_vnd=total_vnd,
        channel="WEB",
        branch_name="HCM-TD",
    )
    defaults: dict[str, Any] = {
        "order_code": order_code,
        "issued_at": issued_at,
        "branch_name": "HCM-TD",
        "channel": "WEB",
        "customer_masked_info": mask_customer_contact("nguyen.van.a@example.com"),
        "items": [
            ReceiptLineItem(
                sku="SKU-001", name="Áo thun cotton (M)", quantity=2, unit_price_vnd=400_000
            ),
            ReceiptLineItem(
                sku="SKU-002", name="Nón kết logo\\classic", quantity=1, unit_price_vnd=450_000
            ),
        ],
        "subtotal_vnd": subtotal_vnd,
        "discount_total_vnd": discount_total_vnd,
        "shipping_fee_vnd": shipping_fee_vnd,
        "total_vnd": total_vnd,
        "verify_url": f"https://koma.example.com/api/v1/orders/{order_code}/receipt-verify",
        "receipt_signature": sig,
        "verification_code": "VRF-9F2A-8C11",
    }
    defaults.update(overrides)
    return ReceiptPdfPayload(**defaults)


def test_pdf_header_eof_and_xref_offsets_are_valid() -> None:
    payload = _sample_payload()
    pdf_bytes = render_receipt_pdf(payload)

    assert pdf_bytes.startswith(b"%PDF-1.4\n")
    assert pdf_bytes.endswith(b"%%EOF\n")

    startxref_match = re.search(rb"startxref\n(\d+)\n%%EOF\n$", pdf_bytes)
    assert startxref_match is not None
    xref_offset = int(startxref_match.group(1))
    assert pdf_bytes[xref_offset : xref_offset + 5] == b"xref\n"

    xref_block = pdf_bytes[xref_offset:].split(b"trailer\n")[0].decode("ascii").strip().splitlines()
    assert xref_block[0] == "xref"
    start_obj, count = map(int, xref_block[1].split())
    assert start_obj == 0
    assert count >= 7
    assert xref_block[2] == "0000000000 65535 f "

    for obj_id in range(1, count):
        entry = xref_block[2 + obj_id]
        offset = int(entry.split()[0])
        expected_prefix = f"{obj_id} 0 obj\n".encode("ascii")
        assert pdf_bytes[offset : offset + len(expected_prefix)] == expected_prefix


def test_pdf_contains_order_vnd_integers_url_and_signature() -> None:
    payload = _sample_payload()
    pdf_bytes = render_receipt_pdf(payload)
    text = pdf_bytes.decode("latin-1")

    assert payload.order_code in text
    assert "1.250.000 VND" in text
    assert "1.230.000 VND" in text
    assert "400.000 VND" in text
    assert "800.000 VND" in text
    assert payload.customer_masked_info in text
    assert "ng***@example.com" in text
    assert "VRF-9F2A-8C11" in text
    assert payload.receipt_signature[:62] in text
    assert payload.receipt_signature[62:] in text
    assert "https://koma.example.com/api/v1/orders/" in text
    assert r"Ao thun cotton \(M\)" in text
    assert r"Non ket logo\\classic" in text


def test_hmac_signature_roundtrip() -> None:
    payload = _sample_payload()
    assert verify_receipt_signature(
        secret_key="test-hmac-secret-ecom430984",
        signature_hex=payload.receipt_signature,
        order_code=payload.order_code,
        issued_at_iso=payload.issued_at_iso,
        total_vnd=payload.total_vnd,
        channel=payload.channel,
        branch_name=payload.branch_name,
    )
    assert not verify_receipt_signature(
        secret_key="wrong-secret",
        signature_hex=payload.receipt_signature,
        order_code=payload.order_code,
        issued_at_iso=payload.issued_at_iso,
        total_vnd=payload.total_vnd,
        channel=payload.channel,
        branch_name=payload.branch_name,
    )


@pytest.mark.parametrize("bad_amount", [1000.0, Decimal("1000"), True, "1000"])
def test_vnd_fields_reject_non_int(bad_amount: Any) -> None:
    with pytest.raises(TypeError):
        ReceiptLineItem(sku="SKU-BAD", name="Bad", quantity=1, unit_price_vnd=bad_amount)

    with pytest.raises(TypeError):
        _sample_payload(total_vnd=bad_amount)


def test_total_mismatch_rejected() -> None:
    with pytest.raises(ValueError, match="total_vnd"):
        _sample_payload(total_vnd=999_999)


def test_multipage_receipt_generates_valid_xref() -> None:
    items = [
        ReceiptLineItem(sku=f"SKU-{i:03d}", name=f"Product {i}", quantity=1, unit_price_vnd=10_000)
        for i in range(1, 26)
    ]
    subtotal = 250_000
    payload = _sample_payload(
        items=items,
        subtotal_vnd=subtotal,
        discount_total_vnd=0,
        shipping_fee_vnd=0,
        total_vnd=subtotal,
    )
    pdf_bytes = render_receipt_pdf(payload)
    assert b"/Count 2" in pdf_bytes
    assert b"Page 1/2" in pdf_bytes
    assert b"Page 2/2" in pdf_bytes
    assert pdf_bytes.endswith(b"%%EOF\n")
