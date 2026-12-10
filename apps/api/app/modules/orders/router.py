from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.orders.schemas import ModulePingResponse
from app.modules.orders.service import get_ping_payload

router = APIRouter(prefix="/orders", tags=["orders"])


@router.get(
    "/ping",
    operation_id="orders_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("orders")
