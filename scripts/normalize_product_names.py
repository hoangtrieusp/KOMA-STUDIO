"""Deterministic Vietnamese Fashion PIM Product Name Normalizer & Linter (KOMA STUDIO).

Enforces Google Merchant Center + Shopee Mall VN + Uniqlo VN fashion naming standards:
- Format: {Loại SP VN} {Giới tính} KOMA {Tên dòng chuẩn hóa} ({Chất liệu/Hoàn thiện})
- Zero ALL CAPS non-brand tokens (allowlist: KOMA, UV, SPF, GSM, 3D, XL, XXL, XS, PU, EVA)
- Zero raw H&M typos/abbreviations (sllim -> Slim, 2B blz -> 2 Khuy, 5pkt -> 5 Túi)
- Zero meaningless trailing dedupe digits (Theron 1 -> Theron, Sorrento1 -> Sorrento)
- Zero duplicated EN+VN category words (Áo Khoác ... Jacket, Áo Hoodie ... Hood, Đầm ... Dress)
- Never mutates product slugs (preserves existing canonical SEO URLs).

Usage:
  python scripts/normalize_product_names.py --dry-run   # Preview DB updates + lint report
  python scripts/normalize_product_names.py --apply     # Apply updates to Postgres (DATABASE_URL)
  python scripts/normalize_product_names.py --check     # CI/production lint gate (exit 1 on fail)
"""

from __future__ import annotations

import argparse
import asyncio
import os
import re
import sys
import unicodedata
from pathlib import Path

ALLOW_UPPER = {"KOMA", "UV", "SPF", "GSM", "3D", "XL", "XXL", "XS", "II", "III", "PU", "EVA", "15K"}

# (prefix keyword lowercase -> English duplicate tokens to strip from model part)
PREFIX_DUP_TOKENS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("áo khoác", ("jacket", "jkt", "coat", "outerwear")),
    ("áo hoodie", ("hoodie", "hood")),
    ("áo blazer", ("blazer", "blz")),
    ("áo kiểu", ("top", "tee", "t-shirt", "tshirt", "blouse")),
    ("áo thun", ("t-shirt", "tshirt", "tee", "top")),
    ("áo polo", ("polo",)),
    ("áo ba lỗ", ("tanktop", "tank", "top", "singlet")),
    ("áo sơ mi", ("shirt",)),
    ("áo len", ("sweater", "knit", "jumper", "cardigan")),
    ("áo nỉ", ("sweatshirt", "sweat")),
    ("quần short", ("shorts", "short", "hotpants")),
    (
        "quần dài",
        ("pants", "pant", "trousers", "trouser", "jeans", "leggings", "legging", "tights"),
    ),
    (
        "quần",
        ("pants", "pant", "trousers", "trouser", "shorts", "short", "jeans", "leggings", "legging"),
    ),
    ("đầm", ("dress",)),
    ("chân váy", ("skirt",)),
    ("kính mát", ("sunglasses", "glasses")),
    ("găng tay", ("gloves", "glove")),
    ("thắt lưng", ("belt",)),
    ("túi xách", ("bag", "tote")),
    ("túi", ("bag", "tote")),
    ("kẹp tóc", ("claw", "clip", "hairclip")),
    ("tất", ("socks", "sock")),
    ("vớ", ("socks", "sock")),
    ("mũ", ("hat", "cap", "beanie")),
    ("nón", ("hat", "cap", "beanie")),
    ("giày", ("shoes", "shoe", "sneakers", "sneaker", "boots", "boot")),
    ("dép", ("sandals", "sandal", "slippers", "slipper")),
)

# Standalone English noise / internal H&M code tokens to strip from model part
NOISE_TOKENS = {
    "price",
    "conscious",
    "new",
    "w",
    "j",
    "m",
    "l",
    "ed",
    "w1",
    "w2",
    "hm",
    "h&m",
    "tvp",
    "ol",
}


def _title_word(word: str) -> str:
    if not word:
        return word
    upper = word.upper()
    if upper in ALLOW_UPPER:
        return upper
    # Preserve hyphenated words like T-Shirt or Pull-On
    if "-" in word:
        return "-".join(_title_word(p) for p in word.split("-"))
    return word[0].upper() + word[1:].lower()


