from koma_contracts import VndAmount
from pydantic import BaseModel


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000
