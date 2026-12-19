"""Unit tests for deterministic digital receipt signing (Security Rubric A)."""

from __future__ import annotations

from app.core.receipt_signer import sign_order_receipt, verify_order_receipt


def test_receipt_signature_roundtrip_and_tamper_detection() -> None:
    secret = "koma-test-receipt-signing-key-32bytes!!"
    sig = sign_order_receipt(
        order_code="KM-20261219-0001",
        total_vnd=450000,
        warehouse_code="HCM-Q1",
        paid_at_iso="2026-12-19T12:00:00Z",
        channel="POS",
        secret_key=secret,
    )
    assert sig.startswith("v1:")
    assert verify_order_receipt(
        signature=sig,
        order_code="KM-20261219-0001",
        total_vnd=450000,
        warehouse_code="HCM-Q1",
        paid_at_iso="2026-12-19T12:00:00Z",
        channel="POS",
        secret_key=secret,
    )
    # Tampering by 1 VND must invalidate the signature
    assert not verify_order_receipt(
        signature=sig,
        order_code="KM-20261219-0001",
        total_vnd=449999,
        warehouse_code="HCM-Q1",
        paid_at_iso="2026-12-19T12:00:00Z",
        channel="POS",
        secret_key=secret,
    )
