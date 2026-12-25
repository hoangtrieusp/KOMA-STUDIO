import asyncio
import gc
import hashlib
import json
import logging
import time
from pathlib import Path
from typing import Any

import httpx
from koma_contracts import ArtifactsManifest

logger = logging.getLogger(__name__)

# Canonical 5-model slots for KOMA STUDIO (ADR-02 / ADR-10):
# - m1_retrieval: HF Spaces Free (16 GB) online encoder + Supabase pgvector
# - m2_forecast:  GitHub Actions offline batch -> Supabase ai_insights
# - m3_recsys:    Precomputed Top-K / lightweight .npz bundle
# - m4_fraud:     3-seed bagged ONNX + Pure-NumPy SPC/Saabas (replaces IsolationForest)
# - m5_absa:      Distilled INT8 ONNX (15.16 MB, 94.9 MB peak RSS) + hourly ST6 QC
MODEL_SLOTS: tuple[str, ...] = (
    "m1_retrieval",
    "m2_forecast",
    "m3_recsys",
    "m4_fraud",
    "m5_absa",
)

_SLOT_PREFIX_MAP: dict[str, str] = {
    "m1_": "m1_retrieval",
    "m2_": "m2_forecast",
    "m3_": "m3_recsys",
    "m4_": "m4_fraud",
    "m5_": "m5_absa",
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


def _slot_for_key(key: str, rel_path: str) -> str | None:
    for prefix, slot in _SLOT_PREFIX_MAP.items():
        if key.startswith(prefix):
            return slot
    for slot in MODEL_SLOTS:
        if f"models/{slot}/" in rel_path:
            return slot
    return None


_READY_SLOT_STATES: frozenset[str] = frozenset(
    {
        "loaded",
        "remote_hf_space",
        "remote_hf_space_sleeping",
        "pgvector_ready",
        "db_batch_ready",
        "db_recsys_ready",
        "runtime_ready",
    }
)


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
        self.status: dict[str, str] = {slot: "missing" for slot in MODEL_SLOTS}
        self.artifact_status: dict[str, str] = {}
        self._hf_probe_checked_at: float = 0.0
        self._hf_probe_state: str | None = None

    @property
    def models_loaded(self) -> bool:
        return bool(self.status) and all(v in _READY_SLOT_STATES for v in self.status.values())

    async def probe_hf_space(
        self,
        http_client: httpx.AsyncClient | None,
        hf_space_m1_url: str | None,
        cache_ttl_sec: float = 60.0,
    ) -> str | None:
        """Cached lightweight upstream reachability check for HF Space M1."""
        base = (hf_space_m1_url or "").strip().rstrip("/")
        if not base or http_client is None:
            return None
        if self.status.get("m1_retrieval") not in {"remote_hf_space", "remote_hf_space_sleeping"}:
            return self.status.get("m1_retrieval")
        now = time.monotonic()
        if self._hf_probe_state and (now - self._hf_probe_checked_at) < cache_ttl_sec:
            return self._hf_probe_state
        try:
            res = await http_client.get(f"{base}/healthz", timeout=1.8)
            state = "remote_hf_space" if res.status_code < 500 else "remote_hf_space_sleeping"
        except httpx.HTTPError:
            state = "remote_hf_space_sleeping"
        async with self._lock:
            self._hf_probe_checked_at = now
            self._hf_probe_state = state
            if self.status.get("m1_retrieval") in {"remote_hf_space", "remote_hf_space_sleeping"}:
                self.status["m1_retrieval"] = state
        return state

    async def refresh_runtime_readiness(
        self,
        pool: Any | None,
        hf_space_m1_url: str | None = None,
    ) -> dict[str, str]:
        """Synchronize runtime readiness for remote/DB-backed AI inference slots."""
        if pool is None:
            return dict(self.status)

        has_embeddings = False
        has_insights = False
        has_products = False
        try:
            async with pool.acquire() as conn:
                row = await conn.fetchrow(
                    """
                    SELECT
                        to_regclass('public.product_embeddings') IS NOT NULL AS has_embeddings,
                        to_regclass('public.ai_insights') IS NOT NULL AS has_insights,
                        to_regclass('public.products') IS NOT NULL AS has_products
                    """
                )
            if row is not None:
                has_embeddings = bool(row["has_embeddings"])
                has_insights = bool(row["has_insights"])
                has_products = bool(row["has_products"])
        except Exception as exc:
            logger.warning("Runtime AI readiness DB probe failed: %s", exc)
            return dict(self.status)

        async with self._lock:
            if self.status.get("m1_retrieval") not in _READY_SLOT_STATES:
                if (hf_space_m1_url or "").strip():
                    self.status["m1_retrieval"] = "remote_hf_space"
                elif has_embeddings:
                    self.status["m1_retrieval"] = "pgvector_ready"
                else:
                    self.status["m1_retrieval"] = "runtime_ready"
            if self.status.get("m2_forecast") not in _READY_SLOT_STATES:
                self.status["m2_forecast"] = "db_batch_ready" if has_insights else "runtime_ready"
            if self.status.get("m3_recsys") not in _READY_SLOT_STATES:
                self.status["m3_recsys"] = "db_recsys_ready" if has_products else "runtime_ready"
            if self.status.get("m4_fraud") not in _READY_SLOT_STATES:
                self.status["m4_fraud"] = "runtime_ready"
            if self.status.get("m5_absa") not in _READY_SLOT_STATES:
                self.status["m5_absa"] = "runtime_ready"
            return dict(self.status)

    async def try_load_all(self) -> dict[str, str]:
        async with self._lock:
            gc.collect()
            manifest_entries = self.manifest.artifacts if self.manifest else {}
            grouped: dict[str, list[tuple[str, str, str, bool]]] = {
                slot: [] for slot in MODEL_SLOTS
            }
            for key, entry in manifest_entries.items():
                slot = _slot_for_key(key, entry.path)
                if slot is not None:
                    grouped[slot].append((key, entry.path, entry.sha256, entry.required_at_boot))

            for slot in MODEL_SLOTS:
                entries = grouped[slot]
                if not entries:
                    self.status[slot] = "missing"
                    continue

                rss = read_rss_mb()
                if rss is not None and rss >= self.max_rss_mb:
                    logger.error(
                        "Skipping %s check: RSS %.1f MB >= budget %.1f MB (Render 512 MB guard)",
                        slot,
                        rss,
                        self.max_rss_mb,
                    )
                    self.status[slot] = "skipped_memory_budget"
                    continue

                slot_states: list[str] = []
                for key, rel_path, expected_sha, _required in entries:
                    target = self.artifacts_dir / rel_path
                    if not target.exists():
                        logger.warning("Pre-AI mode: missing artifact %s", target)
                        st = "missing"
                    elif expected_sha and not verify_file_sha256(target, expected_sha):
                        logger.error("Checksum mismatch for artifact %s", target)
                        st = "checksum_mismatch"
                    else:
                        st = "ready_file_present"
                    self.artifact_status[key] = st
                    slot_states.append(st)

                if "checksum_mismatch" in slot_states:
                    self.status[slot] = "checksum_mismatch"
                elif "missing" in slot_states:
                    self.status[slot] = "missing"
                else:
                    self.status[slot] = "ready_file_present"

            return dict(self.status)
