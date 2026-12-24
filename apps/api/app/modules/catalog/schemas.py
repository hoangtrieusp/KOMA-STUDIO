"""Pydantic schemas for the catalog module."""

from typing import Literal
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel

ProductSort = Literal["newest", "price_asc", "price_desc", "name"]


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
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