from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from koma_contracts import ArtifactEntry, ArtifactsManifest

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MANIFEST = ROOT / "packages" / "contracts" / "artifacts_manifest.json"
DEFAULT_ARTIFACTS_DIR = ROOT / "local_artifacts"

ArtifactKind = Literal["parquet", "onnx", "npz", "lgbm_txt", "joblib", "json"]

# (manifest_key, slot, local_sibling_rel, dest_rel_under_local_artifacts,
#  hf_repo, hf_rel, kind, required_at_boot)
ArtifactSpec = tuple[str, str, str, str, str, str, ArtifactKind, bool]

MODEL_ARTIFACT_SPECS: tuple[ArtifactSpec, ...] = (
    # M1: fashion-multimodal-retrieval (HF Space remote encode + pgvector)
    (
        "m1_vision_onnx",
        "m1_retrieval",
        "fashion-multimodal-retrieval/artifacts/onnx/wise_ft_a50_vision_fp32.onnx",
        "models/m1_retrieval/wise_ft_a50_vision_fp32.onnx",
        "Ty-one/fashion-multimodal-retrieval",
        "artifacts/onnx/wise_ft_a50_vision_fp32.onnx",
        "onnx",
        False,
    ),
    (
        "m1_text_onnx",
        "m1_retrieval",
        "fashion-multimodal-retrieval/artifacts/onnx/wise_ft_a50_text_fp32.onnx",
        "models/m1_retrieval/wise_ft_a50_text_fp32.onnx",
        "Ty-one/fashion-multimodal-retrieval",
        "artifacts/onnx/wise_ft_a50_text_fp32.onnx",
        "onnx",
        False,
    ),
    (
        "m1_silhouette_adapter",
        "m1_retrieval",
        "fashion-multimodal-retrieval/artifacts/onnx/silhouette_adapter.onnx",
        "models/m1_retrieval/silhouette_adapter.onnx",
        "Ty-one/fashion-multimodal-retrieval",
        "artifacts/onnx/silhouette_adapter.onnx",
        "onnx",
        False,
    ),
    (
        "m1_catalog_embeddings",
        "m1_retrieval",
        "fashion-multimodal-retrieval/artifacts/catalog_embeddings.parquet",
        "models/m1_retrieval/catalog_embeddings.parquet",
        "Ty-one/fashion-multimodal-retrieval",
        "artifacts/catalog_embeddings.parquet",
        "parquet",
        False,
    ),
    (
        "m1_tokenizer",
        "m1_retrieval",
        "fashion-multimodal-retrieval/artifacts/tokenizer/tokenizer.json",
        "models/m1_retrieval/tokenizer.json",
        "Ty-one/fashion-multimodal-retrieval",
        "artifacts/tokenizer/tokenizer.json",
        "json",
        False,
    ),
    # M2: hierarchical-demand-forecasting (GitHub Actions batch -> Supabase)
    (
        "m2_metadata",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/metadata.json",
        "models/m2_forecast/model_bundle_v1/metadata.json",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/metadata.json",
        "json",
        False,
    ),
    (
        "m2_dual_krr",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/dual_krr.joblib",
        "models/m2_forecast/model_bundle_v1/dual_krr.joblib",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/dual_krr.joblib",
        "joblib",
        False,
    ),
    (
        "m2_macro_point",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/macro_point.txt",
        "models/m2_forecast/model_bundle_v1/macro_point.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/macro_point.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_macro_q10",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/macro_q10.txt",
        "models/m2_forecast/model_bundle_v1/macro_q10.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/macro_q10.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_macro_q50",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/macro_q50.txt",
        "models/m2_forecast/model_bundle_v1/macro_q50.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/macro_q50.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_macro_q90",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/macro_q90.txt",
        "models/m2_forecast/model_bundle_v1/macro_q90.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/macro_q90.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_spu_point",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/spu_point.txt",
        "models/m2_forecast/model_bundle_v1/spu_point.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/spu_point.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_spu_q10",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/spu_q10.txt",
        "models/m2_forecast/model_bundle_v1/spu_q10.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/spu_q10.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_spu_q50",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/spu_q50.txt",
        "models/m2_forecast/model_bundle_v1/spu_q50.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/spu_q50.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_spu_q90",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/model_bundle_v1/spu_q90.txt",
        "models/m2_forecast/model_bundle_v1/spu_q90.txt",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/model_bundle_v1/spu_q90.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m2_forecast_28d",
        "m2_forecast",
        "hierarchical-demand-forecasting/artifacts/forecast_next_28d_20261212_20270108.parquet",
        "models/m2_forecast/forecast_next_28d_20261212_20270108.parquet",
        "Ty-one/hierarchical-demand-forecasting",
        "artifacts/forecast_next_28d_20261212_20270108.parquet",
        "parquet",
        False,
    ),
    # M3: fashion-hybrid-recsys (production_bundle/ - 14 files, 6.55 MB)
    (
        "m3_bundle_manifest",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/bundle_manifest.json",
        "models/m3_recsys/production_bundle/bundle_manifest.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/bundle_manifest.json",
        "json",
        False,
    ),
    (
        "m3_catalog_meta",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/catalog_meta.json",
        "models/m3_recsys/production_bundle/catalog_meta.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/catalog_meta.json",
        "json",
        False,
    ),
    (
        "m3_catalog_pit_state",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/catalog_pit_state.npz",
        "models/m3_recsys/production_bundle/catalog_pit_state.npz",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/catalog_pit_state.npz",
        "npz",
        False,
    ),
    (
        "m3_model1_sim_matrices",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/model1_sim_matrices.npz",
        "models/m3_recsys/production_bundle/model1_sim_matrices.npz",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/model1_sim_matrices.npz",
        "npz",
        False,
    ),
    (
        "m3_model2_live_forecast",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/model2_live_forecast.npz",
        "models/m3_recsys/production_bundle/model2_live_forecast.npz",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/model2_live_forecast.npz",
        "npz",
        False,
    ),
    (
        "m3_stage1_matrices",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stage1_matrices.npz",
        "models/m3_recsys/production_bundle/stage1_matrices.npz",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stage1_matrices.npz",
        "npz",
        False,
    ),
    (
        "m3_stage1_params",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stage1_params.json",
        "models/m3_recsys/production_bundle/stage1_params.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stage1_params.json",
        "json",
        False,
    ),
    (
        "m3_stage2_champion_meta",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stage2_champion/champion_meta.json",
        "models/m3_recsys/production_bundle/stage2_champion/champion_meta.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stage2_champion/champion_meta.json",
        "json",
        False,
    ),
    (
        "m3_stage2_cold_gate",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stage2_champion/cold_gate.json",
        "models/m3_recsys/production_bundle/stage2_champion/cold_gate.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stage2_champion/cold_gate.json",
        "json",
        False,
    ),
    (
        "m3_stage2_lgbm_meta",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stage2_champion/comp_0_LGBM_DiscoveryWeighted/lgbm_meta.json",
        "models/m3_recsys/production_bundle/stage2_champion/comp_0_LGBM_DiscoveryWeighted/lgbm_meta.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stage2_champion/comp_0_LGBM_DiscoveryWeighted/lgbm_meta.json",
        "json",
        False,
    ),
    (
        "m3_stage2_lgbm_model",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stage2_champion/comp_0_LGBM_DiscoveryWeighted/lgbm_model.txt",
        "models/m3_recsys/production_bundle/stage2_champion/comp_0_LGBM_DiscoveryWeighted/lgbm_model.txt",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stage2_champion/comp_0_LGBM_DiscoveryWeighted/lgbm_model.txt",
        "lgbm_txt",
        False,
    ),
    (
        "m3_stage3_config",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stage3_config.json",
        "models/m3_recsys/production_bundle/stage3_config.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stage3_config.json",
        "json",
        False,
    ),
    (
        "m3_stock_sar_meta",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stock_sar_meta.json",
        "models/m3_recsys/production_bundle/stock_sar_meta.json",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stock_sar_meta.json",
        "json",
        False,
    ),
    (
        "m3_stock_sar_snapshot",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/stock_sar_snapshot.npz",
        "models/m3_recsys/production_bundle/stock_sar_snapshot.npz",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/stock_sar_snapshot.npz",
        "npz",
        False,
    ),
    (
        "m3_user_history_snapshot",
        "m3_recsys",
        "fashion-hybrid-recsys/artifacts/production_bundle/user_history_snapshot.npz",
        "models/m3_recsys/production_bundle/user_history_snapshot.npz",
        "Ty-one/fashion-hybrid-recsys",
        "artifacts/production_bundle/user_history_snapshot.npz",
        "npz",
        False,
    ),
    # M4: fashion-fraud-anomaly-detection (3-seed bagged ONNX + OOD + Saabas XAI)
    (
        "m4_bundle_metadata",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/bundle_metadata.json",
        "models/m4_fraud/prod_bundle/bundle_metadata.json",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/bundle_metadata.json",
        "json",
        True,
    ),
    (
        "m4_cohort_baselines",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/cohort_baselines.json",
        "models/m4_fraud/prod_bundle/cohort_baselines.json",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/cohort_baselines.json",
        "json",
        True,
    ),
    (
        "m4_cod_seed42",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/cod_refusal_ring_seed42.onnx",
        "models/m4_fraud/prod_bundle/onnx/cod_refusal_ring_seed42.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/cod_refusal_ring_seed42.onnx",
        "onnx",
        True,
    ),
    (
        "m4_cod_seed1024",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/cod_refusal_ring_seed1024.onnx",
        "models/m4_fraud/prod_bundle/onnx/cod_refusal_ring_seed1024.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/cod_refusal_ring_seed1024.onnx",
        "onnx",
        True,
    ),
    (
        "m4_cod_seed2026",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/cod_refusal_ring_seed2026.onnx",
        "models/m4_fraud/prod_bundle/onnx/cod_refusal_ring_seed2026.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/cod_refusal_ring_seed2026.onnx",
        "onnx",
        True,
    ),
    (
        "m4_pos_seed42",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/contextual_pos_discount_seed42.onnx",
        "models/m4_fraud/prod_bundle/onnx/contextual_pos_discount_seed42.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/contextual_pos_discount_seed42.onnx",
        "onnx",
        True,
    ),
    (
        "m4_pos_seed1024",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/contextual_pos_discount_seed1024.onnx",
        "models/m4_fraud/prod_bundle/onnx/contextual_pos_discount_seed1024.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/contextual_pos_discount_seed1024.onnx",
        "onnx",
        True,
    ),
    (
        "m4_pos_seed2026",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/contextual_pos_discount_seed2026.onnx",
        "models/m4_fraud/prod_bundle/onnx/contextual_pos_discount_seed2026.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/contextual_pos_discount_seed2026.onnx",
        "onnx",
        True,
    ),
    (
        "m4_vch_seed42",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/voucher_splitting_race_seed42.onnx",
        "models/m4_fraud/prod_bundle/onnx/voucher_splitting_race_seed42.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/voucher_splitting_race_seed42.onnx",
        "onnx",
        True,
    ),
    (
        "m4_vch_seed1024",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/voucher_splitting_race_seed1024.onnx",
        "models/m4_fraud/prod_bundle/onnx/voucher_splitting_race_seed1024.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/voucher_splitting_race_seed1024.onnx",
        "onnx",
        True,
    ),
    (
        "m4_vch_seed2026",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/onnx/voucher_splitting_race_seed2026.onnx",
        "models/m4_fraud/prod_bundle/onnx/voucher_splitting_race_seed2026.onnx",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/onnx/voucher_splitting_race_seed2026.onnx",
        "onnx",
        True,
    ),
    (
        "m4_ood_pos",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/ood/ood_pos.npz",
        "models/m4_fraud/prod_bundle/ood/ood_pos.npz",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/ood/ood_pos.npz",
        "npz",
        True,
    ),
    (
        "m4_ood_web",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/ood/ood_web.npz",
        "models/m4_fraud/prod_bundle/ood/ood_web.npz",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/ood/ood_web.npz",
        "npz",
        True,
    ),
    (
        "m4_xai_cod",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/xai/cod_refusal_ring_saabas.npz",
        "models/m4_fraud/prod_bundle/xai/cod_refusal_ring_saabas.npz",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/xai/cod_refusal_ring_saabas.npz",
        "npz",
        True,
    ),
    (
        "m4_xai_pos",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/xai/contextual_pos_discount_saabas.npz",
        "models/m4_fraud/prod_bundle/xai/contextual_pos_discount_saabas.npz",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/xai/contextual_pos_discount_saabas.npz",
        "npz",
        True,
    ),
    (
        "m4_xai_vch",
        "m4_fraud",
        "fashion-fraud-anomaly-detection/artifacts/prod_bundle/xai/voucher_splitting_race_saabas.npz",
        "models/m4_fraud/prod_bundle/xai/voucher_splitting_race_saabas.npz",
        "Ty-one/fashion-fraud-anomaly-detection",
        "artifacts/prod_bundle/xai/voucher_splitting_race_saabas.npz",
        "npz",
        True,
    ),
    # M5: fashion-review-absa (distilled INT8 ONNX, 15.16 MB, 94.9 MB peak RSS)
    (
        "m5_absa_onnx_int8",
        "m5_absa",
        "fashion-review-absa/artifacts/serving/fashion_absa_distilled_int8.onnx",
        "models/m5_absa/fashion_absa_distilled_int8.onnx",
        "Ty-one/fashion-review-absa",
        "fashion_absa_distilled_int8.onnx",
        "onnx",
        True,
    ),
    (
        "m5_tokenizer",
        "m5_absa",
        "fashion-review-absa/artifacts/serving/tokenizer.json",
        "models/m5_absa/tokenizer.json",
        "Ty-one/fashion-review-absa",
        "tokenizer.json",
        "json",
        True,
    ),
    (
        "m5_tokenizer_config",
        "m5_absa",
        "fashion-review-absa/artifacts/serving/tokenizer_config.json",
        "models/m5_absa/tokenizer_config.json",
        "Ty-one/fashion-review-absa",
        "tokenizer_config.json",
        "json",
        True,
    ),
    (
        "m5_calibration",
        "m5_absa",
        "fashion-review-absa/artifacts/serving/calibration.json",
        "models/m5_absa/calibration.json",
        "Ty-one/fashion-review-absa",
        "calibration.json",
        "json",
        True,
    ),
    (
        "m5_vocab_prune_map",
        "m5_absa",
        "fashion-review-absa/artifacts/serving/vocab_prune_map.json",
        "models/m5_absa/vocab_prune_map.json",
        "Ty-one/fashion-review-absa",
        "vocab_prune_map.json",
        "json",
        True,
    ),
)

