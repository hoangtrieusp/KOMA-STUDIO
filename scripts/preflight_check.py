import hashlib
import os
import sys
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]


def _fp(secret: str | None) -> str:
    if not secret:
        return "MISSING"
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()[:12]


def main() -> int:
    scripts_env = dotenv_values(ROOT / "scripts" / ".env")
    api_env = dotenv_values(ROOT / "apps" / "api" / ".env")
    missing: list[str] = []
    for name, env, reqs in (
        (
            "scripts/.env",
            scripts_env,
            ("DATABASE_URL_SESSION", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "PII_HMAC_KEY"),
        ),
        (
            "apps/api/.env",
            api_env,
            ("DATABASE_URL", "SUPABASE_URL", "PII_HMAC_KEY", "ADMIN_SECRET"),
        ),
    ):
        for k in reqs:
            v = env.get(k) or os.environ.get(k)
            if not v or "replace_with" in v or "replace_me" in v or "<project-ref>" in v:
                missing.append(f"{name}:{k}")
    if missing:
        print("PREFLIGHT_PENDING_ENV:", ", ".join(missing))
        return 1
    if _fp(scripts_env.get("PII_HMAC_KEY")) != _fp(api_env.get("PII_HMAC_KEY")):
        print("ERROR: PII_HMAC_KEY mismatch between scripts/.env and apps/api/.env")
        return 1
    print("PREFLIGHT_ENV_OK (HMAC fingerprint matched)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