def normalize_product_name(raw_name: str) -> str:
    """Deterministically normalize a KOMA STUDIO product name to VN Fashion PIM standard."""
    name = unicodedata.normalize("NFC", raw_name.strip())
    name = re.sub(r"\s+", " ", name)

    # Split into "{prefix} KOMA {model} ({suffix})"
    m = re.match(r"^(.*?)\bKOMA\b\s*(.*?)(?:\s*(\([^)]*\)))?$", name)
    if not m:
        return name

    prefix = m.group(1).strip()
    model = (m.group(2) or "").strip()
    suffix = (m.group(3) or "").strip()

    # 1. Fix known H&M typos and raw garment abbreviations before tokenization
    replacements: tuple[tuple[str, str], ...] = (
        (r"\bsllim\b", "Slim"),
        (r"\b2b\s+blz\b", "2 Khuy"),
        (r"\b2b\b", "2 Khuy"),
        (r"\b1b\b", "1 Khuy"),
        (r"\bblz\b", ""),
        (r"\b5pkt\b|\b5-pkt\b", "5 Túi"),
        (r"\b4pkt\b|\b4-pkt\b", "4 Túi"),
        (r"\bpullon\b", "Pull-On"),
        (r"\btshirt\b", "T-Shirt"),
        (r"\btanktop\b", "Tank"),
        (r"\btankninanelia\b", ""),
        (r"\blongsleeve\b|\blong\s+sleeve\b|\bls\b", "Tay Dài"),
        (r"\bshort\s+sleeve\b|\bss\b", "Tay Ngắn"),
        (r"\b(\d+)\s*-?\s*p\b", r"Set \1 Chiếc"),
        (r"\bjkt\b", "Jacket"),
        (r"\btrsr\b|\btrs\b", "Trousers"),
        (r"\bw/\b", ""),
    )
    for pat, repl in replacements:
        model = re.sub(pat, repl, model, flags=re.IGNORECASE)

    # 2. Strip attached trailing digits on words (e.g. DRESS1 -> DRESS, Sorrento1 -> Sorrento)
    #    Keep valid tokens like 3D, 5, 2 when standalone or "Set 10 Chiếc"
    model = re.sub(r"\b([A-Za-zÀ-ỹ]{2,})\d+\b", r"\1", model)

    # 3. Strip trailing standalone dedupe digits (e.g. "Oliver Hood 1" -> "Oliver Hood")
    #    Preserve numbers followed by Vietnamese measure words (Khuy, Túi, Chiếc)
    model = re.sub(r"(?<!Set)\s+\d+(?=\s*$)", "", model)

    # 4. Determine English category duplicate tokens for this prefix
    prefix_low = prefix.lower()
    dup_set: set[str] = set()
    for p_key, en_words in PREFIX_DUP_TOKENS:
        if p_key in prefix_low:
            dup_set.update(en_words)

    # 5. Token-level cleaning & Title Casing
    raw_tokens = model.split()
    cleaned_tokens: list[str] = []
    for idx, tok in enumerate(raw_tokens):
        low = tok.lower().strip(",.;:/")
        if not low:
            continue
        # Strip duplicate EN category words
        if low in dup_set:
            continue
        # Strip internal H&M noise tokens (e.g. "price", "conscious", "j"/"w")
        if low in NOISE_TOKENS:
            continue
        # Strip stray standalone digits that aren't part of "Set N Chiếc", "N Khuy", "N Túi"
        if low.isdigit():
            prev_low = raw_tokens[idx - 1].lower() if idx > 0 else ""
            next_low = raw_tokens[idx + 1].lower() if idx + 1 < len(raw_tokens) else ""
            if prev_low != "set" and next_low not in {"khuy", "túi", "chiếc"}:
                continue
        # Keep Vietnamese diacritic words capitalized naturally
        if low in {"chiếc", "khuy", "túi", "set"}:
            cleaned_tokens.append(_title_word(low))
        else:
            cleaned_tokens.append(_title_word(tok))

    # Deduplicate consecutive identical words (case-insensitive)
    deduped: list[str] = []
    for tok in cleaned_tokens:
        if deduped and deduped[-1].lower() == tok.lower():
            continue
        deduped.append(tok)

    clean_model = " ".join(deduped).strip()
    if not clean_model:
        clean_model = "Basic"

    parts = [p for p in (prefix, "KOMA", clean_model, suffix) if p]
    return re.sub(r"\s+", " ", " ".join(parts)).strip()


