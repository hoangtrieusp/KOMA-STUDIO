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


class ModelRegistry:
    def __init__(self, artifacts_dir: Path) -> None:
        self.artifacts_dir = artifacts_dir
        self._lock = asyncio.Lock()
        self.status: dict[str, str] = {k: "missing" for k in _EXPECTED_FILES}

    @property
    def models_loaded(self) -> bool:
        return all(v == "loaded" for v in self.status.values())

    async def try_load_all(self) -> dict[str, str]:
        async with self._lock:
            gc.collect()
            for key, rel_path in _EXPECTED_FILES.items():
                target = self.artifacts_dir / rel_path
                if not target.exists():
                    logger.warning("Pre-AI mode: missing artifact %s", target)
                    self.status[key] = "missing"
                else:
                    self.status[key] = "ready_file_present"
            return dict(self.status)
