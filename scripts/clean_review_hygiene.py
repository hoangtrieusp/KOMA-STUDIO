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


def classify_review_defect(comment: str | None) -> str | None:
    """Return defect code ('spam_repeat', 'spam_entropy', 'policy_contradiction') or None."""
    body = (comment or "").strip()
    if not body:
        return None
    low = body.lower()

    for marker in POLICY_CONTRADICTION_MARKERS:
        if marker in low:
            return f"policy_contradiction:{marker}"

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
            "SELECT id, rating, comment FROM public.product_reviews WHERE is_approved = TRUE"
        )
        flagged: list[tuple[object, int, str, str]] = []
        for r in rows:
            defect = classify_review_defect(r["comment"])
            if defect:
                flagged.append((r["id"], int(r["rating"]), defect, str(r["comment"])[:140]))

        print(f"[REVIEW HYGIENE] Approved={len(rows)} | Flagged={len(flagged)}")
        for _, rating, defect, preview in flagged:
            print(f"  - [{defect}] {rating}* | {preview}")

        if mode == "check":
            return 1 if flagged else 0

        if mode == "apply" and flagged:
            ids = [row_id for row_id, _, _, _ in flagged]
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