def lint_product_name(name: str) -> list[str]:
    """Return a list of PIM naming violations for a product title (empty = clean)."""
    reasons: list[str] = []
    for w in re.findall(r"\b[A-ZÀ-Ỹ]{3,}\b", name):
        if w not in ALLOW_UPPER:
            reasons.append(f"ALL_CAPS:{w}")
            break

    low = name.lower()
    checks: tuple[tuple[str, str], ...] = (
        (r"\bsllim\b", "TYPO:sllim"),
        (r"\bblz\b", "ABBR:blz"),
        (r"\b2b\b", "ABBR:2b"),
        (r"\b\d+p\b|\b\d+-p\b", "ABBR:Np"),
        (r"\btshirt\b", "TYPO:tshirt"),
        (r"\b5pkt\b|\b4pkt\b", "ABBR:pkt"),
        (r"\b[A-Za-zÀ-ỹ]{2,}\d+\b", "ATTACHED_NUM"),
        (r"(?<!Set)\s\d+(\s*\(|$)", "TRAILING_NUM"),
        (r"áo khoác.*\b(jacket|coat|jkt)\b", "DUP:jacket"),
        (r"áo hoodie.*\b(hood|hoodie)\b", "DUP:hood"),
        (r"áo blazer.*\b(blazer|blz)\b", "DUP:blazer"),
        (r"quần short.*\b(shorts?|hotpants)\b", "DUP:shorts"),
        (r"quần dài.*\b(pants?|trousers?|jeans|leggings?|tights)\b", "DUP:pants"),
        (r"đầm.*\b(dress)\b", "DUP:dress"),
        (r"chân váy.*\b(skirt)\b", "DUP:skirt"),
        (r"áo thun.*\b(tee|t-shirt|tshirt|top)\b", "DUP:tee"),
        (r"áo sơ mi.*\b(shirt)\b", "DUP:shirt"),
        (r"kính mát.*\b(sunglasses)\b", "DUP:sunglasses"),
        (r"găng tay.*\b(gloves?)\b", "DUP:gloves"),
        (r"thắt lưng.*\b(belt)\b", "DUP:belt"),
        (r"túi.*\b(bag|tote)\b", "DUP:bag"),
        (r"kẹp tóc.*\b(claw|clip)\b", "DUP:claw"),
    )
    for pat, lbl in checks:
        if re.search(pat, low):
            reasons.append(lbl)
    if re.search(r"KOMA\s+[a-z]", name):
        reasons.append("LOWER_MODEL")
    if len(name) > 120:
        reasons.append(f"TOO_LONG:{len(name)}")
    return reasons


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


async def _run_db(mode: str) -> int:
    import asyncpg

    db_url = _load_database_url()
    conn = await asyncpg.connect(db_url, statement_cache_size=0)
    try:
        rows = await conn.fetch(
            "SELECT id, name, slug FROM public.products ORDER BY created_at ASC"
        )
        total = len(rows)

        if mode == "check":
            defects = [(r["slug"], r["name"], lint_product_name(r["name"])) for r in rows]
            defects = [d for d in defects if d[2]]
            print(f"[PIM CHECK] Total={total} | Defects={len(defects)}")
            for slug, name, reasons in defects[:30]:
                print(f"  FAIL {slug}: {name} -> {reasons}")
            return 1 if defects else 0

        updates: list[tuple[str, str, str]] = []
        remaining_defects = 0
        for r in rows:
            old_name = str(r["name"])
            new_name = normalize_product_name(old_name)
            post_issues = lint_product_name(new_name)
            if post_issues:
                remaining_defects += 1
                print(f"  [WARN post-lint] {old_name} -> {new_name} ({post_issues})")
            if new_name != old_name:
                updates.append((new_name, old_name, r["id"]))

        print(
            f"[PIM NORMALIZE] Total={total} | ToUpdate={len(updates)} | "
            f"PostLintDefects={remaining_defects}"
        )
        for new_name, old_name, _ in updates[:25]:
            print(f"  - {old_name}")
            print(f"    => {new_name}")
        if len(updates) > 25:
            print(f"  ... (+{len(updates) - 25} more)")

        if mode == "apply" and updates:
            async with conn.transaction():
                await conn.executemany(
                    "UPDATE public.products SET name = $1 WHERE id = $2",
                    [(new_name, pid) for new_name, _, pid in updates],
                )
            print(f"[PIM APPLY] Updated {len(updates)} product names successfully.")
        return 1 if remaining_defects else 0
    finally:
        await conn.close()


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="KOMA STUDIO PIM Product Name Normalizer")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dry-run", action="store_true", help="Preview updates without writing")
    group.add_argument("--apply", action="store_true", help="Apply normalized names to Postgres")
    group.add_argument(
        "--check", action="store_true", help="Lint DB product names and exit 1 on defects"
    )
    args = parser.parse_args()
    mode = "dry-run" if args.dry_run else ("apply" if args.apply else "check")
    return asyncio.run(_run_db(mode))


if __name__ == "__main__":
    raise SystemExit(main())
