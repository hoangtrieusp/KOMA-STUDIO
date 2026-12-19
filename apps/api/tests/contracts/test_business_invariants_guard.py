"""Automated business-invariant, security, and Render 512 MB RAM guard suite.

Runs static AST/regex analysis across ``apps/api/app/`` and runtime FastAPI route
inspection so violations in SV2 modules fail CI immediately while passing cleanly
on stubbed ``/ping`` modules.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

from app.main import create_app
from fastapi.routing import APIRoute

API_ROOT = Path(__file__).resolve().parents[2]
APP_DIR = API_ROOT / "app"
MODULES_DIR = APP_DIR / "modules"

SV2_MODULES = (
    "auth",
    "catalog",
    "inventory",
    "orders",
    "payments",
    "pos",
    "reviews_cms",
    "admin_ops",
)

# Forbidden heavy ML/CV packages at module top-level (Render Free 512 MB RAM guard)
FORBIDDEN_TOP_LEVEL_IMPORTS = frozenset(
    {
        "onnxruntime",
        "lightgbm",
        "sklearn",
        "scikit_learn",
        "torch",
        "transformers",
        "pandas",
        "numpy",
        "PIL",
        "Pillow",
        "lleaves",
        "local_diffi",
    }
)

# Money field names that MUST use StrictInt / VndAmount / SignedVndAmount (never float/Decimal)
VND_FIELD_NAME_RE = re.compile(
    r"(?:_vnd$|_price$|_cost$|_amount$|^price$|^cost$|^subtotal$|^total$|"
    r"^refund$|^discount_amount$|^discount_value$|^unit_price$|^unit_cost$|"
    r"^list_price$|^sale_price$|^vat_amount$|^voucher_discount_allocated$)",
    re.IGNORECASE,
)

# Forbidden raw SQL mutations bypassing atomic RPCs or mutating immutable ledgers
RAW_SQL_FORBIDDEN_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "Raw UPDATE inventory_balances (must use atomic DB RPCs)",
        re.compile(r"\bUPDATE\s+(?:public\.)?inventory_balances\b", re.IGNORECASE),
    ),
    (
        "Raw DELETE inventory_balances",
        re.compile(r"\bDELETE\s+FROM\s+(?:public\.)?inventory_balances\b", re.IGNORECASE),
    ),
    (
        "Raw DELETE/UPDATE inventory_ledger (append-only ledger)",
        re.compile(
            r"\b(?:DELETE\s+FROM|UPDATE)\s+(?:public\.)?inventory_ledger\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Raw DELETE/UPDATE payment_ledger (append-only ledger)",
        re.compile(
            r"\b(?:DELETE\s+FROM|UPDATE)\s+(?:public\.)?payment_ledger\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Raw DELETE/UPDATE audit_events (append-only hash chain)",
        re.compile(
            r"\b(?:DELETE\s+FROM|UPDATE)\s+(?:public\.)?audit_events\b",
            re.IGNORECASE,
        ),
    ),
)

SUPABASE_DIRECT_INVENTORY_WRITE_RE = re.compile(
    r"""\.table\(\s*["']inventory_balances["']\s*\)\s*\.\s*(?:update|upsert|delete)\s*\(""",
    re.IGNORECASE | re.DOTALL,
)

# Hardcoded forbidden 2.000 VND demo payOS amount (must use KOMA-DEMO-15K = 15000 VND)
FORBIDDEN_PAYOS_2000_RE = re.compile(
    r"""(?:amount_vnd|payos_amount|demo_amount|total_vnd)\s*[:=]\s*2_?000\b""",
    re.IGNORECASE,
)

PUBLIC_ROUTE_ALLOWLIST: frozenset[tuple[str, str]] = frozenset(
    {
        ("GET", "/healthz"),
        ("GET", "/readyz"),
        ("POST", "/api/v1/auth/register"),
        ("POST", "/api/v1/auth/login"),
        ("POST", "/api/v1/auth/refresh"),
        ("GET", "/api/v1/catalog/categories"),
        ("GET", "/api/v1/catalog/products"),
        ("GET", "/api/v1/catalog/products/{slug}"),
        ("GET", "/api/v1/catalog/stores"),
        ("POST", "/api/v1/orders/vouchers/validate"),
        ("GET", "/api/v1/reviews/products/{product_id}"),
        ("POST", "/api/v1/reviews-cms/events"),
        ("GET", "/api/v1/cms/banners"),
        ("POST", "/api/v1/payments/webhooks/payos"),
        ("GET", "/api/v1/orders/cart"),
        ("PUT", "/api/v1/orders/cart"),
    }
)


def _iter_python_files(root: Path) -> list[Path]:
    return sorted(
        p for p in root.rglob("*.py") if "__pycache__" not in p.parts and p.is_file()
    )


def _annotation_contains_float_or_decimal(node: ast.AST | None) -> bool:
    if node is None:
        return False
    for sub in ast.walk(node):
        if isinstance(sub, ast.Name) and sub.id in {"float", "Decimal"}:
            return True
        if isinstance(sub, ast.Attribute) and sub.attr in {"float", "Decimal"}:
            return True
    return False


def test_no_forbidden_top_level_ml_imports_in_api() -> None:
    """Render Free 512 MB RAM guard: no heavy ML/CV imports at module top-level."""
    violations: list[str] = []
    for py_file in _iter_python_files(APP_DIR):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for stmt in tree.body:
            if isinstance(stmt, ast.Import):
                for alias in stmt.names:
                    root_pkg = alias.name.split(".")[0]
                    if root_pkg in FORBIDDEN_TOP_LEVEL_IMPORTS:
                        violations.append(
                            f"{py_file.relative_to(API_ROOT)}:{stmt.lineno} imports {alias.name}"
                        )
            elif isinstance(stmt, ast.ImportFrom) and stmt.module:
                root_pkg = stmt.module.split(".")[0]
                if root_pkg in FORBIDDEN_TOP_LEVEL_IMPORTS:
                    violations.append(
                        f"{py_file.relative_to(API_ROOT)}:{stmt.lineno} imports from {stmt.module}"
                    )
    assert not violations, "Forbidden top-level ML/CV imports:\n" + "\n".join(violations)


def test_no_raw_inventory_or_immutable_ledger_mutations() -> None:
    """Stock changes MUST go through atomic DB RPCs; ledgers & audit_events are append-only."""
    violations: list[str] = []
    for py_file in _iter_python_files(APP_DIR):
        source = py_file.read_text(encoding="utf-8")
        rel = py_file.relative_to(API_ROOT)
        for label, pattern in RAW_SQL_FORBIDDEN_PATTERNS:
            for match in pattern.finditer(source):
                line = source.count("\n", 0, match.start()) + 1
                violations.append(f"{rel}:{line} -> {label}")
        for match in SUPABASE_DIRECT_INVENTORY_WRITE_RE.finditer(source):
            line = source.count("\n", 0, match.start()) + 1
            violations.append(f"{rel}:{line} -> Direct Supabase write to inventory_balances")
    assert not violations, "Forbidden DB mutation detected:\n" + "\n".join(violations)


def test_vnd_money_fields_never_use_float_or_decimal() -> None:
    """All VND money schema fields MUST use StrictInt / VndAmount / SignedVndAmount."""
    violations: list[str] = []
    for mod in SV2_MODULES:
        mod_dir = MODULES_DIR / mod
        if not mod_dir.exists():
            continue
        for py_file in _iter_python_files(mod_dir):
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
                    field_name = node.target.id
                    has_bad_type = _annotation_contains_float_or_decimal(node.annotation)
                    if VND_FIELD_NAME_RE.search(field_name) and has_bad_type:
                        violations.append(
                            f"{py_file.relative_to(API_ROOT)}:{node.lineno} "
                            f"field '{field_name}' uses float/Decimal instead of VndAmount (int)"
                        )
    assert not violations, "VND currency precision violation:\n" + "\n".join(violations)


def test_sv2_modules_use_raise_api_error_not_raw_http_exception() -> None:
    """SV2 modules must call raise_api_error(...) so every error matches ErrorEnvelope."""
    violations: list[str] = []
    for mod in SV2_MODULES:
        mod_dir = MODULES_DIR / mod
        if not mod_dir.exists():
            continue
        for py_file in _iter_python_files(mod_dir):
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.Raise) and isinstance(node.exc, ast.Call):
                    func = node.exc.func
                    name = (
                        func.id
                        if isinstance(func, ast.Name)
                        else (func.attr if isinstance(func, ast.Attribute) else "")
                    )
                    if name == "HTTPException":
                        violations.append(
                            f"{py_file.relative_to(API_ROOT)}:{node.lineno} "
                            "raises raw HTTPException (use app.core.deps.raise_api_error)"
                        )
    assert not violations, "ErrorEnvelope bypass detected:\n" + "\n".join(violations)


