"""Business logic service for catalog module."""

from app.modules.catalog.schemas import ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)
