"""Business logic service for catalog module."""

from __future__ import annotations

import math

import asyncpg

from app.modules.catalog.schemas import (
    ModulePingResponse,
    StoreListResponse,
    StoreLocationItem,
)


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_km = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlon / 2) ** 2
    )
    return round(2 * radius_km * math.asin(math.sqrt(a)), 2)


async def list_physical_stores(
    pool: asyncpg.Pool,
    *,
    lat: float | None = None,
    lng: float | None = None,
) -> StoreListResponse:
    """Return physical KOMA STUDIO stores/hub with optional Haversine distance."""
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT code, name, is_hub, address, latitude, longitude, opening_hours
            FROM public.warehouses
            WHERE is_virtual = FALSE
            ORDER BY is_hub ASC, code ASC
            """
        )

    items: list[StoreLocationItem] = []
    for row in rows:
        store_lat = float(row["latitude"]) if row["latitude"] is not None else None
        store_lng = float(row["longitude"]) if row["longitude"] is not None else None
        dist: float | None = None
        if lat is not None and lng is not None and store_lat is not None and store_lng is not None:
            dist = _haversine_km(lat, lng, store_lat, store_lng)
        items.append(
            StoreLocationItem(
                code=str(row["code"]),
                name=str(row["name"]),
                is_hub=bool(row["is_hub"]),
                supports_bopis=str(row["code"]) == "HCM-TD",
                address=row["address"],
                latitude=store_lat,
                longitude=store_lng,
                opening_hours=row["opening_hours"],
                distance_km=dist,
            )
        )

    if lat is not None and lng is not None:
        items.sort(key=lambda s: (s.distance_km is None, s.distance_km or 0.0, s.code))

    return StoreListResponse(items=items, total=len(items))
