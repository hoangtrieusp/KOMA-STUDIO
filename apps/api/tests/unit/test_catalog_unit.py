"""Pure unit tests for catalog (no DB needed)."""

import pytest
from app.modules.catalog.repo import like_pattern
from app.modules.catalog.service import haversine_km, is_valid_ean13


def test_ean13_checksum() -> None:
    assert is_valid_ean13("8935001234562")
    assert not is_valid_ean13("8935001234563")  # wrong check digit
    assert not is_valid_ean13("893500123456")  # 12 digits
    assert not is_valid_ean13("89350012345a2")  # non-digit


def test_like_pattern_escapes_wildcards() -> None:
    assert like_pattern("  ao thun ") == "%ao thun%"
    assert like_pattern("50%_a\\") == "%50\\%\\_a\\\\%"


def test_haversine_distances() -> None:
    assert haversine_km(10.7744, 106.7034, 10.7744, 106.7034) == pytest.approx(0.0)
    # HCM-Q1 -> HN-CG is roughly 1,150 km
    assert 1100 < haversine_km(10.7744, 106.7034, 21.0369, 105.7826) < 1200