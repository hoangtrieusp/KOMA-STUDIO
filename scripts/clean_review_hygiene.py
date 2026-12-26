"""Review hygiene cleaner & linter for KOMA STUDIO (public.product_reviews).

Soft-hides (sets is_approved = FALSE, never hard-deletes) reviews that fail:
1. Consecutive repeated-phrase spam (4..8-gram repeated back-to-back or 5-gram >= 3x)
2. Extreme compression-ratio spam (< 0.45 for comments >= 90 chars)
3. Direct store-policy contradictions against KOMA's free 14-day return policy

Usage:
  python scripts/clean_review_hygiene.py --dry-run
  python scripts/clean_review_hygiene.py --apply
  python scripts/clean_review_hygiene.py --check
"""

from __future__ import annotations

import argparse
import asyncio
import os
import re
import sys
import zlib
from pathlib import Path

POLICY_CONTRADICTION_MARKERS: tuple[str, ...] = (
    "phí vận chuyển trả hàng",
    "phí trả hàng",
    "đắt hơn cả giá trị",
    "cao hơn cả giá trị",
    "phí đổi trả",
    "return shipping",
    "tính phí trả",
    "chịu phí trả hàng",
    "không cho trả",
)

FOREIGN_CURRENCY_RE = re.compile(
    r"(?:(?<!\w)\d+(?:[.,]\d+)?\s*đô(?!\w)|đô\s*la|[$]\s*\d+|\busd\b|\bdollars?\b)",
    re.IGNORECASE,
)

CROSS_CATEGORY_RULES: tuple[tuple[str, re.Pattern[str], tuple[str, ...], tuple[str, ...]], ...] = (
    (
        "kinh_mat",
        re.compile(r"\b(kính mát|gọng kính|tròng kính|mắt kính|tia cực tím)\b", re.IGNORECASE),
        ("kính", "kinh", "glass", "sunglass", "eyewear"),
        (),
    ),
    (
        "mu_non",
        re.compile(
            r"\b(chiếc mũ|cái mũ|lấy mũ|phần mũ|vành mũ|mũ lưỡi trai|nón kết|vòng đầu)\b",
            re.IGNORECASE,
        ),
        ("mũ", "nón", "cap", "hat", "beanie", "bucket"),
        (),
    ),
    (
        "tat_vo",
        re.compile(r"\b(đôi tất|đi tất|đôi vớ|đi vớ|vớ cổ)\b", re.IGNORECASE),
        ("tất", "vớ", "sock"),
        (),
    ),
    (
        "giay_dep",
        re.compile(r"\b(đôi giày này|đế giày|mũi giày|xỏ giày)\b", re.IGNORECASE),
        ("giày", "dép", "sandal", "boot", "sneaker", "shoe"),
        (),
    ),
    (
        "tui_balo",
        re.compile(
            r"\b(chiếc túi xách|túi xách này|chiếc túi đeo chéo|"
            r"túi đeo chéo này|chiếc ba lô|chiếc balo|ngăn laptop)\b",
            re.IGNORECASE,
        ),
        ("túi", "balo", "ba lô", "bag", "tote", "ví", "clutch", "crossbody", "backpack"),
        (),
    ),
    (
        "dong_ho",
        re.compile(r"\b(chiếc đồng hồ|mặt đồng hồ|dây đồng hồ)\b", re.IGNORECASE),
        ("đồng hồ", "watch"),
        (),
    ),
    (
        "that_lung",
        re.compile(
            r"\b(chiếc thắt lưng|thắt lưng da này|chiếc dây nịt|mặt khóa thắt lưng)\b",
            re.IGNORECASE,
        ),
        ("thắt lưng", "dây nịt", "belt"),
        (),
    ),
)


