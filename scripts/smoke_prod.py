"""Read-only production/staging smoke check for KOMA STUDIO API and Web.

Usage:
    uv run python scripts/smoke_prod.py \
        --api-url https://koma-api.onrender.com \
        --web-url https://koma-studio.vercel.app
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from typing import Any

EXPECTED_STORES = {"HUB-HCM", "HCM-Q1", "HCM-TD", "HN-CG"}
WEB_ROUTES = (
    "/",
    "/products",
    "/stores",
    "/login",
    "/register",
    "/robots.txt",
    "/sitemap.xml",
    "/wasm/zxing_reader.wasm",
)


def _fetch(url: str, timeout: float = 20.0) -> tuple[int, bytes, str]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "koma-smoke-prod/1.0"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype = resp.headers.get("Content-Type", "")
            return resp.status, resp.read(), ctype
    except urllib.error.HTTPError as exc:
        ctype = exc.headers.get("Content-Type", "") if exc.headers else ""
        return exc.code, exc.read(), ctype


def _record(results: list[tuple[str, bool, str]], name: str, ok: bool, detail: str) -> None:
    results.append((name, ok, detail))
    mark = "PASS" if ok else "FAIL"
    print(f"[{mark}] {name}: {detail}")


def _check_json(url: str, timeout: float) -> tuple[int, dict[str, Any] | list[Any] | None, str]:
    status, body, _ = _fetch(url, timeout=timeout)
    try:
        data = json.loads(body.decode("utf-8"))
        return status, data, ""
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        return status, None, f"invalid JSON: {exc}"


def run_smoke(api_url: str, web_url: str, timeout: float, max_rss_mb: float) -> int:
    api_base = api_url.rstrip("/")
    web_base = web_url.rstrip("/")
    results: list[tuple[str, bool, str]] = []

    # 1. API /healthz
    try:
        status, data, err = _check_json(f"{api_base}/healthz", timeout)
        if status == 200 and isinstance(data, dict):
            raw_rss = data.get("rss_mb")
            if raw_rss is None:
                ok = data.get("status") == "ok"
                _record(results, "API /healthz", ok, f"status={data.get('status')} rss_mb=n/a")
            else:
                rss = float(raw_rss)
                ok = data.get("status") == "ok" and rss < max_rss_mb
                _record(
                    results, "API /healthz", ok, f"status={data.get('status')} rss_mb={rss:.1f}"
                )
        else:
            _record(results, "API /healthz", False, f"HTTP {status} {err}".strip())
    except Exception as exc:
        _record(results, "API /healthz", False, str(exc))

    # 2. API /readyz
    try:
        status, data, err = _check_json(f"{api_base}/readyz", timeout)
        if isinstance(data, dict):
            db_ok = bool(data.get("db_connected"))
            schema_ok = bool(data.get("schema_ready"))
            ok = status == 200 and db_ok and schema_ok
            _record(
                results,
                "API /readyz",
                ok,
                f"HTTP {status} db={db_ok} schema={schema_ok} models={data.get('models_loaded')}",
            )
        else:
            _record(results, "API /readyz", False, f"HTTP {status} {err}".strip())
    except Exception as exc:
        _record(results, "API /readyz", False, str(exc))

    # 3. Web BFF -> Catalog stores
    try:
        stores_url = f"{web_base}/api/backend/api/v1/catalog/stores"
        status, data, err = _check_json(stores_url, timeout)
        if status == 200 and isinstance(data, (dict, list)):
            items = data.get("items", []) if isinstance(data, dict) else data
            codes = {str(it.get("code")) for it in items if isinstance(it, dict)}
            missing = sorted(EXPECTED_STORES - codes)
            ok = not missing
            detail = f"found {sorted(codes)}" if ok else f"missing {missing} (got {sorted(codes)})"
            _record(results, "Web BFF /catalog/stores", ok, detail)
        else:
            _record(results, "Web BFF /catalog/stores", False, f"HTTP {status} {err}".strip())
    except Exception as exc:
        _record(results, "Web BFF /catalog/stores", False, str(exc))

    # 4. Web routes & WASM asset
    for route in WEB_ROUTES:
        try:
            status, body, ctype = _fetch(f"{web_base}{route}", timeout=timeout)
            ok = status == 200 and len(body) > 0
            detail = f"HTTP {status}, {len(body)} bytes, {ctype.split(';')[0]}"
            _record(results, f"Web {route}", ok, detail)
        except Exception as exc:
            _record(results, f"Web {route}", False, str(exc))

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\nSMOKE_SUMMARY: {passed}/{total} passed")
    return 0 if passed == total else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="KOMA STUDIO production smoke check")
    parser.add_argument("--api-url", required=True, help="Base URL of Render/local API")
    parser.add_argument("--web-url", required=True, help="Base URL of Vercel/local Web")
    parser.add_argument("--timeout", type=float, default=20.0, help="HTTP timeout in seconds")
    parser.add_argument(
        "--max-rss-mb", type=float, default=380.0, help="Max allowed API RSS memory (MB)"
    )
    args = parser.parse_args()
    return run_smoke(args.api_url, args.web_url, args.timeout, args.max_rss_mb)


if __name__ == "__main__":
    sys.exit(main())
