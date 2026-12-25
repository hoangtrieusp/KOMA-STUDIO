"""Pure unit tests for auth (no DB needed)."""

import pytest
from app.modules.auth.schemas import RegisterRequest
from app.modules.auth.service import LoginThrottle
from pydantic import ValidationError


def _valid(**over: object) -> dict[str, object]:
    data: dict[str, object] = {
        "email": "  User@Example.COM ",
        "password": "S3cret-pass!",
        "full_name": " Nguyen Van A ",
        "consent_privacy": True,
    }
    data.update(over)
    return data


def test_register_normalizes_email_and_name() -> None:
    req = RegisterRequest.model_validate(_valid())
    assert req.email == "user@example.com"
    assert req.full_name == "Nguyen Van A"
    assert req.consent_marketing is False  # PDPL: never pre-ticked


def test_register_requires_privacy_consent() -> None:
    with pytest.raises(ValidationError):
        RegisterRequest.model_validate(_valid(consent_privacy=False))


def test_register_rejects_short_password_and_bad_email() -> None:
    with pytest.raises(ValidationError):
        RegisterRequest.model_validate(_valid(password="short"))
    with pytest.raises(ValidationError):
        RegisterRequest.model_validate(_valid(email="not-an-email"))


@pytest.mark.parametrize(
    ("password", "expected"),
    [
        ("alllowercase1!", "chữ cái viết hoa"),
        ("ALLUPPERCASE123", "ký tự đặc biệt"),
        ("NoSpecial123", "ký tự đặc biệt"),
        ("12345678!", "chữ cái viết hoa"),
    ],
)
def test_register_requires_uppercase_and_special_char(password: str, expected: str) -> None:
    with pytest.raises(ValidationError, match=expected):
        RegisterRequest.model_validate(_valid(password=password))


def test_register_accepts_strong_password() -> None:
    assert RegisterRequest.model_validate(_valid(password="Koma@2026")).password == "Koma@2026"


def test_throttle_blocks_then_expires() -> None:
    now = [0.0]
    t = LoginThrottle(max_failures=3, window_sec=60, clock=lambda: now[0])
    assert t.retry_after("k") is None
    for _ in range(3):
        t.record_failure("k")
        now[0] += 1
    wait = t.retry_after("k")
    assert wait is not None and wait > 0
    now[0] += 61
    assert t.retry_after("k") is None


def test_throttle_reset_clears_failures() -> None:
    t = LoginThrottle(max_failures=2, window_sec=60)
    t.record_failure("k")
    t.record_failure("k")
    assert t.retry_after("k") is not None
    t.reset("k")
    assert t.retry_after("k") is None