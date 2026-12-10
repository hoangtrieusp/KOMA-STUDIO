"""Business logic service for admin_ops module."""

from app.modules.admin_ops.schemas import ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)
