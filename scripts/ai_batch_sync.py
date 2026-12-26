#!/usr/bin/env python3
"""KOMA STUDIO SV1 Chặng 3B — Automated AI Batch Sync & Free-Tier Keepalive.

Jobs:
  - m2_forecast : Compute 28-day demand quantiles (q10 <= q50 <= q90), atomic
                  run_id/is_latest swap into public.ai_insights, 30-day pruning,
                  and non-blocking mv_sku_velocity_7d refresh.
  - m5_backfill : Chunked, resumable ABSA backfill from public.product_reviews
                  into public.review_absa_predictions + Empirical Bayes rollup
                  in public.product_aspect_qc_summary.
  - keepalive   : Lightweight Supabase SQL heartbeat + optional HF Space /health ping.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any
from urllib.request import Request, urlopen
from uuid import UUID, uuid4

import asyncpg

# Allow running from repo root without installing apps/api as site-package
_REPO_ROOT = Path(__file__).resolve().parents[1]
_API_ROOT = _REPO_ROOT / "apps" / "api"
if str(_API_ROOT) not in sys.path:
    sys.path.insert(0, str(_API_ROOT))

from app.modules.ai_inference.engines import (  # noqa: E402
    compute_28d_velocity_quantiles,
    get_m5_engine,
    predict_absa_fallback_lexicon,
)
from app.modules.ai_inference.repo import AIInferenceRepo  # noqa: E402

_MV_REFRESH_LOCK_KEY = 43098401
_M1_EMBEDDINGS_PARQUET_PATH = (
    _REPO_ROOT / "local_artifacts" / "models" / "m1_retrieval" / "catalog_embeddings.parquet"
)
_M2_JSON_ARTIFACT_PATH = (
    _API_ROOT / "app" / "modules" / "ai_inference" / "artifacts" / "m2_spu_forecast_28d.json"
)
_M2_PARQUET_PATH = (
    _REPO_ROOT
    / "local_artifacts"
    / "models"
    / "m2_forecast"
    / "forecast_next_28d_20261212_20270108.parquet"
)


def _load_m2_parquet_spu_totals() -> dict[UUID, tuple[int, int, int, float]]:
    """Aggregate 28-day hierarchical SPU quantiles from tracked JSON artifact or local parquet."""
    if _M2_JSON_ARTIFACT_PATH.exists():
        try:
            raw = json.loads(_M2_JSON_ARTIFACT_PATH.read_text(encoding="utf-8"))
            spus = raw.get("spus") if isinstance(raw, dict) else None
            if isinstance(spus, dict) and spus:
                result: dict[UUID, tuple[int, int, int, float]] = {}
                for raw_pid, vals in spus.items():
                    try:
                        pid = UUID(str(raw_pid))
                    except ValueError:
                        continue
                    q10 = max(0, int(vals.get("q10", 0)))
                    q50 = max(q10, int(vals.get("q50", 0)))
                    q90 = max(q50, int(vals.get("q90", 0)))
                    yhat = round(max(0.0, float(vals.get("y_hat_28d", q50))), 2)
                    result[pid] = (q10, q50, q90, yhat)
                if result:
                    return result
        except (OSError, ValueError, TypeError):
            pass

    if not _M2_PARQUET_PATH.exists():
        return {}
    try:
        import pyarrow.parquet as pq
    except ImportError:
        return {}
    table = pq.read_table(
        _M2_PARQUET_PATH,
        columns=["unique_id", "level", "y_hat", "q10", "q50", "q90"],
    )
    sums: dict[UUID, list[float]] = {}
    for row in table.to_pylist():
        if row.get("level") != "SPU":
            continue
        uid_str = str(row.get("unique_id") or "")
        raw_uuid = uid_str.split("::", 1)[1] if "::" in uid_str else uid_str
        try:
            pid = UUID(raw_uuid)
        except ValueError:
            continue
        acc = sums.setdefault(pid, [0.0, 0.0, 0.0, 0.0])
        acc[0] += max(0.0, float(row.get("q10") or 0.0))
        acc[1] += max(0.0, float(row.get("q50") or 0.0))
        acc[2] += max(0.0, float(row.get("q90") or 0.0))
        acc[3] += max(0.0, float(row.get("y_hat") or 0.0))

    result: dict[UUID, tuple[int, int, int, float]] = {}
    for pid, (s_q10, s_q50, s_q90, s_yhat) in sums.items():
        q10 = max(0, int(round(s_q10)))
        q50 = max(q10, int(round(max(s_q50, s_yhat))))
        q90 = max(q50, int(round(s_q90)))
        result[pid] = (q10, q50, q90, round(s_yhat, 2))
    return result


def _resolve_dsn() -> str:
    dsn = (os.environ.get("DATABASE_URL_SESSION") or os.environ.get("DATABASE_URL") or "").strip()
    if not dsn:
        env_path = _API_ROOT / ".env"
        if env_path.exists():
            try:
                from dotenv import load_dotenv

                load_dotenv(env_path)
            except ImportError:
                pass
            dsn = (
                os.environ.get("DATABASE_URL_SESSION") or os.environ.get("DATABASE_URL") or ""
            ).strip()
    if not dsn:
        raise RuntimeError("Missing DATABASE_URL_SESSION or DATABASE_URL environment variable")
    return dsn


async def run_m2_forecast_batch(
    conn: asyncpg.Connection,
    *,
    model_version: str | None = None,
    dry_run: bool = False,
) -> dict[str, int | str]:
    rows = await conn.fetch(
        """
        SELECT
            p.id AS product_id,
            COALESCE(SUM(v.units_sold_7d), 0)::int AS units_sold_7d
        FROM public.products p
        LEFT JOIN public.product_variants pv ON pv.product_id = p.id
        LEFT JOIN public.mv_sku_velocity_7d v ON v.variant_id = pv.id
        WHERE p.is_active = TRUE
        GROUP BY p.id
        ORDER BY p.id
        """
    )

    parquet_totals = _load_m2_parquet_spu_totals()
    effective_version = model_version or (
        "m2_forecast:v1.0.0" if parquet_totals else "m2_velocity_batch_v1"
    )

    run_id = uuid4()
    records: list[tuple[UUID, float, str, str]] = []
    parquet_hits = 0
    for r in rows:
        pid = r["product_id"]
        units_7d = int(r["units_sold_7d"])
        if pid in parquet_totals:
            pq10, pq50, pq90, y_hat_28d = parquet_totals[pid]
            parquet_hits += 1
            method = "m2_hierarchical_lgbm_krr_28d_parquet"
            q10, q50, q90 = pq10, pq50, pq90
            if units_7d > 0:
                vq10, vq50, vq90 = compute_28d_velocity_quantiles(units_7d)
                if vq50 > pq50:
                    q50 = max(0, int(round(0.6 * vq50 + 0.4 * pq50)))
                    q10 = min(q50, max(0, int(round(0.6 * vq10 + 0.4 * pq10))))
                    q90 = max(q50, int(round(0.6 * vq90 + 0.4 * pq90)))
                    method = "m2_hierarchical_lgbm_krr_blended_live_7d"
            payload = json.dumps(
                {
                    "q10": q10,
                    "q50": q50,
                    "q90": q90,
                    "y_hat_28d": y_hat_28d,
                    "horizon_days": 28,
                    "units_sold_7d": units_7d,
                },
                ensure_ascii=False,
            )
            explanation = json.dumps(
                {
                    "method": method,
                    "source_artifact": (
                        _M2_JSON_ARTIFACT_PATH.name
                        if _M2_JSON_ARTIFACT_PATH.exists()
                        else _M2_PARQUET_PATH.name
                    ),
                    "units_sold_7d": units_7d,
                },
                ensure_ascii=False,
            )
        else:
            q10, q50, q90 = compute_28d_velocity_quantiles(units_7d)
            payload = json.dumps(
                {"q10": q10, "q50": q50, "q90": q90, "horizon_days": 28, "units_sold_7d": units_7d},
                ensure_ascii=False,
            )
            explanation = json.dumps(
                {"method": "batch_velocity_28d_quantile", "units_sold_7d": units_7d},
                ensure_ascii=False,
            )
        records.append((pid, float(q50), payload, explanation))

    if dry_run:
        return {
            "job": "m2_forecast",
            "run_id": str(run_id),
            "model_version": effective_version,
            "parquet_hits": parquet_hits,
            "staged_rows": len(records),
        }

    async with conn.transaction():
        prev_count = int(
            await conn.fetchval(
                """
                SELECT COUNT(*)::int
                FROM public.ai_insights
                WHERE insight_type = 'm2_forecast' AND is_latest = TRUE
                """
            )
            or 0
        )

        if len(records) == 0 or (prev_count > 0 and len(records) < int(prev_count * 0.8)):
            raise RuntimeError(f"M2 row-count gate failed: new={len(records)}, prev={prev_count}")

        await conn.executemany(
            """
            INSERT INTO public.ai_insights (
                insight_type,
                target_id,
                run_id,
                is_latest,
                score,
                model_version,
                scored_at,
                payload,
                explanation_json
            )
            VALUES ('m2_forecast', $1, $2, FALSE, $3, $4, NOW(), $5::jsonb, $6::jsonb)
            """,
            [
                (pid, run_id, score, effective_version, payload, expl)
                for pid, score, payload, expl in records
            ],
        )

        await conn.execute(
            """
            UPDATE public.ai_insights
            SET is_latest = FALSE
            WHERE insight_type = 'm2_forecast'
              AND is_latest = TRUE
              AND run_id <> $1
            """,
            run_id,
        )
        await conn.execute(
            """
            UPDATE public.ai_insights
            SET is_latest = TRUE
            WHERE insight_type = 'm2_forecast'
              AND run_id = $1
            """,
            run_id,
        )

    # Retention pruning outside swap transaction to protect Supabase 500 MB free quota
    await conn.execute(
        """
        DELETE FROM public.ai_insights
        WHERE insight_type = 'm2_forecast'
          AND is_latest = FALSE
          AND created_at < NOW() - INTERVAL '30 days'
        """
    )

    # Non-blocking MV refresh guarded by advisory lock
    locked = bool(await conn.fetchval("SELECT pg_try_advisory_lock($1)", _MV_REFRESH_LOCK_KEY))
    if locked:
        try:
            try:
                await conn.execute(
                    "REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_sku_velocity_7d"
                )
            except asyncpg.PostgresError:
                await conn.execute("REFRESH MATERIALIZED VIEW public.mv_sku_velocity_7d")
        finally:
            await conn.execute("SELECT pg_advisory_unlock($1)", _MV_REFRESH_LOCK_KEY)

    return {
        "job": "m2_forecast",
        "run_id": str(run_id),
        "model_version": effective_version,
        "parquet_hits": parquet_hits,
        "written_rows": len(records),
    }


async def run_m5_absa_backfill(
    conn: asyncpg.Connection,
    *,
    model_version: str | None = None,
    batch_size: int = 200,
    dry_run: bool = False,
) -> dict[str, int | str]:
    m5_engine = get_m5_engine()
    effective_version = model_version or (
        m5_engine.model_version if m5_engine is not None else "m5_lexicon_fallback_v1"
    )
    pending = await conn.fetch(
        """
        SELECT r.id AS review_id, r.product_id, COALESCE(r.comment, '') AS comment
        FROM public.product_reviews r
        LEFT JOIN public.review_absa_predictions p
          ON p.review_id = r.id AND p.model_version = $1
        WHERE p.review_id IS NULL
          AND LENGTH(TRIM(COALESCE(r.comment, ''))) > 0
        ORDER BY r.id
        LIMIT $2
        """,
        effective_version,
        batch_size,
    )

    if dry_run:
        return {
            "job": "m5_backfill",
            "model_version": effective_version,
            "pending_batch": len(pending),
        }

    processed = 0
    for row in pending:
        comment_text = str(row["comment"])
        if m5_engine is not None:
            aspects, has_uncertainty = m5_engine.predict(comment_text)
        else:
            aspects, has_uncertainty = predict_absa_fallback_lexicon(comment_text)
        class_ids = {str(a.aspect): a.class_id for a in aspects}
        calibrated_probs = {
            str(a.aspect): {str(k): v for k, v in a.polarity_probs.items()} for a in aspects
        }
        evidence_spans = {
            str(a.aspect): [{str(k): v for k, v in r.model_dump().items()} for r in a.rationales]
            for a in aspects
            if a.rationales
        }
        async with conn.transaction():
            repo = AIInferenceRepo(conn)
            await repo.upsert_absa_and_recompute_qc(
                review_id=row["review_id"],
                product_id=row["product_id"],
                model_version=effective_version,
                class_ids=class_ids,
                calibrated_probs=calibrated_probs,
                evidence_spans=evidence_spans,
                has_uncertainty=has_uncertainty,
            )
        processed += 1

    return {
        "job": "m5_backfill",
        "model_version": effective_version,
        "processed_reviews": processed,
    }


def _load_m1_product_embeddings(
    parquet_path: Path | None = None,
) -> dict[UUID, list[float]]:
    """Load 768-dim L2-normalized M1 product embeddings from catalog_embeddings.parquet."""
    path = parquet_path or _M1_EMBEDDINGS_PARQUET_PATH
    if not path.exists():
        return {}
    try:
        import math

        import pyarrow.parquet as pq
    except ImportError:
        return {}

    table = pq.read_table(
        path,
        columns=["product_id", "is_primary", "emb_wise50_hflip"],
    )
    by_product: dict[UUID, tuple[list[list[float]], list[list[float]]]] = {}
    for row in table.to_pylist():
        raw_pid = row.get("product_id")
        raw_vec = row.get("emb_wise50_hflip")
        if not raw_pid or not isinstance(raw_vec, list) or len(raw_vec) != 768:
            continue
        try:
            pid = UUID(str(raw_pid))
        except ValueError:
            continue
        vec = [float(x) for x in raw_vec]
        primaries, others = by_product.setdefault(pid, ([], []))
        if row.get("is_primary"):
            primaries.append(vec)
        else:
            others.append(vec)

    result: dict[UUID, list[float]] = {}
    for pid, (primaries, others) in by_product.items():
        chosen = primaries if primaries else others
        if not chosen:
            continue
        n = float(len(chosen))
        avg = [sum(v[i] for v in chosen) / n for i in range(768)]
        norm = math.sqrt(sum(x * x for x in avg))
        if norm <= 1e-12:
            continue
        result[pid] = [x / norm for x in avg]
    return result


async def run_m1_embeddings_sync(
    conn: asyncpg.Connection,
    *,
    parquet_path: Path | None = None,
    dry_run: bool = False,
) -> dict[str, int | str]:
    embeddings = _load_m1_product_embeddings(parquet_path=parquet_path)
    if not embeddings:
        raise RuntimeError(
            f"No M1 product embeddings found at {parquet_path or _M1_EMBEDDINGS_PARQUET_PATH}"
        )

    if dry_run:
        return {
            "job": "m1_embeddings",
            "model_version": "wise_ft_a50_hflip_768",
            "staged_products": len(embeddings),
        }

    records: list[tuple[UUID, str]] = [
        (pid, "[" + ",".join(f"{x:.6f}" for x in vec) + "]") for pid, vec in embeddings.items()
    ]
    async with conn.transaction():
        await conn.executemany(
            """
            UPDATE public.products
            SET embedding = $2::vector
            WHERE id = $1
            """,
            records,
        )

    return {
        "job": "m1_embeddings",
        "model_version": "wise_ft_a50_hflip_768",
        "updated_products": len(records),
    }


async def run_keepalive(conn: asyncpg.Connection) -> dict[str, Any]:
    db_now = await conn.fetchval("SELECT NOW()::text")
    hf_url = (os.environ.get("HF_SPACE_M1_URL") or "").strip().rstrip("/")
    hf_status: str = "skipped"
    if hf_url:
        req = Request(f"{hf_url}/health", headers={"User-Agent": "koma-keepalive/1.0"})
        try:
            with urlopen(req, timeout=30) as resp:  # noqa: S310
                hf_status = f"http_{resp.status}"
        except Exception as exc:
            hf_status = f"degraded:{type(exc).__name__}"
    return {"job": "keepalive", "db_now": str(db_now), "hf_status": hf_status}


async def _main_async(args: argparse.Namespace) -> None:
    dsn = _resolve_dsn()
    # statement_cache_size=0 prevents DuplicatePreparedStatementError on PgBouncer port 6543
    conn = await asyncpg.connect(dsn, statement_cache_size=0, timeout=20.0)
    try:
        if args.job == "m1_embeddings":
            result = await run_m1_embeddings_sync(conn, dry_run=args.dry_run)
        elif args.job == "m2_forecast":
            result = await run_m2_forecast_batch(conn, dry_run=args.dry_run)
        elif args.job == "m5_backfill":
            result = await run_m5_absa_backfill(
                conn, batch_size=args.batch_size, dry_run=args.dry_run
            )
        else:
            result = await run_keepalive(conn)
        print(json.dumps(result, ensure_ascii=False))
    finally:
        await conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="KOMA STUDIO AI Batch & Keepalive runner")
    parser.add_argument(
        "--job",
        choices=["m1_embeddings", "m2_forecast", "m5_backfill", "keepalive"],
        required=True,
    )
    parser.add_argument("--batch-size", type=int, default=200)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    asyncio.run(_main_async(args))


if __name__ == "__main__":
    main()
