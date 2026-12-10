import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTRACTS_DIR = ROOT / "packages" / "contracts"
OPENAPI_PATH = CONTRACTS_DIR / "openapi.json"
MANIFEST_PATH = CONTRACTS_DIR / "artifacts_manifest.json"
NPM_CMD = "npm.cmd" if sys.platform == "win32" else "npm"


def _export_openapi_dict() -> dict:
    os.environ["KOMA_OPENAPI_EXPORT"] = "1"
    sys.path.insert(0, str(ROOT / "apps" / "api"))
    from app.main import create_app

    app = create_app(enable_lifespan=False)
    return app.openapi()


def _dump_json(data: dict) -> str:
    return json.dumps(data, sort_keys=True, indent=2, ensure_ascii=False) + "\n"


def _run(cmd: list[str], cwd: Path = ROOT) -> None:
    res = subprocess.run(cmd, cwd=cwd, check=False)
    if res.returncode != 0:
        raise SystemExit(res.returncode)


def generate() -> None:
    schema_text = _dump_json(_export_openapi_dict())
    with open(OPENAPI_PATH, "w", encoding="utf-8", newline="\n") as f:
        f.write(schema_text)
    _run(
        [
            NPM_CMD,
            "--workspace=packages/contracts",
            "exec",
            "--",
            "openapi-typescript",
            "openapi.json",
            "-o",
            "src/api-types.ts",
            "--alphabetize",
            "--enum-values",
        ]
    )
    print("CONTRACTS_GENERATED_OK")


def check() -> None:
    from koma_contracts import ArtifactsManifest

    if not OPENAPI_PATH.exists():
        raise SystemExit("Missing packages/contracts/openapi.json. Run generate first.")
    expected = _dump_json(_export_openapi_dict())
    with tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", newline="\n", delete=False, suffix=".json"
    ) as tmp:
        tmp.write(expected)
        tmp_path = Path(tmp.name)
    try:
        actual = OPENAPI_PATH.read_text(encoding="utf-8")
        if actual != expected:
            raise SystemExit(
                "DRIFT: packages/contracts/openapi.json is out of date. Run contracts.py generate."
            )
    finally:
        tmp_path.unlink(missing_ok=True)

    _run(
        [
            NPM_CMD,
            "--workspace=packages/contracts",
            "exec",
            "--",
            "openapi-typescript",
            "openapi.json",
            "-o",
            "src/api-types.ts",
            "--alphabetize",
            "--enum-values",
            "--check",
        ]
    )
    manifest_raw = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    ArtifactsManifest.model_validate(manifest_raw)
    _run([NPM_CMD, "--workspace=packages/contracts", "run", "typecheck"])
    print("CONTRACTS_CHECK_4_GATES_OK")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "generate":
        generate()
    elif cmd == "check":
        check()
    else:
        raise SystemExit("Usage: python scripts/contracts.py [generate|check]")
