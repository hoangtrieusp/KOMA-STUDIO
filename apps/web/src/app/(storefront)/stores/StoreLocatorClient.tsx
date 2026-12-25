"use client";

import { useEffect, useState } from "react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { StoreMap } from "./StoreMap";

type StoreLocationItem = components["schemas"]["StoreLocationItem"];

export function StoreLocatorClient() {
  const [stores, setStores] = useState<StoreLocationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadStores(coords?: { lat: number; lng: number }) {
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
      setError("Trình duyệt không hỗ trợ định vị.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void loadStores({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setError("Không lấy được vị trí hiện tại.");
      },
    );
  }

  return (
    <section className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Hệ thống cửa hàng KOMA STUDIO</h1>
          <p className="text-sm text-neutral-600">
            Mua trực tuyến, nhận tại cửa hàng (BOPIS) hoặc trải nghiệm trực tiếp tại chi nhánh.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLocateMe}
          className="inline-flex min-h-[44px] items-center rounded-md bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Tìm chi nhánh gần tôi
        </button>
      </div>

      {error ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadStores()}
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
        <div className="mb-6">
          <StoreMap
            points={stores
              .filter((s) => s.latitude != null && s.longitude != null)
              .map((s) => ({
                code: s.code,
                name: s.name,
                latitude: s.latitude as number,
                longitude: s.longitude as number,
                supports_bopis: s.supports_bopis,
                address: s.address,
              }))}
          />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {stores.map((store) => (
            <article
              key={store.code}
              className="rounded-lg border border-neutral-200 bg-white p-4 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-neutral-900">{store.name}</h2>
                <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                  {store.code}
                </span>
              </div>
              {store.supports_bopis ? (
                <p className="mt-1 text-xs font-medium text-emerald-700">
                  Hỗ trợ nhận hàng tại cửa hàng (BOPIS)
                </p>
              ) : null}
              {store.address ? (
                <p className="mt-2 text-sm text-neutral-700">{store.address}</p>
              ) : null}
              {store.opening_hours ? (
                <p className="mt-1 text-xs text-neutral-500">Giờ mở cửa: {store.opening_hours}</p>
              ) : null}
              <div className="mt-3 flex items-center justify-between text-xs">
                {typeof store.distance_km === "number" ? (
                  <span className="font-medium text-neutral-800">
                    Cách bạn khoảng {store.distance_km} km
                  </span>
                ) : (
                  <span className="text-neutral-400">
                    {store.is_hub ? "Kho trung tâm" : "Cửa hàng chính thức"}
                  </span>
                )}
                {store.latitude != null && store.longitude != null ? (
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${store.latitude}&mlon=${store.longitude}#map=16/${store.latitude}/${store.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-neutral-900 underline"
                  >
                    Xem bản đồ
                  </a>
                ) : null}
              </div>
            </article>
          ))}
        </div>
        </>
      )}
    </section>
  );
}
