"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker as LeafletMarker } from "leaflet";
import "leaflet/dist/leaflet.css";

export interface StoreMapPoint {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  supports_bopis: boolean;
  address?: string | null;
}

const VIETNAM_CENTER: [number, number] = [16.0, 106.5];

/**
 * Free OpenStreetMap map (no Google Maps API cost) with graceful tile-error fallback.
 * Leaflet is imported dynamically so it never runs during SSR.
 */
export function StoreMap({ points }: { points: StoreMapPoint[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<LeafletMarker[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const L = await import("leaflet");
        if (cancelled || !containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView(
          points.length > 0 ? [points[0].latitude, points[0].longitude] : VIETNAM_CENTER,
          points.length > 0 ? 13 : 5,
        );
        let tileLoaded = false;
        let tileErrors = 0;
        const tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        });
        tileLayer.on("tileload", () => {
          tileLoaded = true;
        });
        tileLayer.on("tileerror", () => {
          tileErrors += 1;
          if (!tileLoaded && tileErrors >= 3 && !cancelled) {
            setFailed(true);
          }
        });
        tileLayer.addTo(map);
        mapRef.current = map;
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [points]);

  // Keep markers in sync with the store list without recreating the map.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const map = mapRef.current;
      if (!map || failed) return;
      const L = await import("leaflet");
      if (cancelled) return;

      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = points.map((point) => {
        const label = point.supports_bopis ? `${point.name} (BOPIS)` : point.name;
        return L.marker([point.latitude, point.longitude])
          .addTo(map)
          .bindPopup(
            `<strong>${escapeHtml(label)}</strong><br/>${escapeHtml(point.address ?? point.code)}`,
          );
      });

      if (points.length > 0) {
        map.setView([points[0].latitude, points[0].longitude], 13);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [points, failed]);

  useEffect(() => {
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  if (failed) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-700">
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
                  href={`https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`}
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
    <div
      ref={containerRef}
      role="region"
      aria-label="Bản đồ hệ thống cửa hàng KOMA STUDIO"
      className="h-72 w-full overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 md:h-96"
    />
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
