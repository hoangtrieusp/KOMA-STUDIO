import argparse
import json
import logging

from scripts.data_pipeline.bulk_loader import bulk_load_supabase, fetch_warehouse_ids
from scripts.data_pipeline.config import INTERIM_DIR, load_env, setup_logging
from scripts.data_pipeline.invariants import run_18_invariants
from scripts.data_pipeline.media_pipeline import build_and_upload_catalog_media
from scripts.data_pipeline.omnichannel_sim import generate_option_c2_tables


def main() -> None:
    logger = setup_logging()
    parser = argparse.ArgumentParser(description="KOMA STUDIO Option C2 Data Pipeline")
    parser.add_argument(
        "stage",
        choices=("all", "media", "generate", "load", "verify"),
        default="all",
        nargs="?",
    )
    parser.add_argument(
        "--no-purge",
        action="store_true",
        help="Skip purging legacy Supabase Storage objects during media stage",
    )
    args = parser.parse_args()
    env = load_env()

    catalog_cache = INTERIM_DIR / "c2_catalog_media.json"
    sampled_tx_path = str(INTERIM_DIR / "hm_sampled_transactions.parquet")

    if args.stage in ("all", "media"):
        media, sampled_tx_path = build_and_upload_catalog_media(env, purge_legacy=not args.no_purge)
    elif catalog_cache.exists():
        media = json.loads(catalog_cache.read_text(encoding="utf-8"))
    else:
        media = []

    if args.stage in ("all", "generate"):
        if not media:
            raise FileNotFoundError(
                f"Missing catalog media cache at {catalog_cache}. Run 'media' stage first."
            )
        wh_ids = fetch_warehouse_ids(env)
        generate_option_c2_tables(env, media, sampled_tx_path, wh_ids)

    if args.stage in ("all", "load"):
        bulk_load_supabase(env)

    if args.stage in ("all", "verify"):
        report = run_18_invariants(env)
        ok = report["passed"] == report["total"] and bool(report["fidelity"]["passed"])
        if not ok:
            logger.error(
                "OPTION_C2_DATA_FAILED invariants=%d/%d fidelity=%s db_mb=%.2f",
                report["passed"],
                report["total"],
                report["fidelity"]["passed"],
                report["db_size_mb"],
            )
            raise SystemExit(1)
        logger.log(
            logging.INFO,
            "OPTION_C2_DATA_READY invariants=%d/%d fidelity=%s db_mb=%.2f",
            report["passed"],
            report["total"],
            report["fidelity"]["passed"],
            report["db_size_mb"],
        )


if __name__ == "__main__":
    main()