_SLOT_ALIASES = {
    "m1": "m1_retrieval",
    "m1_retrieval": "m1_retrieval",
    "m2": "m2_forecast",
    "m2_forecast": "m2_forecast",
    "m3": "m3_recsys",
    "m3_recsys": "m3_recsys",
    "m4": "m4_fraud",
    "m4_fraud": "m4_fraud",
    "m5": "m5_absa",
    "m5_absa": "m5_absa",
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _safe_dest(base: Path, rel: str) -> Path:
    dest = (base / rel).resolve()
    base_resolved = base.resolve()
    if base_resolved not in dest.parents and dest != base_resolved:
        raise ValueError(f"Unsafe artifact destination path: {rel}")
    return dest


def _hf_resolve_url(repo_id: str, rel_path: str) -> str:
    return f"https://huggingface.co/{repo_id}/resolve/main/{rel_path}"


def _select_specs(slots: list[str] | None) -> tuple[ArtifactSpec, ...]:
    if not slots:
        return MODEL_ARTIFACT_SPECS
    wanted = {_SLOT_ALIASES.get(s.lower(), s.lower()) for s in slots}
    return tuple(spec for spec in MODEL_ARTIFACT_SPECS if spec[1] in wanted)


def sync_from_local(
    local_root: Path,
    artifacts_dir: Path,
    manifest_path: Path,
    *,
    slots: list[str] | None = None,
    update_manifest: bool = False,
) -> int:
    specs = _select_specs(slots)
    entries: dict[str, ArtifactEntry] = {}
    missing: list[str] = []
    copied = 0
    total_bytes = 0

    for key, slot, src_rel, dest_rel, hf_repo, hf_rel, kind, req_boot in specs:
        src = local_root / src_rel
        if not src.exists():
            missing.append(f"{key} ({src})")
            continue
        dest = _safe_dest(artifacts_dir, dest_rel)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
        digest = sha256_file(dest)
        size = dest.stat().st_size
        total_bytes += size
        copied += 1
        entries[key] = ArtifactEntry(
            kind=kind,
            version="1.0.0",
            path=dest_rel,
            sha256=digest,
            size_bytes=size,
            row_count=0,
            schema_fingerprint=f"{slot}:v1.0.0",
            required_at_boot=req_boot,
            download_url=_hf_resolve_url(hf_repo, hf_rel),
        )

    if missing:
        print(f"LOCAL_SYNC_MISSING ({len(missing)}):")
        for item in missing:
            print(f"  - {item}")
        return 1

    if update_manifest:
        manifest = ArtifactsManifest(
            schema_version="1.0",
            manifest_version="1.0.0-5models",
            stage="AI_READY",
            generated_at=datetime.now(UTC).replace(microsecond=0),
            artifacts=entries,
        )
        manifest_path.write_text(
            json.dumps(
                manifest.model_dump(mode="json"),
                sort_keys=True,
                indent=2,
                ensure_ascii=False,
            )
            + "\n",
            encoding="utf-8",
            newline="\n",
        )
        print(f"MANIFEST_UPDATED: {manifest_path} ({len(entries)} artifacts)")

    mb = total_bytes / 1048576
    print(f"MODELS_LOCAL_SYNC_OK: {copied} files ({mb:.2f} MB) -> {artifacts_dir / 'models'}")
    return 0


def download_from_hf(
    artifacts_dir: Path,
    manifest_path: Path,
    *,
    slots: list[str] | None = None,
    skip_missing_optional: bool = False,
) -> int:
    manifest = ArtifactsManifest.model_validate(
        json.loads(manifest_path.read_text(encoding="utf-8"))
    )
    wanted_slots = {_SLOT_ALIASES.get(s.lower(), s.lower()) for s in slots} if slots else None
    hf_token = os.environ.get("HF_TOKEN")
    downloaded = 0
    skipped = 0

    for key, entry in manifest.artifacts.items():
        if wanted_slots:
            slot_match = any(f"models/{slot}/" in entry.path for slot in wanted_slots)
            if not slot_match:
                continue
        dest = _safe_dest(artifacts_dir, entry.path)
        if dest.exists() and sha256_file(dest) == entry.sha256:
            skipped += 1
            continue
        if not entry.download_url:
            print(f"ERROR: No download_url for {key}")
            return 1
        dest.parent.mkdir(parents=True, exist_ok=True)
        headers = {"User-Agent": "koma-studio-fetch-models/1.0"}
        if hf_token:
            headers["Authorization"] = f"Bearer {hf_token}"
        req = urllib.request.Request(entry.download_url, headers=headers)
        tmp = dest.with_suffix(dest.suffix + ".part")
        try:
            with urllib.request.urlopen(req, timeout=120) as resp, tmp.open("wb") as out:
                shutil.copyfileobj(resp, out)
        except urllib.error.URLError as exc:
            tmp.unlink(missing_ok=True)
            if (
                skip_missing_optional
                and not entry.required_at_boot
                and isinstance(exc, urllib.error.HTTPError)
                and exc.code == 404
            ):
                print(f"SKIP_OPTIONAL_404: {key} ({entry.download_url})")
                skipped += 1
                continue
            print(f"ERROR downloading {key} from {entry.download_url}: {exc}")
            return 1
        actual_sha = sha256_file(tmp)
        if actual_sha != entry.sha256:
            tmp.unlink(missing_ok=True)
            print(f"CHECKSUM_MISMATCH for {key}: expected {entry.sha256}, got {actual_sha}")
            return 1
        tmp.replace(dest)
        downloaded += 1
        print(f"DOWNLOADED: {key} -> {entry.path}")

    print(f"MODELS_HF_SYNC_OK: downloaded={downloaded}, up_to_date={skipped}")
    return 0


def verify_models(artifacts_dir: Path, manifest_path: Path) -> int:
    manifest = ArtifactsManifest.model_validate(
        json.loads(manifest_path.read_text(encoding="utf-8"))
    )
    if not manifest.artifacts:
        print("MODELS_VERIFY_EMPTY: manifest has 0 artifacts")
        return 1

    missing: list[str] = []
    mismatched: list[str] = []
    verified = 0
    total_bytes = 0

    for key, entry in manifest.artifacts.items():
        target = _safe_dest(artifacts_dir, entry.path)
        if not target.exists():
            missing.append(f"{key} ({entry.path})")
            continue
        actual_sha = sha256_file(target)
        if actual_sha != entry.sha256:
            mismatched.append(f"{key} ({entry.path})")
            continue
        verified += 1
        total_bytes += target.stat().st_size

    if missing or mismatched:
        if missing:
            print(f"MODELS_VERIFY_MISSING ({len(missing)}): {', '.join(missing[:8])}")
        if mismatched:
            print(f"MODELS_VERIFY_MISMATCH ({len(mismatched)}): {', '.join(mismatched[:8])}")
        return 1

    print(
        f"MODELS_VERIFY_OK: {verified}/{len(manifest.artifacts)} artifacts SHA-256 verified "
        f"({total_bytes / 1048576:.2f} MB)"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Sync and verify KOMA STUDIO 5-model AI artifacts (git-ignored)."
    )
    parser.add_argument(
        "--from-local",
        type=Path,
        help="Parent directory containing the 5 sibling model repos (e.g. C:\\D).",
    )
    parser.add_argument(
        "--from-hf",
        action="store_true",
        help="Download artifacts from Hugging Face Hub (Ty-one/*) using artifacts_manifest.json.",
    )
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Verify SHA-256 checksums of all local artifacts against artifacts_manifest.json.",
    )
    parser.add_argument(
        "--update-manifest",
        action="store_true",
        help="Update packages/contracts/artifacts_manifest.json after --from-local sync.",
    )
    parser.add_argument(
        "--models",
        nargs="*",
        help="Optional subset of model slots (m1 m2 m3 m4 m5).",
    )
    parser.add_argument(
        "--skip-missing-optional",
        action="store_true",
        help="Skip non-boot artifacts that return HTTP 404 from Hugging Face Hub.",
    )
    parser.add_argument(
        "--artifacts-dir",
        type=Path,
        default=DEFAULT_ARTIFACTS_DIR,
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST,
    )
    args = parser.parse_args()

    if args.from_local is not None:
        return sync_from_local(
            args.from_local,
            args.artifacts_dir,
            args.manifest,
            slots=args.models,
            update_manifest=args.update_manifest,
        )
    if args.from_hf:
        return download_from_hf(
            args.artifacts_dir,
            args.manifest,
            slots=args.models,
            skip_missing_optional=args.skip_missing_optional,
        )
    if args.verify:
        return verify_models(args.artifacts_dir, args.manifest)

    parser.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
