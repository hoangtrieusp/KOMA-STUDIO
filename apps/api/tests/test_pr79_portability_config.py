"""Tests for Wave 8 (PR #79): deployment portability & zero hardcoded production URLs."""

from __future__ import annotations

from pathlib import Path

from app.core.config import Settings


def test_effective_web_origin_precedence() -> None:
    s1 = Settings(
        app_base_url="https://demo-venue.example.com/",
        cors_origins="https://other.example.com",
    )
    assert s1.effective_web_origin == "https://demo-venue.example.com"

    s2 = Settings(
        app_base_url=None,
        cors_origins="https://venue-a.example.com/,https://venue-b.example.com",
    )
    assert s2.effective_web_origin == "https://venue-a.example.com"

    s3 = Settings(app_base_url="", cors_origins="")
    assert s3.effective_web_origin == "http://localhost:3000"


def test_no_hardcoded_production_domains_in_api_app() -> None:
    api_app_dir = Path(__file__).resolve().parents[1] / "app"
    forbidden = ("koma-studio-gold.vercel.app", "koma-api-9wbi.onrender.com")
    offenders: list[str] = []
    for py_file in api_app_dir.rglob("*.py"):
        text = py_file.read_text(encoding="utf-8", errors="replace")
        for domain in forbidden:
            if domain in text:
                offenders.append(f"{py_file.relative_to(api_app_dir)}: {domain}")
    assert offenders == [], f"Found hardcoded production domains in API app: {offenders}"
