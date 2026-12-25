"use client";

import { useEffect, useRef, useState } from "react";
import type {
  Map as LeafletMap,
  Marker as LeafletMarker,
  Polyline as LeafletPolyline,
} from "leaflet";
import "leaflet/dist/leaflet.css";
import { buildGoogleMapsDirectionsUrl } from "@/lib/store-display";

export interface StoreMapPoint {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  supports_bopis: boolean;
  is_hub?: boolean;
  address?: string | null;
  opening_hours?: string | null;
}

export interface UserCoordinates {
  lat: number;
  lng: number;
}

interface RouteSummary {
  storeName: string;
  distanceKm: number;
  durationMin: number | null;
  isRoadRoute: boolean;
  directionsUrl: string;
}

const VIETNAM_CENTER: [number, number] = [10.8231, 106.74];

const TILE_PROVIDERS = [
  {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    options: {
      maxZoom: 19,
      attribution: "Tiles &copy; Esri",
    },
  },
  {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    options: {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    },
  },
] as const;

function haversineKm(a: UserCoordinates, b: UserCoordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Interactive store map (Esri World Street Map primary + OpenStreetMap fallback)
 * with visible store pins, user location dot, and OSRM road routing.
 */
export function StoreMap({
  points,
  selectedCode,
  userCoords,
  onSelectStore,
}: {
  points: StoreMapPoint[];
  selectedCode: string | null;
  userCoords: UserCoordinates | null;
  onSelectStore?: (code: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<Map<string, LeafletMarker>>(new Map());
  const userMarkerRef = useRef<LeafletMarker | null>(null);
  const routeLineRef = useRef<LeafletPolyline | null>(null);
  const onSelectRef = useRef(onSelectStore);
  useEffect(() => {
    onSelectRef.current = onSelectStore;
  }, [onSelectStore]);

  const [mapReady, setMapReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);

  // 1. Initialize Leaflet map once on mount.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const L = await import("leaflet");
        if (cancelled || !containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView(
          VIETNAM_CENTER,
          12,
        );

        const attachProvider = (index: number) => {
          const provider = TILE_PROVIDERS[index];
          let tileLoaded = false;
          let tileErrors = 0;
          const layer = L.tileLayer(provider.url, provider.options);

          layer.on("tileload", () => {
            tileLoaded = true;
          });
          layer.on("tileerror", () => {
            tileErrors += 1;
            if (!tileLoaded && tileErrors >= 3 && !cancelled) {
              layer.remove();
              if (index + 1 < TILE_PROVIDERS.length) {
                attachProvider(index + 1);
              } else {
                map.remove();
                mapRef.current = null;
                setFailed(true);
              }
            }
          });
          layer.addTo(map);
        };

        attachProvider(0);
        mapRef.current = map;
        setMapReady(true);
        window.setTimeout(() => {
          if (!cancelled) map.invalidateSize();
        }, 120);
      } catch {
        if (!cancelled) {
          mapRef.current?.remove();
          mapRef.current = null;
          setFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Cleanup on unmount.
  useEffect(() => {
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // 2. Render store markers & user location marker whenever mapReady, points, selectedCode, or userCoords change.
  useEffect(() => {
    if (!mapReady || failed) return;
    let cancelled = false;

    (async () => {
      const map = mapRef.current;
      if (!map) return;
      const L = await import("leaflet");
      if (cancelled) return;

      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current.clear();

      for (const point of points) {
        const isSelected = point.code === selectedCode;
        const bg = isSelected ? "#047857" : point.is_hub ? "#525252" : "#111111";
        const size = isSelected ? 22 : 18;
        const ring = isSelected ? "0 0 0 5px rgba(4,120,87,0.25), 0 3px 8px rgba(0,0,0,0.4)" : "0 2px 6px rgba(0,0,0,0.35)";

        const pinIcon = L.divIcon({
          className: "koma-map-pin",
          html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:3px solid #ffffff;box-shadow:${ring};"></span>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
          popupAnchor: [0, -(size / 2 + 4)],
        });

        const dirUrl = buildGoogleMapsDirectionsUrl(point.latitude, point.longitude, userCoords);
        const badge = point.supports_bopis
          ? `<div style="color:#047857;font-size:11px;font-weight:600;margin-top:2px;">Nhận hàng tại cửa hàng</div>`
          : point.is_hub
            ? `<div style="color:#525252;font-size:11px;margin-top:2px;">Trung tâm phân phối</div>`
            : "";
        const hours = point.opening_hours
          ? `<div style="color:#525252;font-size:11px;margin-top:2px;">Giờ mở cửa: ${escapeHtml(point.opening_hours)}</div>`
          : "";
        const popupHtml = `
          <div style="min-width:190px;line-height:1.4;">
            <strong style="font-size:13px;color:#111111;">${escapeHtml(point.name)}</strong>
            ${badge}
            <div style="font-size:12px;color:#404040;margin-top:4px;">${escapeHtml(point.address ?? point.code)}</div>
            ${hours}
            <a href="${escapeHtml(dirUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:8px;padding:5px 10px;border-radius:6px;background:#111111;color:#ffffff;font-size:11px;font-weight:600;text-decoration:none;">
              Chỉ đường Google Maps
            </a>
          </div>
        `;

        const marker = L.marker([point.latitude, point.longitude], {
          icon: pinIcon,
          zIndexOffset: isSelected ? 500 : 100,
        })
          .addTo(map)
          .bindTooltip(escapeHtml(point.name), {
            permanent: true,
            direction: "top",
            offset: [0, -(size / 2 + 4)],
            className: "koma-store-tooltip",
          })
          .bindPopup(popupHtml);

        marker.on("click", () => {
          onSelectRef.current?.(point.code);
        });

        markersRef.current.set(point.code, marker);
      }

      // User location dot.
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      if (userCoords) {
        const userIcon = L.divIcon({
          className: "koma-user-pin",
          html: '<span style="display:block;width:16px;height:16px;border-radius:9999px;background:#2563eb;border:3px solid #ffffff;box-shadow:0 0 0 6px rgba(37,99,235,0.25);"></span>',
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
        userMarkerRef.current = L.marker([userCoords.lat, userCoords.lng], {
          icon: userIcon,
          zIndexOffset: 700,
        })
          .addTo(map)
          .bindTooltip("Vị trí của bạn", {
            permanent: true,
            direction: "bottom",
            offset: [0, 10],
            className: "koma-store-tooltip",
          });
      }

      // Frame camera sensibly.
      const selectedPoint = points.find((p) => p.code === selectedCode) ?? null;
      if (selectedPoint && !userCoords) {
        map.setView([selectedPoint.latitude, selectedPoint.longitude], 15, { animate: true });
        markersRef.current.get(selectedPoint.code)?.openPopup();
      } else if (!userCoords && points.length > 0) {
        // Default view: frame HCM stores cleanly (avoid zooming out to the whole country if HN is far away).
        const hcmPoints = points.filter((p) => p.latitude < 15);
        const focusPoints = hcmPoints.length > 0 ? hcmPoints : points;
        const bounds = L.latLngBounds(
          focusPoints.map((p) => [p.latitude, p.longitude] as [number, number]),
        );
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 13 });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapReady, points, selectedCode, userCoords, failed]);

  // 3. Draw real road route from userCoords to target store (selected or nearest).
  useEffect(() => {
    if (!mapReady || failed) return;
    let cancelled = false;
    const controller = new AbortController();

    (async () => {
      const map = mapRef.current;
      if (!map) return;

      if (routeLineRef.current) {
        routeLineRef.current.remove();
        routeLineRef.current = null;
      }

      const target =
        points.find((p) => p.code === selectedCode) ?? (points.length > 0 ? points[0] : null);

      if (!userCoords || !target) {
        setRouteSummary(null);
        return;
      }

      const L = await import("leaflet");
      if (cancelled) return;

      const directionsUrl = buildGoogleMapsDirectionsUrl(
        target.latitude,
        target.longitude,
        userCoords,
      );

      let latLngs: [number, number][] = [
        [userCoords.lat, userCoords.lng],
        [target.latitude, target.longitude],
      ];
      let distanceKm = Math.round(haversineKm(userCoords, { lat: target.latitude, lng: target.longitude }) * 10) / 10;
      let durationMin: number | null = null;
      let isRoadRoute = false;

      const timeoutId = window.setTimeout(() => controller.abort(), 4500);
      try {
        const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${userCoords.lng},${userCoords.lat};${target.longitude},${target.latitude}?overview=full&geometries=geojson`;
        const res = await fetch(osrmUrl, { signal: controller.signal });
        if (res.ok) {
          const payload = (await res.json()) as {
            routes?: Array<{
              distance?: number;
              duration?: number;
              geometry?: { coordinates?: [number, number][] };
            }>;
          };
          const route = payload.routes?.[0];
          const coords = route?.geometry?.coordinates;
          if (coords && coords.length >= 2) {
            latLngs = coords.map(([lng, lat]) => [lat, lng]);
            if (typeof route.distance === "number") {
              distanceKm = Math.round((route.distance / 1000) * 10) / 10;
            }
            if (typeof route.duration === "number") {
              durationMin = Math.max(1, Math.round(route.duration / 60));
            }
            isRoadRoute = true;
          }
        }
      } catch {
        // Graceful fallback to direct dashed polyline.
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (cancelled || !mapRef.current) return;

      routeLineRef.current = L.polyline(latLngs, {
        color: "#047857",
        weight: isRoadRoute ? 4 : 3,
        opacity: 0.9,
        dashArray: isRoadRoute ? undefined : "6 8",
      }).addTo(mapRef.current);

      const bounds = L.latLngBounds(latLngs);
      mapRef.current.fitBounds(bounds, { padding: [52, 52], maxZoom: 15 });
      markersRef.current.get(target.code)?.openPopup();

      setRouteSummary({
        storeName: target.name,
        distanceKm,
        durationMin,
        isRoadRoute,
        directionsUrl,
      });
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [mapReady, points, selectedCode, userCoords, failed]);

  if (failed) {
    return (
      <div
        key="store-map-fallback"
        className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-700"
      >
        <p className="font-medium text-neutral-900">
          Bản đồ tương tác tạm thời không khả dụng trên kết nối hiện tại.
        </p>
        <p className="mt-1 text-xs text-neutral-600">
          Bạn có thể xem địa chỉ chi tiết bên dưới hoặc mở chỉ đường trực tiếp từng cửa hàng:
        </p>
        {points.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {points.map((point) => (
              <li key={point.code}>
                <a
                  href={buildGoogleMapsDirectionsUrl(point.latitude, point.longitude, userCoords)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-900 hover:bg-neutral-100"
                >
                  Chỉ đường: {point.name}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        key="store-map-canvas"
        ref={containerRef}
        role="region"
        aria-label="Bản đồ hệ thống cửa hàng KOMA STUDIO"
        className="h-80 w-full overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 md:h-[420px]"
      />
      {routeSummary ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
          <div>
            <span className="font-semibold">
              {routeSummary.isRoadRoute ? "Tuyến đường tới " : "Khoảng cách tới "}
              {routeSummary.storeName}:
            </span>{" "}
            khoảng {routeSummary.distanceKm} km
            {routeSummary.durationMin ? ` (~${routeSummary.durationMin} phút di chuyển)` : ""}
          </div>
          <a
            href={routeSummary.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center rounded-md bg-neutral-900 px-3 font-medium text-white hover:bg-neutral-700"
          >
            Mở chỉ đường Google Maps
          </a>
        </div>
      ) : null}
    </div>
  );
}
