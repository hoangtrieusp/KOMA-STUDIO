from fastapi import APIRouter, HTTPException
from koma_contracts import ErrorCode, ErrorEnvelope, VndAmount
from pydantic import BaseModel


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


def _build_stub_router(name: str, prefix: str) -> APIRouter:
    router = APIRouter(prefix=prefix, tags=[name])

    @router.get(
        "/ping", response_model=ModulePingResponse, responses={503: {"model": ErrorEnvelope}}
    )
    async def _ping() -> ModulePingResponse:
        if name == "ai_inference":
            raise HTTPException(status_code=503, detail=ErrorCode.MODEL_NOT_LOADED.value)
        return ModulePingResponse(module=name)

    return router


api_v1_router = APIRouter(prefix="/api/v1")
_MODULES = (
    ("auth", "/auth"),
    ("catalog", "/catalog"),
    ("inventory", "/inventory"),
    ("orders", "/orders"),
    ("pos", "/pos"),
    ("payments", "/payments"),
    ("reviews_cms", "/reviews-cms"),
    ("ai_inference", "/ai"),
    ("analytics_bi", "/analytics"),
    ("admin_ops", "/admin"),
)
for _name, _prefix in _MODULES:
    api_v1_router.include_router(_build_stub_router(_name, _prefix))
