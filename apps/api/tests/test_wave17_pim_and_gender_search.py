"""Unit tests for Wave 17: PIM product name normalization & M1 hard gender filtering."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.modules.ai_inference.service import (
    _fuse_rrf_hits,
    extract_gender_intent,
    infer_product_gender,
)


def _load_normalizer():
    script_path = Path(__file__).resolve().parents[3] / "scripts" / "normalize_product_names.py"
    spec = importlib.util.spec_from_file_location("normalize_product_names", script_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_pim_normalizer_cleans_all_observed_hm_defects() -> None:
    mod = _load_normalizer()
    cases = [
        (
            "Áo Hoodie Nhẹ Unisex KOMA Oliver Hood 1 (Dệt Melange)",
            "Áo Hoodie Nhẹ Unisex KOMA Oliver (Dệt Melange)",
        ),
        (
            "Áo Hoodie Nhẹ Unisex KOMA INGRID BASIC HOOD (Trơn Tối Giản)",
            "Áo Hoodie Nhẹ Unisex KOMA Ingrid Basic (Trơn Tối Giản)",
        ),
        (
            "Áo Hoodie Nữ KOMA Theron 1 (Trơn Tối Giản)",
            "Áo Hoodie Nữ KOMA Theron (Trơn Tối Giản)",
        ),
        (
            "Áo Blazer Nam KOMA Manson sllim fit 2B blz (Trơn Tối Giản)",
            "Áo Blazer Nam KOMA Manson Slim Fit 2 Khuy (Trơn Tối Giản)",
        ),
        (
            "Kẹp Tóc Nữ KOMA 2p claw 2 (Trơn Tối Giản)",
            "Kẹp Tóc Nữ KOMA Set 2 Chiếc (Trơn Tối Giản)",
        ),
        (
            "Đầm Nữ KOMA JUST PINK DRESS1 (Trơn Tối Giản)",
            "Đầm Nữ KOMA Just Pink (Trơn Tối Giản)",
        ),
        (
            "Áo Thun Nữ KOMA HM Maja SS tee (Họa Tiết Toàn Thân)",
            "Áo Thun Nữ KOMA Maja Tay Ngắn (Họa Tiết Toàn Thân)",
        ),
    ]
    for raw, expected in cases:
        normalized = mod.normalize_product_name(raw)
        assert normalized == expected
        assert mod.lint_product_name(normalized) == []


def test_extract_gender_intent_detects_vi_and_en_tokens() -> None:
    assert extract_gender_intent("áo khoác nam") == "male"
    assert extract_gender_intent("áo blazer cho nam tối giản") == "male"
    assert extract_gender_intent("đầm nữ đi tiệc") == "female"
    assert extract_gender_intent("áo hoodie unisex") is None
    assert extract_gender_intent("áo khoác nam nữ") is None


def test_infer_product_gender_classifies_canonical_names() -> None:
    assert infer_product_gender("Áo Blazer Nam KOMA Manson Slim Fit 2 Khuy") == "male"
    assert infer_product_gender("Áo Hoodie Nữ KOMA Theron") == "female"
    assert infer_product_gender("Áo Hoodie Nhẹ Unisex KOMA Oliver") == "unisex"
    assert infer_product_gender("Đầm KOMA Sorrento", "dam-vay") == "female"


def test_fuse_rrf_hits_hard_filters_opposite_gender_and_boosts_exact_match() -> None:
    female_id = uuid4()
    unisex_id = uuid4()
    male_id = uuid4()

    vec_rows: list[Any] = [
        {
            "product_id": female_id,
            "name": "Áo Hoodie Nữ KOMA Theron (Trơn Tối Giản)",
            "slug": "ao-hoodie-nu-theron",
            "category_slug": "ao-khoac",
            "price_vnd": 694000,
            "similarity": 0.14,
            "thumbnail_url": None,
        },
        {
            "product_id": unisex_id,
            "name": "Áo Hoodie Nhẹ Unisex KOMA Oliver (Dệt Melange)",
            "slug": "ao-hoodie-unisex-oliver",
            "category_slug": "ao-khoac",
            "price_vnd": 722000,
            "similarity": 0.12,
            "thumbnail_url": None,
        },
        {
            "product_id": male_id,
            "name": "Áo Blazer Nam KOMA Manson Slim Fit 2 Khuy (Trơn Tối Giản)",
            "slug": "ao-blazer-nam-manson",
            "category_slug": "ao-khoac",
            "price_vnd": 1361000,
            "similarity": 0.11,
            "thumbnail_url": None,
        },
    ]

    hits = _fuse_rrf_hits(vec_rows, [], limit=8, target_gender="male")
    slugs = [h.slug for h in hits]
    assert "ao-hoodie-nu-theron" not in slugs
    assert slugs == ["ao-blazer-nam-manson", "ao-hoodie-unisex-oliver"]