def test_no_hardcoded_2000_vnd_payos_demo_amount() -> None:
    """Demo payment SKU must be KOMA-DEMO-15K (15,000 VND), never 2,000 VND."""
    violations: list[str] = []
    for py_file in _iter_python_files(APP_DIR):
        source = py_file.read_text(encoding="utf-8")
        for match in FORBIDDEN_PAYOS_2000_RE.finditer(source):
            line = source.count("\n", 0, match.start()) + 1
            violations.append(
                f"{py_file.relative_to(API_ROOT)}:{line} hardcodes 2000 VND demo amount"
            )
    assert not violations, "\n".join(violations)


def test_pos_and_inventory_warehouse_mutations_enforce_branch_scope() -> None:
    """POS/inventory routers taking warehouse_id/branch_id must call enforce_branch_scope."""
    violations: list[str] = []
    for mod in ("pos", "inventory"):
        mod_dir = MODULES_DIR / mod
        if not mod_dir.exists():
            continue
        for py_file in _iter_python_files(mod_dir):
            if py_file.name not in ("router.py", "service.py"):
                continue
            source = py_file.read_text(encoding="utf-8")
            has_warehouse_param = bool(
                re.search(r"\b(?:warehouse_id|branch_id)\b", source)
            )
            has_mutation_or_route = bool(
                re.search(r"@router\.(?:post|put|patch|delete)\b", source)
            )
            if (
                has_warehouse_param
                and has_mutation_or_route
                and "enforce_branch_scope" not in source
            ):
                violations.append(
                    f"{py_file.relative_to(API_ROOT)} references warehouse_id/branch_id "
                    "in mutation route without calling enforce_branch_scope"
                )
    assert not violations, "Branch scope guard missing:\n" + "\n".join(violations)


def test_protected_sv2_routes_declare_auth_dependencies() -> None:
    """Non-public, non-ping SV2 FastAPI routes MUST depend on get_current_user/require_roles."""
    app = create_app(enable_lifespan=False)
    violations: list[str] = []
    auth_dep_names = {"get_current_user", "_guard", "require_admin_secret"}

    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        if route.path.endswith("/ping"):
            continue
        for method in sorted(route.methods or ()):
            if method in {"HEAD", "OPTIONS"}:
                continue
            if (method, route.path) in PUBLIC_ROUTE_ALLOWLIST:
                continue
            if not route.path.startswith("/api/v1/"):
                continue
            dep_calls = [
                getattr(dep.call, "__name__", "")
                for dep in route.dependant.dependencies
            ]
            if not any(name in auth_dep_names for name in dep_calls):
                violations.append(
                    f"{method} {route.path} missing auth dependency "
                    "(add get_current_user / require_roles / require_admin_secret or allowlist)"
                )

    assert not violations, "Unprotected API routes detected:\n" + "\n".join(violations)
