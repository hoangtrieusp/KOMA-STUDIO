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
 * Free OpenStreetMap map (no Google Maps API cost).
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
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);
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
      if (!map) return;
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
  }, [points]);

  useEffect(() => {
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  if (failed) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        Không tải được bản đồ. Danh sách cửa hàng bên dưới vẫn đầy đủ địa chỉ.
      </p>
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
