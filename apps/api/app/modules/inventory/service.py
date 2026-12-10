"""Business logic service for inventory module."""

from app.modules.inventory.schemas import ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)
