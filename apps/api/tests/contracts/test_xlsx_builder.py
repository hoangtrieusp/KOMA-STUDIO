"""Unit tests for stdlib OOXML (.xlsx) workbook builder and export formatters."""

from __future__ import annotations

import io
import xml.etree.ElementTree as ET
import zipfile

from app.modules.analytics_bi.exports import sanitize_csv_cell
from app.modules.analytics_bi.xlsx_builder import _col_letter, build_xlsx_bytes


def _read_sheet_xml(xlsx_bytes: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
        expected_parts = {
            "[Content_Types].xml",
            "_rels/.rels",
            "xl/workbook.xml",
            "xl/_rels/workbook.xml.rels",
            "xl/styles.xml",
            "xl/worksheets/sheet1.xml",
        }
        assert expected_parts.issubset(set(zf.namelist()))
        for name in expected_parts:
            ET.fromstring(zf.read(name))
        return zf.read("xl/worksheets/sheet1.xml").decode("utf-8")


def test_col_letter_handles_single_and_multi_letter_columns() -> None:
    assert _col_letter(1) == "A"
    assert _col_letter(26) == "Z"
    assert _col_letter(27) == "AA"
    assert _col_letter(52) == "AZ"


def test_build_xlsx_bytes_empty_rows_produces_valid_ooxml() -> None:
    payload = build_xlsx_bytes(
        sheet_name="DeXuatNhapHang",
        title="KOMA STUDIO — ĐỀ XUẤT NHẬP HÀNG",
        subtitle="Phạm vi: Tất cả chi nhánh · Tổng số mã: 0",
        headers=["Mã SKU", "Tên sản phẩm", "Số lượng"],
        rows=[],
        numeric_cols={2},
    )
    sheet_xml = _read_sheet_xml(payload)
    assert "KOMA STUDIO — ĐỀ XUẤT NHẬP HÀNG" in sheet_xml
    assert "Mã SKU" in sheet_xml


def test_build_xlsx_bytes_encodes_numbers_booleans_and_vietnamese_utf8() -> None:
    payload = build_xlsx_bytes(
        sheet_name="KhoTong",
        title="Báo cáo tồn kho",
        subtitle="Kho Tổng Thủ Đức",
        headers=["Mã SKU", "Sản phẩm", "Tồn kho", "Đang bán"],
        rows=[
            ["KOMA-001", "Áo Sơ Mi Lụa & Voan <Mới>", 42, True],
            ["KOMA-002", 'Quần "Tây" Ống Suông', 0, False],
        ],
        numeric_cols={2},
    )
    sheet_xml = _read_sheet_xml(payload)
    assert "<v>42</v>" in sheet_xml
    assert "<v>0</v>" in sheet_xml
    assert "Có" in sheet_xml
    assert "Không" in sheet_xml
    assert "Áo Sơ Mi Lụa &amp; Voan &lt;Mới&gt;" in sheet_xml


def test_build_xlsx_bytes_neutralizes_cwe1236_formula_injection() -> None:
    payload = build_xlsx_bytes(
        sheet_name="Security",
        title="Formula Guard",
        subtitle="CWE-1236",
        headers=["Payload"],
        rows=[
            ["=SUM(A1:A2)"],
            ["+cmd|' /C calc'!A0"],
            ["-2+3"],
            ["@SUM(1,2)"],
            ["\t=1+1"],
        ],
    )
    sheet_xml = _read_sheet_xml(payload)
    assert "'=SUM(A1:A2)" in sheet_xml
    assert "'+cmd|' /C calc'!A0" in sheet_xml
    assert "'-2+3" in sheet_xml
    assert "'@SUM(1,2)" in sheet_xml
    assert "'\t=1+1" in sheet_xml


def test_sanitize_csv_cell_handles_none_newlines_and_formulas() -> None:
    assert sanitize_csv_cell(None) == ""
    assert sanitize_csv_cell("Áo\r\nthun") == "Áo thun"
    assert sanitize_csv_cell("=HYPERLINK()") == "'=HYPERLINK()"
    assert sanitize_csv_cell("  +123") == "'  +123"
    assert sanitize_csv_cell("KOMA-001") == "KOMA-001"
