"use client";

import { useCallback, useEffect, useState } from "react";

interface BalanceItem {
  variant_id: string;
  sku: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  on_hand: number;
  reserved: number;
  available: number;
}

interface BalanceList {
  items: BalanceItem[];
  total: number;
}

export function InventoryBrowser() {
  const [data, setData] = useState<BalanceList | null>(null);
  const [loading, setLoading] = useState(true);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (lowStock: boolean) => {
    setError(null);
    try {
      const qs = new URLSearchParams({ page: "1", page_size: "50" });
      if (lowStock) qs.set("low_stock_only", "true");
      const res = await fetch(`/api/backend/api/v1/inventory/balances?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        setError("Phiên quản trị không hợp lệ. Vui lòng đăng nhập lại.");
        return;
      }
      if (!res.ok) {
        setError("Không tải được dữ liệu tồn kho.");
        return;
      }
      setData((await res.json()) as BalanceList);
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(false), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function handleToggleLowStock() {
    const next = !lowStockOnly;
    setLowStockOnly(next);
    setLoading(true);
    void load(next);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs font-medium text-stone-600">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={handleToggleLowStock}
            className="h-4 w-4"
          />
          Chỉ hiện sản phẩm sắp hết
        </label>
        <a
          href="/api/analytics/export/transfers"
          className="inline-flex min-h-[36px] items-center rounded-lg border border-stone-300 px-3 text-xs font-medium hover:bg-stone-100"
        >
          Xuất CSV phiếu chuyển kho
        </a>
      </div>

      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-stone-500">Đang tải tồn kho…</p>
      ) : !data || data.items.length === 0 ? (
        <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Không có dữ liệu tồn kho phù hợp.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                <th className="px-4 py-2 font-medium">SKU</th>
                <th className="px-4 py-2 font-medium">Kho / Chi nhánh</th>
                <th className="px-4 py-2 text-right font-medium">Tồn thực</th>
                <th className="px-4 py-2 text-right font-medium">Giữ chỗ</th>
                <th className="px-4 py-2 text-right font-medium">Khả dụng</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr
                  key={`${item.variant_id}-${item.warehouse_id}`}
                  className="border-b border-stone-100 last:border-0"
                >
                  <td className="px-4 py-2 font-mono text-xs">{item.sku}</td>
                  <td className="px-4 py-2 text-xs">
                    {item.warehouse_name}
                    <span className="ml-1 text-stone-400">({item.warehouse_code})</span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{item.on_hand}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-stone-500">
                    {item.reserved}
                  </td>
                  <td
                    className={`px-4 py-2 text-right font-semibold tabular-nums ${
                      item.available <= 0
                        ? "text-red-600"
                        : item.available < 5
                          ? "text-amber-600"
                          : "text-emerald-700"
                    }`}
                  >
                    {item.available}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data ? (
        <p className="text-[11px] text-stone-400">{data.total} dòng tồn kho</p>
      ) : null}
    </div>
  );
}
