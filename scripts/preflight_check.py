import hashlib
import json
import os
import sys
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]


def _fp(secret: str | None) -> str:
    if not secret:
        return "MISSING"
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()[:12]


def _resolve(env: dict[str, str | None], key: str) -> str | None:
    return env.get(key) or os.environ.get(key)


def main() -> int:
    scripts_env = dotenv_values(ROOT / "scripts" / ".env")
    api_env = dotenv_values(ROOT / "apps" / "api" / ".env")
    web_env = dotenv_values(ROOT / "apps" / "web" / ".env.local")
    missing: list[str] = []
    for name, env, reqs in (
        (
            "scripts/.env",
            scripts_env,
            (
                "DATABASE_URL_SESSION",
                "SUPABASE_URL",
                "SUPABASE_SERVICE_ROLE_KEY",
                "PII_HMAC_KEY",
                "IP_HMAC_KEY",
            ),
        ),
        (
            "apps/api/.env",
            api_env,
            (
                "DATABASE_URL",
                "SUPABASE_URL",
                "PII_HMAC_KEY",
                "IP_HMAC_KEY",
                "ADMIN_SECRET",
            ),
        ),
        (
            "apps/web/.env.local",
            web_env,
            (
                "NEXT_PUBLIC_API_URL",
                "NEXT_PUBLIC_SUPABASE_URL",
                "NEXT_PUBLIC_STORAGE_BUCKET",
                "INTERNAL_API_BASE_URL",
            ),
        ),
    ):
        for k in reqs:
            v = _resolve(env, k)
            if not v or "replace_with" in v or "replace_me" in v or "<project-ref>" in v:
                missing.append(f"{name}:{k}")
    if missing:
        print("PREFLIGHT_PENDING_ENV:", ", ".join(missing))
        return 1

    for shared_key in ("PII_HMAC_KEY", "IP_HMAC_KEY"):
        fp_scripts = _fp(_resolve(scripts_env, shared_key))
        fp_api = _fp(_resolve(api_env, shared_key))
        if fp_scripts == "MISSING" or fp_scripts != fp_api:
            print(f"ERROR: {shared_key} mismatch between scripts/.env and apps/api/.env")
            return 1

    print("PREFLIGHT_ENV_OK (PII_HMAC_KEY & IP_HMAC_KEY fingerprints matched; web env verified)")

    manifest_path = ROOT / "packages" / "contracts" / "artifacts_manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        raw_entries = manifest.get("artifacts", {})
        entries = list(raw_entries.values()) if isinstance(raw_entries, dict) else list(raw_entries)
        present = sum(
            1
            for item in entries
            if isinstance(item, dict)
            and (ROOT / "local_artifacts" / item.get("path", "")).is_file()
        )
        stage = manifest.get("stage", "UNKNOWN")
        hint = (
            ""
            if present == len(entries)
            else " (run `npm run models:fetch:hf` or `npm run models:fetch:local`)"
        )
        print(
            f"PREFLIGHT_MODELS_STATUS: stage={stage} | local_artifacts={present}/{len(entries)}"
            + hint
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
