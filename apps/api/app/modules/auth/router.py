from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.auth.schemas import ModulePingResponse
from app.modules.auth.service import get_ping_payload

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get(
    "/ping",
    operation_id="auth_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("auth")
