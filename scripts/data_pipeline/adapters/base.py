from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Literal

LicenseTier = Literal["NC_DEMO", "FIRST_PARTY"]


@dataclass(frozen=True)
class ColorSwatch:
    article_id: str
    color_en: str
    color_vi: str
    image_url: str
    tx_share: float
    is_primary: bool


@dataclass(frozen=True)
class CatalogProduct:
    seq: int
    external_ref: str
    product_code: str
    category_slug: str
    spu_code: str
    slug: str
    name_vi: str
    description_vi: str
    extracted_materials: list[str]
    source_span_en: str
    hm_mean_price: float
    list_price_vnd: int
    sale_price_vnd: int
    unit_cost_vnd: int
    size_scheme: Literal["apparel", "shoes", "one"]
    swatches: list[ColorSwatch] = field(default_factory=list)
    license_tier: LicenseTier = "NC_DEMO"
    source_adapter: str = "hm_hybrid_c2"
    is_demo_15k: bool = False
    is_cold_start: bool = False


class CatalogAdapter(ABC):
    adapter_name: str
    license_tier: LicenseTier

    @abstractmethod
    def extract_catalog_and_transactions(self) -> tuple[list[CatalogProduct], str]:
        """Extract canonical products and persist filtered real transactions parquet path."""
