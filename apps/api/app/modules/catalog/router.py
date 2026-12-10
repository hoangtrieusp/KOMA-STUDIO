from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.catalog.schemas import ModulePingResponse
from app.modules.catalog.service import get_ping_payload

router = APIRouter(prefix="/catalog", tags=["catalog"])


@router.get(
    "/ping",
    operation_id="catalog_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("catalog")
