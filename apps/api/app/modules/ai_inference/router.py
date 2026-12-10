from fastapi import APIRouter, HTTPException
from koma_contracts import ErrorCode, ErrorEnvelope

from app.modules.ai_inference.schemas import ModulePingResponse

router = APIRouter(prefix="/ai", tags=["ai_inference"])


@router.get(
    "/ping",
    operation_id="ai_inference_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    raise HTTPException(status_code=503, detail=ErrorCode.MODEL_NOT_LOADED.value)
