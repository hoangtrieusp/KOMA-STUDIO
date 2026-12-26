"""Wave 13 regression tests: CWE-1236 zero-width/DDE pipe export hardening."""

from __future__ import annotations

from app.modules.analytics_bi.exports import sanitize_csv_cell
from app.modules.analytics_bi.xlsx_builder import _safe_str


def test_csv_and_xlsx_neutralize_zero_width_and_dde_pipe_formulas() -> None:
    payloads = [
        "=CMD|' /C calc'!A0",
        "\u200b=SUM(A1:A5)",
        "\ufeff+1+1",
        "   -2+3",
        "@SUM(1,2)",
        "|/bin/sh",
    ]
    for raw in payloads:
        assert sanitize_csv_cell(raw).startswith("'"), f"CSV failed for {raw!r}"
        assert _safe_str(raw).startswith("'"), f"XLSX failed for {raw!r}"

    assert sanitize_csv_cell("Áo Thun Unisex KOMA") == "Áo Thun Unisex KOMA"
    assert _safe_str("Áo Thun Unisex KOMA") == "Áo Thun Unisex KOMA"
