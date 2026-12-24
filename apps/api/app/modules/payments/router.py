from typing import Annotated, Any
from uuid import UUID

import asyncpg
from fastapi import APIRouter, BackgroundTasks, Depends
from koma_contracts import ErrorEnvelope

from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.core.rate_limit import create_rate_limiter
from app.modules.payments import emails, service
from app.modules.payments.schemas import (
    CreateLinkRequest,
    CreateLinkResponse,
    ModulePingResponse,
    PaymentStatusResponse,
    PayOSWebhookIn,
    WebhookAck,
)

router = APIRouter(prefix="/payments", tags=["payments"])

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]
User = Annotated[CurrentUser, Depends(get_current_user)]

_ERR: dict[int | str, dict[str, Any]] = {
    code: {"model": ErrorEnvelope} for code in (401, 403, 404, 409, 422, 429, 503)
}

_link_rate_limit = create_rate_limiter(
    key_prefix="payments_link", max_requests=10, window_seconds=60
)


@router.get(
    "/ping",
    operation_id="payments_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return service.get_ping_payload("payments")


@router.post(
    "/payos/create-link",
    operation_id="payments_payos_create_link",
    response_model=CreateLinkResponse,
    dependencies=[Depends(_link_rate_limit)],
    responses=_ERR,
)
async def create_link(body: CreateLinkRequest, pool: Pool, user: User) -> CreateLinkResponse:
    return await service.create_link(pool, user, body)


@router.post(
    "/payos/webhook",
    operation_id="payments_payos_webhook",
    response_model=WebhookAck,
    responses=_ERR,
)
async def payos_webhook(body: PayOSWebhookIn, pool: Pool, tasks: BackgroundTasks) -> WebhookAck:
    """Public: authenticated by the payOS HMAC signature, not by a user session."""
    ack, job = await service.handle_webhook(pool, body)
    if job is not None:
        to_email, order_code, total_vnd = job
        tasks.add_task(
            emails.send_order_confirmation,
            to_email=to_email,
            order_code=order_code,
            total_vnd=total_vnd,
        )
    return ack


@router.get(
    "/orders/{order_id}/status",
    operation_id="payments_order_status",
    response_model=PaymentStatusResponse,
    responses=_ERR,
)
async def order_status(order_id: UUID, pool: Pool, user: User) -> PaymentStatusResponse:
    return await service.get_status(pool, user, order_id)