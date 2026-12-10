"""Business logic service for ai_inference module."""

from app.modules.ai_inference.schemas import ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)
