import json
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
REPORT_PATH = REPO_ROOT / "local_artifacts" / "reports" / "data_quality_report.json"
BASELINE_PATH = REPO_ROOT / "tests" / "fixtures" / "data" / "hm_real_baseline.json"


def test_hm_real_baseline_fixture_exists_and_valid() -> None:
    assert BASELINE_PATH.exists(), "H&M real baseline fixture must exist"
    data = json.loads(BASELINE_PATH.read_text(encoding="utf-8"))
    assert data["n_products"] == 300
    assert data["n_baskets"] >= 45_000
    assert 0.25 <= data["zipf_gini"] <= 0.75
    assert len(data["basket_size_sample"]) >= 10_000
    assert len(data["top_cooccur_pairs"]) >= 50


@pytest.mark.skipif(
    not REPORT_PATH.exists(),
    reason="data_quality_report.json is generated locally by the Option C2 pipeline",
)
def test_option_c2_invariants_and_fidelity_gates() -> None:
    report = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    assert report["passed"] == report["total"], f"Operational invariants failed: {report}"
    assert report["total"] >= 23, f"Expected >= 23 operational invariants, got {report['total']}"
    assert report["db_size_mb"] < 235.0, f"DB size exceeded budget: {report['db_size_mb']} MB"

    fidelity = report["fidelity"]
    assert fidelity["passed"] is True, f"Statistical fidelity gates failed: {fidelity}"
    assert fidelity["red"] == 0, f"Red fidelity gates found: {fidelity['gates']}"
    assert fidelity["yellow"] <= 2, f"Too many yellow fidelity gates: {fidelity['gates']}"

    by_name = {c["name"]: c for c in report["checks"]}
    assert by_name["multi_item_db_under_235mb_zero_leak"]["ok"] is True
    assert by_name["no_negative_stock"]["ok"] is True
    assert by_name["inventory_ledger_reconciled"]["ok"] is True
    assert by_name["audit_hash_chain_intact"]["ok"] is True
    assert by_name["cod_completed_nonzero"]["ok"] is True
    assert by_name["zero_duplicate_reviews"]["ok"] is True
    assert by_name["zero_star_rating_leaks"]["ok"] is True
    assert by_name["zero_accessory_tropical_boilerplate"]["ok"] is True
    assert by_name["anomaly_all_4_types_all_splits"]["ok"] is True

    gates_by_name = {g["name"]: g for g in fidelity["gates"]}
    assert gates_by_name["red_team_anomaly_auc"]["status"] == "GREEN"
