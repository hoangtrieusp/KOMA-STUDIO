"""Business logic service for analytics_bi module."""

from app.modules.analytics_bi.schemas import ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)
