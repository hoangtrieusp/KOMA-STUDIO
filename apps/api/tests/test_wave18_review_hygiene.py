"""Unit tests for Wave 18: review hygiene cleaner & diverse masked author names."""

from __future__ import annotations

import importlib.util
from pathlib import Path

from app.modules.reviews_cms.service import _is_repeated_phrase_spam, mask_review_author


def _load_cleaner():
    script_path = Path(__file__).resolve().parents[3] / "scripts" / "clean_review_hygiene.py"
    spec = importlib.util.spec_from_file_location("clean_review_hygiene", script_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_mask_review_author_replaces_uniform_kh_placeholder() -> None:
    names = {mask_review_author(f"khachhang{i}@example.com", seed=f"rev-{i}") for i in range(1, 15)}
    assert all(name != "kh***" for name in names)
    assert all("***" in name for name in names)
    assert len(names) >= 6


def test_mask_review_author_handles_regular_and_missing_emails() -> None:
    assert mask_review_author("minhanh98@gmail.com") == "mi***"
    assert mask_review_author("nguyenvana@example.com") == "ng***"
    assert mask_review_author(None) == "Khách hàng"


def test_spam_and_policy_contradiction_classifier() -> None:
    mod = _load_cleaner()
    spam = (
        "áo đẹp, đóng gói sản phẩm chắc chắn giao hàng nhanh chóng "
        "đóng gói sản phẩm chắc chắn giao hàng nhanh chóng "
        "đóng gói sản phẩm chắc chắn giao"
    )
    assert mod.classify_review_defect(spam) == "spam_repeat"
    assert _is_repeated_phrase_spam(spam) is True

    contra = (
        "Vải màu trắng rất mỏng. Khi tôi định trả hàng thì "
        "phí vận chuyển còn cao hơn cả giá trị món đồ."
    )
    assert (mod.classify_review_defect(contra) or "").startswith("policy_contradiction")

    clean = "Áo vải đẹp, dáng tay lửng, form hiện đại. Giao hàng nhanh."
    assert mod.classify_review_defect(clean) is None
    assert _is_repeated_phrase_spam(clean) is False
