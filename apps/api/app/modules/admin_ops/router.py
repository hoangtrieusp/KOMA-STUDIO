from fastapi import APIRouter
from koma_contracts import ErrorEnvelope

from app.modules.admin_ops.schemas import ModulePingResponse
from app.modules.admin_ops.service import get_ping_payload

router = APIRouter(prefix="/admin", tags=["admin_ops"])


@router.get(
    "/ping",
    operation_id="admin_ops_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("admin_ops")
