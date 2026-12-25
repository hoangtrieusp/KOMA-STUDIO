"""Pydantic schemas for the catalog module."""

from typing import Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel

ProductSort = Literal["newest", "price_asc", "price_desc", "name", "best_selling", "rating_desc"]
StockStatus = Literal["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK"]


class ModulePingResponse(BaseModel):
    module: str
    status: str = "operational"
    sample_price_vnd: VndAmount = 15000


class ProductSummary(BaseModel):
    id: UUID
    slug: str
    name: str
    category_slug: str
    category_name: str
    image_key: str | None = None
    list_price_from_vnd: VndAmount
    price_from_vnd: VndAmount
    colors: list[str]
    sizes: list[str]


class ProductListResponse(BaseModel):
    items: list[ProductSummary]
    total: int
    page: int
    page_size: int


class VariantOut(BaseModel):
    id: UUID
    sku: str
    ean13: str
    color: str
    size: str
    list_price_vnd: VndAmount
    sale_price_vnd: VndAmount
    available: int


class ImageOut(BaseModel):
    image_key: str
    is_primary: bool


class SizeGuideRow(BaseModel):
    size: str
    height_cm: str | None = None
    weight_kg: str | None = None
    chest_cm: str | None = None
    waist_cm: str | None = None
    hip_cm: str | None = None
    length_cm: str | None = None


class SizeGuideOut(BaseModel):
    category_group: Literal["tops", "bottoms", "accessories"]
    unit: str = "cm"
    rows: list[SizeGuideRow]
    note: str


class ProductDetail(BaseModel):
    id: UUID
    slug: str
    spu_code: str
    name: str
    description: str
    category_slug: str
    category_name: str
    images: list[ImageOut]
    variants: list[VariantOut]
    size_guide: SizeGuideOut | None = None
    return_policy: str | None = None


class StoreVariantStock(BaseModel):
    variant_id: UUID
    sku: str
    color: str
    size: str
    available_qty: int
    stock_status: StockStatus


class BranchAvailabilityItem(BaseModel):
    warehouse_id: UUID
    code: str
    name: str
    city: str | None = None
    address: str | None = None
    phone: str | None = None
    opening_hours: str | None = None
    supports_bopis: bool
    total_available: int
    stock_status: StockStatus
    variants: list[StoreVariantStock]


class ProductStoreAvailabilityResponse(BaseModel):
    product_id: UUID
    slug: str
    branches: list[BranchAvailabilityItem]


class CategoryOut(BaseModel):
    id: UUID
    slug: str
    name: str
    parent_id: UUID | None = None
    product_count: int


class VariantLookup(BaseModel):
    id: UUID
    sku: str
    ean13: str
    color: str
    size: str
    list_price_vnd: VndAmount
    sale_price_vnd: VndAmount
    product_id: UUID
    product_slug: str
    product_name: str
    image_key: str | None = None


class StoreLocationItem(BaseModel):
    id: UUID | None = None
    code: str
    name: str
    city: str | None = None
    phone: str | None = None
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