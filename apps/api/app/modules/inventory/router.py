from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.inventory.schemas import ModulePingResponse
from app.modules.inventory.service import get_ping_payload

router = APIRouter(prefix="/inventory", tags=["inventory"])


@router.get(
    "/ping",
    operation_id="inventory_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("inventory")
