from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.reviews_cms.schemas import ModulePingResponse
from app.modules.reviews_cms.service import get_ping_payload

router = APIRouter(prefix="/reviews-cms", tags=["reviews_cms"])


@router.get(
    "/ping",
    operation_id="reviews_cms_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("reviews_cms")
