import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def test_gate6_has_no_post_outcome_leakage() -> None:
    src = (REPO_ROOT / "scripts" / "data_pipeline" / "fidelity_gates.py").read_text(
        encoding="utf-8"
    )
    assert "is_cancel" not in src
    assert 'status"] == "CANCELLED"' not in src
    assert "HistGradientBoostingClassifier" in src
    assert "average_precision_score" in src


def test_pipeline_sources_contain_anti_leakage_guards() -> None:
    sim_src = (REPO_ROOT / "scripts" / "data_pipeline" / "omnichannel_sim.py").read_text(
        encoding="utf-8"
    )
    assert "def _pace_allows(" in sim_src
    assert "rogue_cashiers" in sim_src
    assert "burst_oid" in sim_src
    assert "used_review_norms" in sim_src

    rev_src = (
        REPO_ROOT / "scripts" / "data_pipeline" / "adapters" / "fashion_reviews.py"
    ).read_text(encoding="utf-8")
    assert "STAR_LEAK_RE" in rev_src
    assert "def sanitize_review_text(" in rev_src


def test_review_sanitizer_strips_star_rating_leakage() -> None:
    from scripts.data_pipeline.adapters.fashion_reviews import sanitize_review_text

    cleaned = sanitize_review_text("Vải mềm đẹp, form chuẩn, ủng hộ shop 5 sao nhé!")
    assert "5 sao" not in cleaned.lower()
    cleaned2 = sanitize_review_text("Hàng ổn áp lắm, đánh giá 4* và 5/5 luôn")
    assert "4*" not in cleaned2
    assert "5/5" not in cleaned2
    cleaned3 = sanitize_review_text("Đẹp xuất sắc cho 10 sao ⭐⭐⭐⭐⭐ giống Coolmate luôn!")
    assert "10 sao" not in cleaned3.lower()
    assert "⭐" not in cleaned3
    assert "coolmate" not in cleaned3.lower()
    assert "KOMA" in cleaned3


def test_accessory_localization_avoids_tropical_apparel_boilerplate() -> None:
    from scripts.data_pipeline.adapters.hm_adapter import _localize_strict

    name_vi, desc_vi, _, _ = _localize_strict(
        prod_name="Minimalist Claw",
        ptype="Hair clip",
        pattern="Solid",
        color_en="Black",
        index_group="Ladieswear",
        detail_desc="Glossy hair clip with secure grip.",
        category_slug="phu-kien",
    )
    assert "Kẹp Tóc" in name_vi
    assert "Trang Phục Thời Trang" not in name_vi
    assert "thời tiết nhiệt đới" not in desc_vi

    name_vi2, desc_vi2, _, _ = _localize_strict(
        prod_name="Minimalist Charm",
        ptype="Unknown Accessory Type",
        pattern="Solid",
        color_en="Silver",
        index_group="Ladieswear",
        detail_desc="Decorative charm.",
        category_slug="phu-kien",
    )
    assert "Phụ Kiện Thời Trang" in name_vi2
    assert "Trang Phục Thời Trang" not in name_vi2
    assert "thời tiết nhiệt đới" not in desc_vi2
