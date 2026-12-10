"""Business logic service for reviews_cms module."""

from app.modules.reviews_cms.schemas import ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)
