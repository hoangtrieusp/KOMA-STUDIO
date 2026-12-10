"""Business logic service for orders module."""

from app.modules.orders.schemas import ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)