def classify_review_defect(
    comment: str | None,
    *,
    product_name: str | None = None,
    category_slug: str | None = None,
) -> str | None:
    """Return defect code or None."""
    body = (comment or "").strip()
    if not body:
        return None
    low = body.lower()

    for marker in POLICY_CONTRADICTION_MARKERS:
        if marker in low:
            return f"policy_contradiction:{marker}"

    if FOREIGN_CURRENCY_RE.search(body):
        return "foreign_currency_usd"

    if product_name is not None or category_slug is not None:
        pname_l = (product_name or "").lower()
        cslug = (category_slug or "").lower()
        for label, rx, name_kws, allowed_slugs in CROSS_CATEGORY_RULES:
            if rx.search(body):
                if cslug in allowed_slugs or any(k in pname_l for k in name_kws):
                    continue
                return f"cross_category:{label}"

    words = re.findall(r"\w+", low)
    if len(words) >= 8:
        for n in (4, 5, 6, 7, 8):
            for i in range(len(words) - 2 * n + 1):
                if words[i : i + n] == words[i + n : i + 2 * n]:
                    return "spam_repeat"
        grams5 = [" ".join(words[i : i + 5]) for i in range(len(words) - 4)]
        if any(grams5.count(g) >= 3 for g in set(grams5)):
            return "spam_repeat"

    if len(body) >= 90:
        encoded = body.encode("utf-8")
        if len(zlib.compress(encoded)) / len(encoded) < 0.45:
            return "spam_entropy"

    return None


def _load_database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if url:
        return url
    env_file = Path(__file__).resolve().parents[1] / "apps" / "api" / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = line.strip()
            if line.startswith("DATABASE_URL="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                if val:
                    return val
    raise RuntimeError("DATABASE_URL not found in environment or apps/api/.env")


async def _run(mode: str) -> int:
    import asyncpg

    conn = await asyncpg.connect(_load_database_url(), statement_cache_size=0)
    try:
        rows = await conn.fetch(
            """
            SELECT r.id, r.product_id, r.rating, r.comment,
                   p.name AS product_name, c.slug AS category_slug
            FROM public.product_reviews r
            JOIN public.products p ON p.id = r.product_id
            JOIN public.categories c ON c.id = p.category_id
            WHERE r.is_approved = TRUE
            """
        )
        flagged: list[tuple[object, object, int, str, str]] = []
        counts_by_defect: dict[str, int] = {}
        total_by_product: dict[object, int] = {}
        flagged_by_product: dict[object, int] = {}
        for r in rows:
            pid = r["product_id"]
            total_by_product[pid] = total_by_product.get(pid, 0) + 1
            defect = classify_review_defect(
                r["comment"],
                product_name=r["product_name"],
                category_slug=r["category_slug"],
            )
            if defect:
                flagged.append((r["id"], pid, int(r["rating"]), defect, str(r["comment"])[:120]))
                counts_by_defect[defect] = counts_by_defect.get(defect, 0) + 1
                flagged_by_product[pid] = flagged_by_product.get(pid, 0) + 1

        zero_after = sum(
            1 for pid, cnt in total_by_product.items() if cnt - flagged_by_product.get(pid, 0) == 0
        )
        print(
            f"[REVIEW HYGIENE] Approved={len(rows)} | Flagged={len(flagged)} "
            f"| ProductsDroppingToZero={zero_after}/{len(total_by_product)}"
        )
        for defect_key, cnt in sorted(counts_by_defect.items(), key=lambda kv: -kv[1]):
            print(f"  * {defect_key}: {cnt}")
        for _, _, rating, defect, preview in flagged[:15]:
            print(f"  - [{defect}] {rating}* | {preview}")

        if mode == "check":
            return 1 if flagged else 0

        if mode == "apply" and flagged:
            ids = [row_id for row_id, _, _, _, _ in flagged]
            async with conn.transaction():
                await conn.execute(
                    "UPDATE public.product_reviews SET is_approved = FALSE "
                    "WHERE id = ANY($1::uuid[])",
                    ids,
                )
            print(f"[REVIEW HYGIENE] Soft-hidden {len(ids)} reviews (is_approved = FALSE).")
        return 0
    finally:
        await conn.close()


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="KOMA STUDIO Review Hygiene Cleaner")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dry-run", action="store_true")
    group.add_argument("--apply", action="store_true")
    group.add_argument("--check", action="store_true")
    args = parser.parse_args()
    mode = "dry-run" if args.dry_run else ("apply" if args.apply else "check")
    return asyncio.run(_run(mode))


if __name__ == "__main__":
    raise SystemExit(main())
