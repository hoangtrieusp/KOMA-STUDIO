import asyncio
import gc
import hashlib
import json
import logging
from pathlib import Path

from koma_contracts import ArtifactsManifest

logger = logging.getLogger(__name__)

_EXPECTED_FILES = {
    "model1_siglip": "models/model1_siglip_int8.onnx",
    "model2_forecast": "models/model2_tweedie.txt",
    "model3_recsys": "models/model3_itemcf.npz",
    "model4_anomaly": "models/model4_isoforest.joblib",
}


def read_rss_mb() -> float | None:
    """Read current process RSS in MiB on Linux containers (Render Free 512 MB guard)."""
    statm = Path("/proc/self/statm")
    if not statm.exists():
        return None
    try:
        parts = statm.read_text(encoding="utf-8").split()
        if len(parts) >= 2:
            return round((int(parts[1]) * 4096) / (1024 * 1024), 2)
    except OSError:
        return None
    return None


def verify_file_sha256(path: Path, expected_sha256: str) -> bool:
    hasher = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest().lower() == expected_sha256.lower()


def _load_manifest(manifest_path: Path | None) -> ArtifactsManifest | None:
    if manifest_path is None or not manifest_path.exists():
        return None
    try:
        raw = json.loads(manifest_path.read_text(encoding="utf-8"))
        return ArtifactsManifest.model_validate(raw)
    except Exception as exc:
        logger.warning("Failed to parse artifacts manifest %s: %s", manifest_path, exc)
        return None


class ModelRegistry:
    def __init__(
        self,
        artifacts_dir: Path,
        max_rss_mb: float = 380.0,
        manifest_path: Path | None = None,
    ) -> None:
        self.artifacts_dir = artifacts_dir
        self.max_rss_mb = max_rss_mb
        self.manifest_path = manifest_path
        self.manifest: ArtifactsManifest | None = _load_manifest(manifest_path)
        self._lock = asyncio.Lock()
        self.status: dict[str, str] = {k: "missing" for k in _EXPECTED_FILES}

    @property
    def models_loaded(self) -> bool:
        return all(v == "loaded" for v in self.status.values())

    async def try_load_all(self) -> dict[str, str]:
        async with self._lock:
            gc.collect()
            manifest_entries = self.manifest.artifacts if self.manifest else {}
            targets: dict[str, tuple[str, str | None]] = {
                k: (rel, None) for k, rel in _EXPECTED_FILES.items()
            }
            for key, entry in manifest_entries.items():
                if entry.kind in ("onnx", "lgbm_txt", "npz", "joblib"):
                    targets[key] = (entry.path, entry.sha256)

            for key, (rel_path, expected_sha) in targets.items():
                rss = read_rss_mb()
                if rss is not None and rss >= self.max_rss_mb:
                    logger.error(
                        "Skipping %s load: RSS %.1f MB >= budget %.1f MB (Render 512 MB guard)",
                        key,
                        rss,
                        self.max_rss_mb,
                    )
                    self.status[key] = "skipped_memory_budget"
                    continue

                target = self.artifacts_dir / rel_path
                if not target.exists():
                    logger.warning("Pre-AI mode: missing artifact %s", target)
                    self.status[key] = "missing"
                elif expected_sha and not verify_file_sha256(target, expected_sha):
                    logger.error("Checksum mismatch for artifact %s", target)
                    self.status[key] = "checksum_mismatch"
                else:
                    self.status[key] = "ready_file_present"
            return dict(self.status)
