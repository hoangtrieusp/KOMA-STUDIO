from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.payments.schemas import ModulePingResponse
from app.modules.payments.service import get_ping_payload

router = APIRouter(prefix="/payments", tags=["payments"])


@router.get(
    "/ping",
    operation_id="payments_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("payments")
