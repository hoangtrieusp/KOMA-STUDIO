import asyncio
import gc
import logging
from pathlib import Path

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


class ModelRegistry:
    def __init__(self, artifacts_dir: Path, max_rss_mb: float = 380.0) -> None:
        self.artifacts_dir = artifacts_dir
        self.max_rss_mb = max_rss_mb
        self._lock = asyncio.Lock()
        self.status: dict[str, str] = {k: "missing" for k in _EXPECTED_FILES}

    @property
    def models_loaded(self) -> bool:
        return all(v == "loaded" for v in self.status.values())

    async def try_load_all(self) -> dict[str, str]:
        async with self._lock:
            gc.collect()
            for key, rel_path in _EXPECTED_FILES.items():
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
                else:
                    self.status[key] = "ready_file_present"
            return dict(self.status)
