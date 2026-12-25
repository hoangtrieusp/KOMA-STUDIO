"""Contract tests for post-purchase omnichannel SMS/Email notification log."""

from __future__ import annotations

import json
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.main import create_app
from fastapi.testclient import TestClient
from koma_contracts import UserRole

ORDER_ID = UUID("33333333-3333-4333-8333-333333333333")
ADMIN_USER = CurrentUser(
    user_id=UUID("99999999-9999-4999-8999-999999999999"),
    role=UserRole.SUPER_ADMIN,
    email="admin@koma.vn",
)


class _FakeConn:
    def __init__(self, logs: list[dict[str, Any]]) -> None:
        self._logs = logs

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[None, None]:
        yield

    async def fetchrow(self, query: str, *args: Any) -> dict[str, Any] | None:
        if "FROM public.orders WHERE order_code" in query:
            if args[0] == "KOMA-BOPIS-001":
                return {"id": ORDER_ID, "order_code": "KOMA-BOPIS-001"}
            return None
        if "INSERT INTO public.audit_events" in query:
            ev_id = uuid4()
            now = datetime.now(UTC)
            payload_json = args[4]
            self._logs.insert(
                0,
                {
                    "id": ev_id,
                    "payload": payload_json,
                    "created_at": now,
                },
            )
            return {"event_hash": "b" * 64}
        if "FROM public.audit_events" in query and "ORDER BY created_at DESC" in query:
            if self._logs:
                return {"id": self._logs[0]["id"], "created_at": self._logs[0]["created_at"]}
            return None
        if "FROM public.audit_events" in query:
            return None
        return None

    async def fetch(self, query: str, *args: Any) -> list[dict[str, Any]]:
        if "POST_PURCHASE_NOTIFICATION_SENT" in query:
            return list(self._logs)
        return []

    async def fetchval(self, query: str, *args: Any) -> Any:
        if "COUNT(*)" in query:
            return len(self._logs)
        return None

    async def execute(self, query: str, *args: Any) -> str:
        if "INSERT INTO public.audit_events" in query:
            ev_id = uuid4()
            now = datetime.now(UTC)
            self._logs.insert(0, {"id": ev_id, "payload": args[4], "created_at": now})
        return "OK"


class _FakePool:
    def __init__(self) -> None:
        self.logs: list[dict[str, Any]] = []

    @asynccontextmanager
    async def acquire(self) -> AsyncGenerator[_FakeConn, None]:
        yield _FakeConn(self.logs)


def test_post_purchase_sms_and_email_log_flow() -> None:
    app = create_app(enable_lifespan=False)
    pool = _FakePool()
    app.dependency_overrides[get_db_pool] = lambda: pool
    app.dependency_overrides[get_current_user] = lambda: ADMIN_USER
    client = TestClient(app)

    # 1. Dispatch SMS for Click & Collect BOPIS pickup
    r_sms = client.post(
        "/api/v1/admin/marketing/notifications/send",
        json={
            "order_code": "KOMA-BOPIS-001",
            "channel": "SMS",
            "trigger": "BOPIS_READY",
            "recipient": "0909123456",
        },
    )
    assert r_sms.status_code == 201, r_sms.text
    d_sms = r_sms.json()
    assert d_sms["channel"] == "SMS"
    assert d_sms["status"] == "SIMULATED_SMS"
    assert d_sms["recipient_masked"] == "090****456"

    # 2. Unknown order returns 404
    r_404 = client.post(
        "/api/v1/admin/marketing/notifications/send",
        json={
            "order_code": "UNKNOWN-999",
            "channel": "SMS",
            "trigger": "POST_DELIVERY_CARE",
            "recipient": "0909123456",
        },
    )
    assert r_404.status_code == 404

    # 3. List returns masked audit log entry
    r_list = client.get("/api/v1/admin/marketing/notifications?limit=10")
    assert r_list.status_code == 200
    body = r_list.json()
    assert body["total"] == 1
    assert body["items"][0]["order_code"] == "KOMA-BOPIS-001"
    assert json.loads(pool.logs[0]["payload"])["trigger"] == "BOPIS_READY"
