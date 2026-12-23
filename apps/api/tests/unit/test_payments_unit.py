import asyncio
from typing import cast
from uuid import uuid4

import asyncpg
import pytest
from app.modules.payments import payos, service
from app.modules.payments.schemas import CreateLinkRequest, PayOSWebhookIn
from fastapi import HTTPException

# Public sample from the payOS signature docs (PHP example) -- not a real secret.
DOC_KEY = "1a54716c8f0efb2744fb28b6e38b25da7f67a925d98bc1c18bd8faaecadd7675"
DOC_SIG = "412e915d2871504ed31be63c8f62a149a4410d34c4c42affc9006ef9917eaa03"
DOC_DATA = {
    "orderCode": 123,
    "amount": 3000,
    "description": "VQRIO123",
    "accountNumber": "12345678",
    "reference": "TF230204212323",
    "transactionDateTime": "2023-02-04 18:25:00",
    "currency": "VND",
    "paymentLinkId": "124c33293c43417ab7879e14c8d9eb18",
    "code": "00",
    "desc": "Thành công",
    "counterAccountBankId": "",
    "counterAccountBankName": "",
    "counterAccountName": "",
    "counterAccountNumber": None,  # null must sign as empty string
    "virtualAccountName": "",
    "virtualAccountNumber": "",
}


def test_signature_matches_payos_sample() -> None:
    assert payos.sign(DOC_DATA, DOC_KEY) == DOC_SIG
    assert payos.verify(DOC_DATA, DOC_SIG, DOC_KEY)


@pytest.mark.parametrize("signature", ["", "0" * 64, "é" * 64, DOC_SIG.upper()])
def test_bad_signatures_rejected(signature: str) -> None:
    assert not payos.verify(DOC_DATA, signature, DOC_KEY)


@pytest.mark.parametrize(
    ("data", "signature"),
    [(DOC_DATA, ""), ({**DOC_DATA, "amount": 1}, DOC_SIG)],
    ids=["missing-signature", "tampered-amount"],
)
def test_webhook_401_before_db(monkeypatch: pytest.MonkeyPatch, data: dict, signature: str) -> None:
    monkeypatch.setattr(service, "checksum_key", lambda: DOC_KEY)
    body = PayOSWebhookIn(code="00", success=True, data=data, signature=signature)
    with pytest.raises(HTTPException) as exc:
        no_db = cast(asyncpg.Pool, None)  # any DB access would raise, proving none happens
        asyncio.run(service.handle_webhook(no_db, body))
    assert exc.value.status_code == 401


@pytest.mark.parametrize(
    ("status", "paid", "expected"),
    [
        ("PENDING", 15000, "SETTLE"),
        ("SUCCEEDED", 15000, "DUPLICATE"),
        ("PENDING", 14000, "AMOUNT_MISMATCH"),
    ],
)
def test_classify_webhook(status: str, paid: int, expected: str) -> None:
    got = service.classify_webhook(
        success=True,
        attempt_status=status,
        paid_vnd=paid,
        attempt_vnd=15000,
        order_vnd=15000,
        currency="VND",
    )
    assert got == expected


def test_idempotency_key_scoped_per_order() -> None:
    assert service.scoped_key(uuid4(), "same-key") != service.scoped_key(uuid4(), "same-key")


def test_client_cannot_send_amount() -> None:
    assert "amount_vnd" not in CreateLinkRequest.model_fields


def test_refund_delta_is_idempotent_and_capped() -> None:
    assert service.refund_delta(returned_vnd=5000, captured_vnd=15000, refunded_vnd=0) == 5000
    assert service.refund_delta(returned_vnd=5000, captured_vnd=15000, refunded_vnd=5000) == 0
    assert service.refund_delta(returned_vnd=99000, captured_vnd=15000, refunded_vnd=0) == 15000