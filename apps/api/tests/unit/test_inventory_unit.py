"""Unit tests for the inventory module (balances, transfers, adjustments).

Pure unit tests with a fake asyncpg pool (no database). Role names (UserRole.*) and ErrorCode
members must match koma_contracts.
"""

import json
import uuid

import asyncpg
import pytest
from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.modules.inventory import service as inv_service
from app.modules.inventory.router import router as inv_router
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from koma_contracts import UserRole

BRANCH_A, BRANCH_B = uuid.uuid4(), uuid.uuid4()


class FakeConn:
    def __init__(self, rows=None, fetchval=None, raises=None):
        self.rows, self._fv, self.raises, self.calls = rows or [], fetchval, raises, []

    async def execute(self, sql, *a):
        self.calls.append(("execute", sql))
        return "OK"

    async def fetch(self, sql, *a):
        self.calls.append(("fetch", sql))
        return self.rows

    async def fetchrow(self, sql, *a):
        self.calls.append(("fetchrow", sql))
        return self.rows[0] if self.rows else None

    async def fetchval(self, sql, *a):
        self.calls.append(("fetchval", sql, a))
        if self.raises:
            raise self.raises
        return self._fv

    def transaction(self):
        class T:
            async def __aenter__(s):
                return s

            async def __aexit__(s, *e):
                return False

        return T()


class FakePool:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        c = self.conn

        class A:
            async def __aenter__(s):
                return c

            async def __aexit__(s, *e):
                return False

        return A()


def app_for(user, conn):
    app = FastAPI()
    app.include_router(inv_router, prefix="/api/v1")
    app.dependency_overrides[get_db_pool] = lambda: FakePool(conn)

    async def _db_user():
        return user

    app.dependency_overrides[get_current_user] = _db_user
    return TestClient(app, raise_server_exceptions=False)


def user(role, branch=None):
    return CurrentUser(user_id=uuid.uuid4(), email="u@x.vn", role=role, branch_id=branch)


def pgerr(msg: str) -> asyncpg.PostgresError:
    return asyncpg.exceptions.RaiseError(msg)


def test_balances_staff_locked_to_own_branch():
    c = app_for(user(UserRole.STORE_MANAGER, BRANCH_A), FakeConn())
    assert (
        c.get("/api/v1/inventory/balances", params={"warehouse_id": str(BRANCH_B)}).status_code
        == 403
    )
    assert c.get("/api/v1/inventory/balances").status_code == 200  # defaults to own branch


def test_balances_staff_without_branch_forbidden():
    c = app_for(user(UserRole.POS_STAFF, None), FakeConn())
    assert c.get("/api/v1/inventory/balances").status_code == 403


def test_customer_role_cannot_use_inventory():
    # require_roles needs the real get_current_user chain -> override only get_current_user
    c = app_for(user(UserRole.CUSTOMER), FakeConn())
    assert c.get("/api/v1/inventory/balances").status_code == 403


def test_transfer_validation_duplicate_and_same_warehouse():
    c = app_for(user(UserRole.SUPER_ADMIN), FakeConn())
    v = str(uuid.uuid4())
    body = {
        "from_warehouse_id": str(BRANCH_A),
        "to_warehouse_id": str(BRANCH_B),
        "items": [{"variant_id": v, "qty": 1}, {"variant_id": v, "qty": 2}],
    }
    assert c.post("/api/v1/inventory/transfers", json=body).status_code == 422
    same = {
        "from_warehouse_id": str(BRANCH_A),
        "to_warehouse_id": str(BRANCH_A),
        "items": [{"variant_id": v, "qty": 1}],
    }
    assert c.post("/api/v1/inventory/transfers", json=same).status_code == 422


def test_adjustment_zero_delta_rejected():
    c = app_for(user(UserRole.SUPER_ADMIN), FakeConn())
    body = {
        "warehouse_id": str(BRANCH_A),
        "variant_id": str(uuid.uuid4()),
        "delta_qty": 0,
        "reason_code": "CYCLE_COUNT",
    }
    assert c.post("/api/v1/inventory/adjustments", json=body).status_code == 422


def test_adjustment_branch_scope_and_rpc_error_mapping():
    body = {
        "warehouse_id": str(BRANCH_B),
        "variant_id": str(uuid.uuid4()),
        "delta_qty": -5,
        "reason_code": "SHRINKAGE",
    }
    c = app_for(user(UserRole.STORE_MANAGER, BRANCH_A), FakeConn())
    assert c.post("/api/v1/inventory/adjustments", json=body).status_code == 403
    body["warehouse_id"] = str(BRANCH_A)
    c = app_for(
        user(UserRole.STORE_MANAGER, BRANCH_A),
        FakeConn(raises=pgerr("INSUFFICIENT_STOCK: available=1, requested=5")),
    )
    assert c.post("/api/v1/inventory/adjustments", json=body).status_code == 409


def test_adjustment_replay_has_no_on_hand():
    res = {
        "adjustment_id": str(uuid.uuid4()),
        "idempotent_replay": True,
        "warehouse_id": str(BRANCH_A),
        "variant_id": str(uuid.uuid4()),
        "delta_qty": -1,
        "reason_code": "SHRINKAGE",
        "quarantine_warehouse_id": None,
    }
    body = {
        "warehouse_id": str(BRANCH_A),
        "variant_id": res["variant_id"],
        "delta_qty": -1,
        "reason_code": "SHRINKAGE",
    }
    c = app_for(user(UserRole.STORE_MANAGER, BRANCH_A), FakeConn(fetchval=json.dumps(res)))
    r = c.post("/api/v1/inventory/adjustments", json=body, headers={"Idempotency-Key": "abc12345"})
    assert (
        r.status_code == 200
        and r.json()["idempotent_replay"] is True
        and r.json()["on_hand"] is None
    )


@pytest.mark.parametrize(
    "msg,status",
    [
        ("TRANSFER_NOT_FOUND", 404),
        ("TRANSFER_INVALID_STATUS: expected=DRAFT, actual=RECEIVED", 409),
        ("INVALID_SHIP_QTY: variant=x", 422),
        ("QUARANTINE_WAREHOUSE_MISSING: code=HCM-Q1-QUARANTINE", 503),
    ],
)
def test_rpc_error_map(msg, status):
    with pytest.raises(HTTPException) as ei:
        inv_service._raise_rpc_error(pgerr(msg))
    assert ei.value.status_code == status
    assert "code" in str(ei.value.detail)


def test_inventory_unknown_rpc_error_is_reraised():
    with pytest.raises(asyncpg.PostgresError):
        inv_service._raise_rpc_error(pgerr("SOMETHING_ELSE"))