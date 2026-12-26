"""Pre-defense health check & warm-up script for KOMA STUDIO production.

Zero external dependencies (Python 3.11+ stdlib only). Non-destructive by design:
- M4 fraud checks always send ``persist_alerts=False``
- M5 ABSA checks always send ``persist=False``
- Never creates orders, never triggers Brevo emails, never prints secrets.

Usage:
    python scripts/pre_defense_check.py
    PROD_ADMIN_SECRET=... python scripts/pre_defense_check.py
    python scripts/pre_defense_check.py --json
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import asdict, dataclass
from typing import Any

DEFAULT_WEB_URL = "https://koma-studio-gold.vercel.app"
DEFAULT_API_URL = "https://koma-api-9wbi.onrender.com"
USER_AGENT = "KomaPreDefenseCheck/1.0"

# Minimal valid 1x1 JPEG for non-destructive M1 visual-search warm-up
MINIMAL_JPEG = bytes.fromhex(
    "ffd8ffe000104a46494600010101004800480000ffdb00430003020203020203"
    "03030304030304050805050404050a070706080c0a0c0c0b0a0b0b0d0e12100d"
    "0e110e0b0b1016101113141515150c0f171816141812141514ffc0000b080001"
    "000101011100ffc40014000100000000000000000000000000000009ffc40014"
    "100100000000000000000000000000000000ffda0008010100003f00d2cf20ffd9"
)


@dataclass
class CheckResult:
    group: str
    name: str
    status: str  # PASS | WARN | FAIL | SKIP
    latency_ms: float
    detail: str


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(  # type: ignore[override]
        self,
        req: urllib.request.Request,
        fp: Any,
        code: int,
        msg: str,
        headers: Any,
        newurl: str,
    ) -> urllib.request.Request | None:
        return None


def _http(
    method: str,
    url: str,
    *,
    body: bytes | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 40.0,
    follow_redirects: bool = True,
) -> tuple[int, dict[str, str], bytes, float]:
    hdrs = {"User-Agent": USER_AGENT, **(headers or {})}
    req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    opener = (
        urllib.request.build_opener()
        if follow_redirects
        else urllib.request.build_opener(_NoRedirect)
    )
    t0 = time.perf_counter()
    try:
        with opener.open(req, timeout=timeout) as resp:
            raw = resp.read()
            ms = (time.perf_counter() - t0) * 1000.0
            resp_hdrs = {k.lower(): v for k, v in resp.headers.items()}
            return resp.status, resp_hdrs, raw, ms
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        ms = (time.perf_counter() - t0) * 1000.0
        resp_hdrs = {k.lower(): v for k, v in exc.headers.items()}
        return exc.code, resp_hdrs, raw, ms
    except Exception as exc:
        ms = (time.perf_counter() - t0) * 1000.0
        return -1, {}, str(exc).encode("utf-8", "replace"), ms


def _json_req(
    method: str,
    url: str,
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 40.0,
) -> tuple[int, dict[str, str], Any, float]:
    hdrs = dict(headers or {})
    body: bytes | None = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    st, resp_hdrs, raw, ms = _http(method, url, body=body, headers=hdrs, timeout=timeout)
    text = raw.decode("utf-8", "replace")
    try:
        parsed: Any = json.loads(text)
    except Exception:
        parsed = text[:200]
    return st, resp_hdrs, parsed, ms


def _post_visual(api_url: str, timeout: float = 45.0) -> tuple[int, Any, float]:
    boundary = "----KomaPreDefenseBoundary9a1"
    payload = (
        (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="warmup.jpg"\r\n'
            "Content-Type: image/jpeg\r\n\r\n"
        ).encode()
        + MINIMAL_JPEG
        + f"\r\n--{boundary}--\r\n".encode()
    )
    st, _, raw, ms = _http(
        "POST",
        f"{api_url}/api/v1/ai/visual-search?limit=4&allow_fallback=false",
        body=payload,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        timeout=timeout,
    )
    text = raw.decode("utf-8", "replace")
    try:
        return st, json.loads(text), ms
    except Exception:
        return st, text[:200], ms


def run_checks(
    web_url: str,
    api_url: str,
    *,
    admin_secret: str = "",
    admin_email: str = "",
    admin_password: str = "",
    hf_url: str = "",
    hf_token: str = "",
    skip_visual: bool = False,
) -> list[CheckResult]:
    results: list[CheckResult] = []
    web = web_url.rstrip("/")
    api = api_url.rstrip("/")

    # --- 1. Render API + Supabase DB ---
    st, _, body, ms = _json_req("GET", f"{api}/healthz", timeout=60.0)
    ok = st == 200 and isinstance(body, dict) and body.get("status") == "ok"
    results.append(
        CheckResult(
            "Render",
            "GET /healthz",
            "PASS" if ok else "FAIL",
            ms,
            f"HTTP {st} body={body}",
        )
    )

    st, _, body, ms = _json_req("GET", f"{api}/api/v1/ai/ping", timeout=30.0)
    ok = st == 200 and isinstance(body, dict) and body.get("status") == "operational"
    results.append(
        CheckResult(
            "Render",
            "GET /api/v1/ai/ping",
            "PASS" if ok else "FAIL",
            ms,
            f"HTTP {st} status={body.get('status') if isinstance(body, dict) else body}",
        )
    )

    st, hdrs, body, ms = _json_req("GET", f"{api}/api/v1/catalog/categories")
    cc = hdrs.get("cache-control", "")
    ok = st == 200 and "max-age=" in cc
    results.append(
        CheckResult(
            "Supabase",
            "GET /catalog/categories",
            "PASS" if ok else "FAIL",
            ms,
            f"HTTP {st} cache-control={cc or 'missing'}",
        )
    )

    st, _, body, ms = _json_req("GET", f"{api}/api/v1/catalog/products?q=ao&limit=5")
    sample_pid: str | None = None
    total = -1
    if st == 200 and isinstance(body, dict):
        total = int(body.get("total", -1))
        items = body.get("items") or []
        if items and isinstance(items[0], dict):
            sample_pid = str(items[0].get("id") or "")
    ok = st == 200 and 0 < total < 300 and bool(sample_pid)
    results.append(
        CheckResult(
            "Supabase",
            "GET /catalog/products?q=ao",
            "PASS" if ok else "FAIL",
            ms,
            f"HTTP {st} total={total} sample_pid={sample_pid or 'none'}",
        )
    )

    st, _, _, ms = _json_req("GET", f"{api}/api/v1/catalog/products?sort=best_selling&limit=4")
    results.append(
        CheckResult(
            "Supabase",
            "Warm-up sort=best_selling",
            "PASS" if st == 200 else "FAIL",
            ms,
            f"HTTP {st}",
        )
    )

    # --- 2. Vercel Storefront & Legal/SEO ---
    st, hdrs, raw, ms = _http("GET", f"{web}/", timeout=30.0)
    link_hdr = hdrs.get("link", "")
    font_preloads = re.findall(
        r'<([^>]+\.woff2[^>]*)>;\s*rel=preload;\s*as=["\']?font["\']?',
        link_hdr,
        re.I,
    )
    ok = st == 200 and len(font_preloads) <= 6
    results.append(
        CheckResult(
            "Vercel",
            "GET / (LCP font preloads)",
            "PASS" if ok else "WARN" if st == 200 else "FAIL",
            ms,
            f"HTTP {st} font_preloads={len(font_preloads)} cache={hdrs.get('x-vercel-cache', '-')}",
        )
    )

    st, _, raw, ms = _http("GET", f"{web}/sitemap.xml")
    sm_text = raw.decode("utf-8", "replace")
    ok = (
        st == 200 and "<lastmod>" in sm_text and "/verify" not in sm_text and "/cam-nang" in sm_text
    )
    results.append(
        CheckResult(
            "Vercel",
            "GET /sitemap.xml",
            "PASS" if ok else "FAIL",
            ms,
            (
                f"HTTP {st} has_lastmod={'<lastmod>' in sm_text} "
                f"no_verify={'/verify' not in sm_text} has_cam_nang={'/cam-nang' in sm_text}"
            ),
        )
    )

    for route in ("/terms", "/privacy", "/verify", "/favicon.ico", "/manifest.webmanifest"):
        st, _, _, ms = _http("GET", f"{web}{route}")
        results.append(
            CheckResult(
                "Vercel",
                f"GET {route}",
                "PASS" if st == 200 else "FAIL",
                ms,
                f"HTTP {st}",
            )
        )

    st, _, _, ms = _http(
        "GET",
        f"{web}/products/san-pham-khong-ton-tai-precheck-99999",
        follow_redirects=False,
    )
    results.append(
        CheckResult(
            "Vercel",
            "True HTTP 404 (no Soft-404)",
            "PASS" if st == 404 else "FAIL",
            ms,
            f"HTTP {st}",
        )
    )

    st, hdrs, body, ms = _json_req("GET", f"{web}/api/auth/me")
    xrid = hdrs.get("x-request-id")
    jrid = body.get("request_id") if isinstance(body, dict) else None
    ok = st == 401 and bool(xrid) and xrid == jrid
    results.append(
        CheckResult(
            "Vercel",
            "GET /api/auth/me (request_id)",
            "PASS" if ok else "FAIL",
            ms,
            f"HTTP {st} x-request-id_match={xrid == jrid}",
        )
    )

    # --- 3. M1 Semantic & Visual Search (HF Space CLIP + pgvector) ---
    if hf_url:
        hf_hdr = {"Authorization": f"Bearer {hf_token}"} if hf_token else {}
        st, _, _, ms = _http("GET", f"{hf_url.rstrip('/')}/health", headers=hf_hdr, timeout=45.0)
        results.append(
            CheckResult(
                "AI-M1",
                "HF Space direct /health",
                "PASS" if st == 200 else "WARN",
                ms,
                f"HTTP {st}",
            )
        )

    st, _, body, ms = _json_req(
        "POST",
        f"{api}/api/v1/ai/semantic-search",
        {"query": "áo sơ mi trắng", "limit": 6},
        timeout=45.0,
    )
    mode = body.get("search_mode") if isinstance(body, dict) else None
    degraded = body.get("degraded") if isinstance(body, dict) else None
    cnt = len(body.get("items") or []) if isinstance(body, dict) else 0
    if st == 200 and mode == "vector_pgvector" and not degraded and cnt > 0:
        status_m1 = "PASS"
    elif st == 200 and degraded:
        status_m1 = "WARN"
    else:
        status_m1 = "FAIL"
    results.append(
        CheckResult(
            "AI-M1",
            "M1 semantic-search warm-up",
            status_m1,
            ms,
            f"HTTP {st} mode={mode} degraded={degraded} count={cnt}",
        )
    )

    st, _, body, ms = _json_req(
        "POST",
        f"{api}/api/v1/ai/semantic-search",
        {"query": "xyzzy99999", "limit": 6},
        timeout=30.0,
    )
    cnt_noise = len(body.get("items") or []) if isinstance(body, dict) else -1
    results.append(
        CheckResult(
            "AI-M1",
            "M1 semantic-search noise gate",
            "PASS" if st == 200 and cnt_noise == 0 else "FAIL",
            ms,
            f"HTTP {st} count={cnt_noise}",
        )
    )

    if not skip_visual:
        st, body, ms = _post_visual(api)
        degraded_v = body.get("degraded") if isinstance(body, dict) else None
        results.append(
            CheckResult(
                "AI-M1",
                "M1 visual-search warm-up",
                "PASS" if st == 200 and not degraded_v else "WARN" if st == 200 else "FAIL",
                ms,
                f"HTTP {st} degraded={degraded_v}",
            )
        )

    # --- 4. M3 Recommendations (S1-S4) ---
    m3_targets = [
        ("S1", f"{api}/api/v1/ai/recommendations?surface=S1&limit=8"),
        ("S4", f"{api}/api/v1/ai/recommendations?surface=S4&limit=8"),
    ]
    if sample_pid:
        m3_targets.extend(
            [
                (
                    "S2",
                    f"{api}/api/v1/ai/recommendations?surface=S2&anchor_product_id={sample_pid}&limit=8",
                ),
                (
                    "S3",
                    f"{api}/api/v1/ai/recommendations?surface=S3&anchor_product_id={sample_pid}&limit=8",
                ),
            ]
        )
    for surface, url in m3_targets:
        st, _, body, ms = _json_req("GET", url)
        inf_mode = body.get("inference_mode") if isinstance(body, dict) else None
        deg_r = body.get("degraded_reason") if isinstance(body, dict) else None
        items = body.get("items") or [] if isinstance(body, dict) else []
        ok = st == 200 and deg_r is None and len(items) > 0
        results.append(
            CheckResult(
                "AI-M3",
                f"M3 recommendations {surface}",
                "PASS" if ok else "FAIL",
                ms,
                f"HTTP {st} mode={inf_mode} count={len(items)} degraded={deg_r}",
            )
        )

    # --- 5. M2 Forecast, M4 Fraud, M5 ABSA ---
    if sample_pid:
        st, _, _, ms = _json_req("GET", f"{api}/api/v1/ai/forecast/{sample_pid}")
        results.append(
            CheckResult(
                "AI-M2",
                "M2 forecast fail-closed (no auth)",
                "PASS" if st == 401 else "FAIL",
                ms,
                f"HTTP {st}",
            )
        )
        if admin_email and admin_password:
            st_l, hdrs_l, body_l, ms_l = _json_req(
                "POST",
                f"{api}/api/v1/auth/login",
                {"email": admin_email, "password": admin_password},
            )
            token = body_l.get("access_token") if isinstance(body_l, dict) else None
            cookie = hdrs_l.get("set-cookie", "")
            auth_hdr: dict[str, str] = {}
            if token:
                auth_hdr["Authorization"] = f"Bearer {token}"
            elif cookie:
                auth_hdr["Cookie"] = cookie.split(";", 1)[0]
            if st_l == 200 and auth_hdr:
                st_f, _, body_f, ms_f = _json_req(
                    "GET", f"{api}/api/v1/ai/forecast/{sample_pid}", headers=auth_hdr
                )
                src = body_f.get("source") if isinstance(body_f, dict) else None
                results.append(
                    CheckResult(
                        "AI-M2",
                        "M2 forecast live (admin auth)",
                        "PASS" if st_f == 200 else "FAIL",
                        ms_f,
                        f"HTTP {st_f} source={src}",
                    )
                )
            else:
                results.append(
                    CheckResult(
                        "AI-M2",
                        "M2 forecast live (admin auth)",
                        "FAIL",
                        ms_l,
                        f"Admin login failed HTTP {st_l}",
                    )
                )
        else:
            results.append(
                CheckResult(
                    "AI-M2",
                    "M2 forecast live (admin auth)",
                    "SKIP",
                    0.0,
                    "Set PROD_ADMIN_EMAIL & PROD_ADMIN_PASSWORD to test live",
                )
            )

    m4_payload = {
        "entity_type": "order",
        "entity_id": str(uuid.uuid4()),
        "channel": "WEB",
        "subtotal_vnd": 650000,
        "shipping_fee_vnd": 30000,
        "discount_amount_vnd": 0,
        "persist_alerts": False,
    }
    st, _, _, ms = _json_req("POST", f"{api}/api/v1/ai/fraud/score", m4_payload)
    results.append(
        CheckResult(
            "AI-M4",
            "M4 fraud/score fail-closed",
            "PASS" if st == 401 else "FAIL",
            ms,
            f"HTTP {st}",
        )
    )
    if admin_secret:
        st, _, body, ms = _json_req(
            "POST",
            f"{api}/api/v1/ai/fraud/score",
            m4_payload,
            headers={"X-Admin-Secret": admin_secret},
        )
        results.append(
            CheckResult(
                "AI-M4",
                "M4 fraud/score live (read-only)",
                "PASS" if st == 200 else "FAIL",
                ms,
                f"HTTP {st} keys={list(body.keys())[:4] if isinstance(body, dict) else body}",
            )
        )
    else:
        results.append(
            CheckResult(
                "AI-M4",
                "M4 fraud/score live (read-only)",
                "SKIP",
                0.0,
                "Set PROD_ADMIN_SECRET to test live",
            )
        )

    m5_payload = {
        "text": "Áo vải mát, form chuẩn nhưng giao hàng hơi chậm",
        "persist": False,
    }
    st, _, _, ms = _json_req("POST", f"{api}/api/v1/ai/absa/predict", m5_payload)
    results.append(
        CheckResult(
            "AI-M5",
            "M5 absa/predict fail-closed",
            "PASS" if st == 401 else "FAIL",
            ms,
            f"HTTP {st}",
        )
    )
    if admin_secret:
        st, _, body, ms = _json_req(
            "POST",
            f"{api}/api/v1/ai/absa/predict",
            m5_payload,
            headers={"X-Admin-Secret": admin_secret},
        )
        mode5 = body.get("inference_mode") if isinstance(body, dict) else None
        results.append(
            CheckResult(
                "AI-M5",
                "M5 absa/predict live (read-only)",
                "PASS" if st == 200 else "FAIL",
                ms,
                f"HTTP {st} mode={mode5}",
            )
        )
    else:
        results.append(
            CheckResult(
                "AI-M5",
                "M5 absa/predict live (read-only)",
                "SKIP",
                0.0,
                "Set PROD_ADMIN_SECRET to test live",
            )
        )

    # --- 6. PayOS & Brevo integration surface readiness (non-destructive) ---
    st, _, _, ms = _http("GET", f"{web}/checkout")
    results.append(
        CheckResult(
            "PayOS/Web",
            "GET /checkout route",
            "PASS" if st == 200 else "FAIL",
            ms,
            f"HTTP {st}",
        )
    )
    st, _, _, ms = _json_req(
        "POST",
        f"{api}/api/v1/payments/payos/webhook",
        {"code": "00", "desc": "unsigned-probe", "data": {}, "signature": "invalid"},
    )
    # Must reject unsigned webhook (400/401/403/422), never 500 or 200
    ok_payos = st in (400, 401, 403, 422)
    results.append(
        CheckResult(
            "PayOS",
            "Webhook signature reject check",
            "PASS" if ok_payos else "WARN" if st == 404 else "FAIL",
            ms,
            f"HTTP {st} (expected 400/401/403/422)",
        )
    )

    return results


def _print_report(results: list[CheckResult]) -> None:
    print(f"{'GROUP':<10} {'STATUS':<6} {'LATENCY':>9}  {'CHECK':<32} DETAIL")
    print("-" * 100)
    for r in results:
        lat = f"{r.latency_ms:7.1f}ms" if r.latency_ms > 0 else "        -"
        print(f"{r.group:<10} {r.status:<6} {lat:>9}  {r.name:<32} {r.detail}")
    counts = {s: sum(1 for r in results if r.status == s) for s in ("PASS", "WARN", "FAIL", "SKIP")}
    print("-" * 100)
    print(
        f"SUMMARY: PASS={counts['PASS']} | WARN={counts['WARN']} | "
        f"FAIL={counts['FAIL']} | SKIP={counts['SKIP']}"
    )


def main() -> int:
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if callable(reconfigure):
        reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Pre-defense health check & warm-up for KOMA STUDIO."
    )
    parser.add_argument("--web-url", default=os.getenv("WEB_URL", DEFAULT_WEB_URL))
    parser.add_argument("--api-url", default=os.getenv("API_URL", DEFAULT_API_URL))
    parser.add_argument("--admin-secret", default=os.getenv("PROD_ADMIN_SECRET", ""))
    parser.add_argument("--admin-email", default=os.getenv("PROD_ADMIN_EMAIL", ""))
    parser.add_argument("--admin-password", default=os.getenv("PROD_ADMIN_PASSWORD", ""))
    parser.add_argument("--hf-url", default=os.getenv("HF_SPACE_M1_URL", ""))
    parser.add_argument("--hf-token", default=os.getenv("HF_SPACE_TOKEN", ""))
    parser.add_argument("--skip-visual", action="store_true")
    parser.add_argument("--json", action="store_true", dest="as_json")
    args = parser.parse_args()

    results = run_checks(
        args.web_url,
        args.api_url,
        admin_secret=args.admin_secret,
        admin_email=args.admin_email,
        admin_password=args.admin_password,
        hf_url=args.hf_url,
        hf_token=args.hf_token,
        skip_visual=args.skip_visual,
    )

    if args.as_json:
        print(json.dumps([asdict(r) for r in results], ensure_ascii=False, indent=2))
    else:
        _print_report(results)

    has_fail = any(r.status == "FAIL" for r in results)
    return 1 if has_fail else 0


if __name__ == "__main__":
    raise SystemExit(main())
