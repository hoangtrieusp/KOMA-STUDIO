from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.analytics_bi.schemas import ModulePingResponse
from app.modules.analytics_bi.service import get_ping_payload

router = APIRouter(prefix="/analytics", tags=["analytics_bi"])


@router.get(
    "/ping",
    operation_id="analytics_bi_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("analytics_bi")
