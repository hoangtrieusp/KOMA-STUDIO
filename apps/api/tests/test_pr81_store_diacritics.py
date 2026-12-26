"""Unit tests for Wave 10 (PR #81): Vietnamese diacritics for store/warehouse names."""

from app.modules.catalog.service import format_store_display_name


def test_store_display_names_restore_vietnamese_diacritics() -> None:
    assert format_store_display_name("HCM-Q1", "Chi nhanh Quan 1") == "Chi nhánh Quận 1"
    assert format_store_display_name("HCM-TD", "Chi nhanh Thu Duc") == "Chi nhánh Thủ Đức"
    assert format_store_display_name("HN-CG", "Chi nhanh Cau Giay") == "Chi nhánh Cầu Giấy"
    assert (
        format_store_display_name("HUB-HCM", "Kho Tong Thu Duc (Hub)")
        == "Kho tổng Thủ Đức (Hub)"
    )
    assert format_store_display_name("CUSTOM-01", "Chi nhánh Đà Nẵng") == "Chi nhánh Đà Nẵng"
