"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import {
  buildGoogleMapsDirectionsUrl,
  formatOpeningHours,
  formatStoreName,
} from "@/lib/store-display";
import { StoreMap, type UserCoordinates } from "./StoreMap";

type StoreLocationItem = components["schemas"]["StoreLocationItem"];

export function StoreLocatorClient() {
  const [stores, setStores] = useState<StoreLocationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userCoords, setUserCoords] = useState<UserCoordinates | null>(null);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [selectedCity, setSelectedCity] = useState<"ALL" | "HCM" | "HN">("ALL");
  const mapSectionRef = useRef<HTMLDivElement | null>(null);

  async function loadStores(coords?: UserCoordinates) {
    setLoading(true);
    setError(null);
    try {
      const { data, error: apiErr } = await browserApi.GET("/api/v1/catalog/stores", {
        params: coords ? { query: { lat: coords.lat, lng: coords.lng } } : {},
      });
      if (apiErr || !data) {
        setError("Không tải được danh sách cửa hàng. Vui lòng thử lại sau.");
        return;
      }
      setStores(data.items);
      if (coords && data.items.length > 0) {
        const nearestRetail = data.items.find((s) => !s.is_hub) ?? data.items[0];
        setSelectedCode(nearestRetail.code);
      }
    } catch {
      setError("Không thể kết nối máy chủ cửa hàng.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    browserApi
      .GET("/api/v1/catalog/stores", { params: {} })
      .then(({ data, error: apiErr }) => {
        if (cancelled) return;
        if (apiErr || !data) {
          setError("Không tải được danh sách cửa hàng. Vui lòng thử lại sau.");
        } else {
          setStores(data.items);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Không thể kết nối máy chủ cửa hàng.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function handleLocateMe() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Trình duyệt không hỗ trợ định vị. Bạn có thể chọn khu vực bên dưới.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserCoords(coords);
        setSelectedCity("ALL");
        setLocating(false);
        void loadStores(coords);
      },
      (geoErr) => {
        setLocating(false);
        if (geoErr.code === 1) {
          setError(
            "Bạn đã từ chối quyền vị trí. Vui lòng chọn thành phố bên dưới hoặc cấp lại quyền vị trí trong cài đặt trình duyệt.",
          );
        } else if (geoErr.code === 2) {
          setError(
            "Không thể xác định tín hiệu vị trí lúc này. Hãy chọn thành phố bên dưới để xem chi nhánh gần bạn.",
          );
        } else if (geoErr.code === 3) {
          setError(
            "Hết thời gian chờ lấy vị trí (timeout). Bạn có thể thử lại hoặc chọn thành phố bên dưới.",
          );
        } else {
          setError("Không lấy được vị trí hiện tại. Vui lòng chọn thành phố bên dưới.");
        }
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function handleSelectCity(city: "ALL" | "HCM" | "HN") {
    setSelectedCity(city);
    setSelectedCode(null);
  }

  function handleFocusStore(code: string) {
    setSelectedCode(code);
    mapSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  const visibleStores = useMemo(() => {
    if (selectedCity === "ALL") return stores;
    return stores.filter((s) => {
      const haystack = `${s.code} ${s.name} ${s.address ?? ""}`.toUpperCase();
      if (selectedCity === "HCM") {
        return haystack.includes("HCM") || haystack.includes("HỒ CHÍ MINH");
      }
      return haystack.includes("HN") || haystack.includes("HÀ NỘI");
    });
  }, [stores, selectedCity]);

  const mapPoints = useMemo(
    () =>
      visibleStores
        .filter((s) => s.latitude != null && s.longitude != null)
        .map((s) => ({
          code: s.code,
          name: formatStoreName(s.code, s.name),
          latitude: s.latitude as number,
          longitude: s.longitude as number,
          supports_bopis: s.supports_bopis,
          is_hub: s.is_hub,
          address: s.address,
          opening_hours: formatOpeningHours(s.opening_hours),
        })),
    [visibleStores],
  );

  return (
    <section className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Hệ thống cửa hàng KOMA STUDIO</h1>
          <p className="text-sm text-neutral-600">
            Đặt trực tuyến, nhận nhanh tại cửa hàng hoặc ghé trải nghiệm trực tiếp tại chi nhánh.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locating}
          className="inline-flex min-h-[44px] items-center rounded-md bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60"
        >
          {locating ? "Đang xác định vị trí..." : "Tìm chi nhánh gần tôi"}
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Lọc theo khu vực">
        {(
          [
            { id: "ALL", label: "Tất cả khu vực" },
            { id: "HCM", label: "TP. Hồ Chí Minh" },
            { id: "HN", label: "Hà Nội" },
          ] as const
        ).map((city) => (
          <button
            key={city.id}
            type="button"
            aria-pressed={selectedCity === city.id}
            onClick={() => handleSelectCity(city.id)}
            className={`min-h-[38px] rounded-full border px-3.5 text-xs font-medium transition-colors ${
              selectedCity === city.id
                ? "border-neutral-900 bg-neutral-900 text-white"
                : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
            }`}
          >
            {city.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadStores(userCoords ?? undefined)}
            className="inline-flex min-h-[44px] items-center rounded-md border border-red-300 bg-white px-3.5 text-xs font-medium text-red-800 hover:bg-red-100"
          >
            Thử lại
          </button>
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-neutral-500">Đang tải danh sách chi nhánh...</p>
      ) : (
        <>
          <div ref={mapSectionRef} className="mb-6">
            <StoreMap
              points={mapPoints}
              selectedCode={selectedCode}
              userCoords={userCoords}
              onSelectStore={setSelectedCode}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {visibleStores.map((store) => {
              const displayName = formatStoreName(store.code, store.name);
              const hours = formatOpeningHours(store.opening_hours);
              const isSelected = selectedCode === store.code;
              const directionsUrl =
                store.latitude != null && store.longitude != null
                  ? buildGoogleMapsDirectionsUrl(store.latitude, store.longitude, userCoords)
                  : null;

              return (
                <article
                  key={store.code}
                  className={`rounded-lg border bg-white p-4 shadow-xs transition-colors ${
                    isSelected
                      ? "border-emerald-600 ring-1 ring-emerald-600/20"
                      : "border-neutral-200 hover:border-neutral-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-semibold text-neutral-900">{displayName}</h2>
                    <span className="shrink-0 rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                      {store.is_hub ? "Kho phân phối" : "Cửa hàng"}
                    </span>
                  </div>
                  {store.supports_bopis ? (
                    <p className="mt-1 text-xs font-medium text-emerald-700">
                      Hỗ trợ đặt trực tuyến, nhận tại cửa hàng
                    </p>
                  ) : null}
                  {store.address ? (
                    <p className="mt-2 text-sm text-neutral-700">{store.address}</p>
                  ) : null}
                  {store.phone ? (
                    <p className="mt-1 text-xs text-neutral-700">
                      Hotline:{" "}
                      <a
                        href={`tel:${store.phone.replace(/\s+/g, "")}`}
                        className="font-medium text-neutral-900 underline underline-offset-2 hover:text-emerald-700"
                      >
                        {store.phone}
                      </a>
                    </p>
                  ) : null}
                  {hours ? (
                    <p className="mt-1 text-xs text-neutral-500">Giờ mở cửa: {hours}</p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3 text-xs">
                    {typeof store.distance_km === "number" ? (
                      <span className="font-medium text-neutral-800">
                        Cách bạn khoảng {store.distance_km} km
                      </span>
                    ) : (
                      <span className="text-neutral-500">
                        {store.is_hub ? "Trung tâm phân phối" : "Cửa hàng chính thức"}
                      </span>
                    )}
                    {directionsUrl ? (
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleFocusStore(store.code)}
                          className="min-h-[36px] font-medium text-neutral-700 underline underline-offset-2 hover:text-neutral-950"
                        >
                          Xem trên bản đồ
                        </button>
                        <a
                          href={directionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[36px] items-center rounded-md bg-neutral-900 px-3 font-medium text-white hover:bg-neutral-700"
                        >
                          Chỉ đường
                        </a>
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
