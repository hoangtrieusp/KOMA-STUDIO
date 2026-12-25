"""Contract tests for PATCH /api/v1/auth/me and POST /api/v1/auth/change-password."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.core.security import hash_password
from app.main import app
from fastapi.testclient import TestClient
from koma_contracts import UserRole


class _FakeTx:
    async def __aenter__(self) -> _FakeTx:
        return self

    async def __aexit__(self, *args: object) -> None:
        return None


class _FakeConn:
    def __init__(self, user_row: dict[str, Any]) -> None:
        self.user_row = user_row
        self.revoked_all = False
        self.bumped_version = False

    def transaction(self) -> _FakeTx:
        return _FakeTx()

    async def fetchrow(self, sql: str, *args: object) -> dict[str, Any] | None:
        if "UPDATE public.users" in sql and "SET full_name" in sql:
            self.user_row["full_name"] = args[1]
            return dict(self.user_row)
        if "FROM public.users u" in sql:
            return dict(self.user_row)
        if "INSERT INTO public.refresh_tokens" in sql:
            return {"id": uuid4(), "created_at": datetime.now(UTC)}
        if "FROM public.orders" in sql:
            return None
        return None

    async def execute(self, sql: str, *args: object) -> str:
        if "SET password_hash" in sql:
            self.user_row["password_hash"] = args[1]
        elif "UPDATE public.refresh_tokens SET revoked_at" in sql:
            self.revoked_all = True
        elif "token_version = token_version + 1" in sql:
            self.user_row["token_version"] = int(self.user_row["token_version"]) + 1
            self.bumped_version = True
        return "OK"


class _FakePool:
    def __init__(self, conn: _FakeConn) -> None:
        self._conn = conn

    class _Acquire:
        def __init__(self, conn: _FakeConn) -> None:
            self._conn = conn

        async def __aenter__(self) -> _FakeConn:
            return self._conn

        async def __aexit__(self, *args: object) -> None:
            return None

    def acquire(self) -> _Acquire:
        return self._Acquire(self._conn)


@pytest.fixture
def auth_profile_client() -> Iterator[tuple[TestClient, _FakeConn]]:
    uid = uuid4()
    row: dict[str, Any] = {
        "id": uid,
        "email": "member@komastudio.vn",
        "full_name": "Nguyen Van A",
        "password_hash": hash_password("OldPass@123"),
        "role": UserRole.CUSTOMER.value,
        "branch_id": None,
        "warehouse_code": None,
        "token_version": 1,
        "is_anonymized": False,
    }
    conn = _FakeConn(row)
    pool = _FakePool(conn)
    me = CurrentUser(
        user_id=uid,
        email="member@komastudio.vn",
        full_name="Nguyen Van A",
        role=UserRole.CUSTOMER,
        branch_id=None,
        warehouse_code=None,
    )
    app.dependency_overrides[get_current_user] = lambda: me
    app.dependency_overrides[get_db_pool] = lambda: pool
    client = TestClient(app)
    try:
        yield client, conn
    finally:
        app.dependency_overrides.clear()


def test_patch_me_updates_full_name(auth_profile_client: tuple[TestClient, _FakeConn]) -> None:
    client, _ = auth_profile_client
    res = client.patch("/api/v1/auth/me", json={"full_name": "  Trần Thị B  "})
    assert res.status_code == 200
    body = res.json()
    assert body["full_name"] == "Trần Thị B"
    assert body["email"] == "member@komastudio.vn"


def test_change_password_success_revokes_and_rotates(
    auth_profile_client: tuple[TestClient, _FakeConn],
) -> None:
    client, conn = auth_profile_client
    res = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "OldPass@123", "new_password": "NewPass@456"},
    )
    assert res.status_code == 200
    assert conn.revoked_all is True
    assert conn.bumped_version is True
    assert conn.user_row["token_version"] == 2
    assert "koma_access_token" in res.cookies


def test_change_password_rejects_wrong_current_password(
    auth_profile_client: tuple[TestClient, _FakeConn],
) -> None:
    client, _ = auth_profile_client
    res = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Wrong@123", "new_password": "NewPass@456"},
    )
    assert res.status_code == 401


def test_change_password_rejects_weak_or_identical_password(
    auth_profile_client: tuple[TestClient, _FakeConn],
) -> None:
    client, _ = auth_profile_client
    weak = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "OldPass@123", "new_password": "weakpassword"},
    )
    assert weak.status_code == 422

    same = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "OldPass@123", "new_password": "OldPass@123"},
    )
    assert same.status_code == 422
