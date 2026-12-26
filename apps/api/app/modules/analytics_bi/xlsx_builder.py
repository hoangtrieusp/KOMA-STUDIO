"""Lightweight stdlib-only OOXML (.xlsx) workbook builder for KOMA STUDIO exports.

Produces a styled, UTF-8 native Microsoft Excel workbook (.xlsx) with:
- Title banner + export metadata row
- Bold dark header row with freeze pane
- Proper numeric cells (int/float) for Excel formulas/SUM
- Thin cell borders and auto-fitted column widths
- CWE-1236 formula-injection neutralization for string cells
"""
# ruff: noqa: E501

from __future__ import annotations

import io
import zipfile
from xml.sax.saxutils import escape

_FORMULA_PREFIXES = ("=", "+", "-", "@", "|", "\t", "\r", "\n")
_INVISIBLE_LEAD_CHARS = " \t\ufeff\u200b\u200c\u200d"


def _col_letter(idx_1based: int) -> str:
    letters: list[str] = []
    n = idx_1based
    while n > 0:
        n, rem = divmod(n - 1, 26)
        letters.append(chr(65 + rem))
    return "".join(reversed(letters))


def _safe_str(value: object) -> str:
    if value is None:
        return ""
    text = str(value).replace("\r\n", " ").replace("\r", " ").replace("\n", " ")
    stripped = text.lstrip(_INVISIBLE_LEAD_CHARS)
    if not text:
        return ""
    if text[0] in _FORMULA_PREFIXES or (stripped and stripped[0] in ("=", "+", "-", "@", "|")):
        return "'" + text
    return text


def _cell_xml(ref: str, value: object, style_idx: int) -> str:
    if isinstance(value, bool):
        return f'<c r="{ref}" t="inlineStr" s="{style_idx}"><is><t>{escape("Có" if value else "Không")}</t></is></c>'
    if isinstance(value, (int, float)):
        return f'<c r="{ref}" s="{style_idx}"><v>{value}</v></c>'
    text = escape(_safe_str(value))
    return f'<c r="{ref}" t="inlineStr" s="{style_idx}"><is><t xml:space="preserve">{text}</t></is></c>'


def build_xlsx_bytes(
    *,
    sheet_name: str,
    title: str,
    subtitle: str,
    headers: list[str],
    rows: list[list[object]],
    numeric_cols: set[int] | None = None,
) -> bytes:
    """Build a styled single-sheet .xlsx file in memory."""
    safe_sheet = escape(sheet_name[:31] or "BaoCao")
    num_cols = max(1, len(headers))
    numeric_cols = numeric_cols or set()

    # Compute auto-fitted column widths
    col_widths: list[float] = [max(10.0, len(h) * 1.25 + 4.0) for h in headers]
    for row in rows:
        for i, val in enumerate(row):
            if i < len(col_widths):
                s = str(val) if val is not None else ""
                w = min(52.0, max(10.0, len(s) * 1.12 + 3.5))
                if w > col_widths[i]:
                    col_widths[i] = w

    cols_xml = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{w:.1f}" customWidth="1"/>'
        for i, w in enumerate(col_widths)
    )

    last_col = _col_letter(num_cols)
    sheet_rows: list[str] = []

    # Row 1: Title banner (style 1)
    sheet_rows.append(
        f'<row r="1" ht="26" customHeight="1">'
        f'<c r="A1" t="inlineStr" s="1"><is><t>{escape(title)}</t></is></c>'
        f"</row>"
    )
    # Row 2: Subtitle / timestamp (style 2)
    sheet_rows.append(
        f'<row r="2" ht="18" customHeight="1">'
        f'<c r="A2" t="inlineStr" s="2"><is><t>{escape(subtitle)}</t></is></c>'
        f"</row>"
    )
    # Row 3: Blank spacer
    sheet_rows.append('<row r="3" ht="8" customHeight="1"/>')

    # Row 4: Table header (style 3)
    header_cells = "".join(
        _cell_xml(f"{_col_letter(i + 1)}4", h, 3) for i, h in enumerate(headers)
    )
    sheet_rows.append(f'<row r="4" ht="24" customHeight="1">{header_cells}</row>')

    # Data rows starting at row 5
    for r_idx, row in enumerate(rows, start=5):
        is_alt = (r_idx % 2) == 0
        cells: list[str] = []
        for c_idx, val in enumerate(row):
            ref = f"{_col_letter(c_idx + 1)}{r_idx}"
            if c_idx in numeric_cols and isinstance(val, (int, float)) and not isinstance(val, bool):
                style = 6 if is_alt else 5
            else:
                style = 7 if is_alt else 4
            cells.append(_cell_xml(ref, val, style))
        sheet_rows.append(f'<row r="{r_idx}" ht="20" customHeight="1">{"".join(cells)}</row>')

    last_row = max(4, 4 + len(rows))
    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetViews><sheetView workbookViewId="0">'
        '<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>'
        "</sheetView></sheetViews>"
        '<sheetFormatPr defaultRowHeight="20"/>'
        f"<cols>{cols_xml}</cols>"
        f'<sheetData>{"".join(sheet_rows)}</sheetData>'
        f'<autoFilter ref="A4:{last_col}{last_row}"/>'
        f'<mergeCells count="2">'
        f'<mergeCell ref="A1:{last_col}1"/>'
        f'<mergeCell ref="A2:{last_col}2"/>'
        f"</mergeCells>"
        "</worksheet>"
    )

    styles_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="10"/><color rgb="FF1C1917"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF1C1917"/><name val="Calibri"/></font>
    <font><i/><sz val="10"/><color rgb="FF57534E"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1C1917"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF5F5F4"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE7E5E4"/></left>
      <right style="thin"><color rgb="FFE7E5E4"/></right>
      <top style="thin"><color rgb="FFE7E5E4"/></top>
      <bottom style="thin"><color rgb="FFE7E5E4"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
</styleSheet>"""

    content_types_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>"""

    root_rels_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<sheets><sheet name="{safe_sheet}" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    )

    workbook_rels_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"""

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", root_rels_xml)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels_xml)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return buf.getvalue()
