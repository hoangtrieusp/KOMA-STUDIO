import argparse
import json
import logging

from scripts.data_pipeline.bulk_loader import bulk_load_supabase, fetch_warehouse_ids
from scripts.data_pipeline.causal_generator import generate_all_tables
from scripts.data_pipeline.config import INTERIM_DIR, load_env, setup_logging
from scripts.data_pipeline.invariants import run_18_invariants
from scripts.data_pipeline.media_pipeline import build_and_upload_catalog_media


def main() -> None:
    logger = setup_logging()
    parser = argparse.ArgumentParser(description="KOMA STUDIO Phase 1 Data Pipeline")
    parser.add_argument(
        "stage",
        choices=("all", "media", "generate", "load", "verify"),
        default="all",
        nargs="?",
    )
    args = parser.parse_args()
    env = load_env()

    catalog_cache = INTERIM_DIR / "selected_114_products.json"
    if args.stage in ("all", "media"):
        media = build_and_upload_catalog_media(env)
    elif catalog_cache.exists():
        media = json.loads(catalog_cache.read_text(encoding="utf-8"))
    else:
        media = []

    if args.stage in ("all", "generate"):
        wh_ids = fetch_warehouse_ids(env)
        generate_all_tables(env, media, wh_ids)

    if args.stage in ("all", "load"):
        bulk_load_supabase(env)

    if args.stage in ("all", "verify"):
        report = run_18_invariants(env)
        logger.log(
            logging.INFO,
            "PHASE1_DATA_READY passed=%d/%d db_mb=%.2f",
            report["passed"],
            report["total"],
            report["db_size_mb"],
        )


if __name__ == "__main__":
    main()
