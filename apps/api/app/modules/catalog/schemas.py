from koma_contracts import VndAmount
from pydantic import BaseModel


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class StoreLocationItem(BaseModel):
    code: str
    name: str
    is_hub: bool
    supports_bopis: bool
    address: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    opening_hours: str | None = None
    distance_km: float | None = None


class StoreListResponse(BaseModel):
    items: list[StoreLocationItem]
    total: int
