from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.pos.schemas import ModulePingResponse
from app.modules.pos.service import get_ping_payload

router = APIRouter(prefix="/pos", tags=["pos"])


@router.get(
    "/ping",
    operation_id="pos_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("pos")
