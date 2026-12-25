"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle2, Download, PlusCircle, Search, SlidersHorizontal, Truck, X } from "lucide-react";

interface BalanceItem {
  variant_id: string;
  sku: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name?: string | null;
  on_hand: number;
  reserved: number;
  available: number;
}

interface BalanceList {
  items: BalanceItem[];
  total: number;
  page: number;
  page_size: number;
}

interface TransferItemOut {
  variant_id: string;
  sku: string;
  qty_requested: number;
  qty_shipped: number;
  qty_received: number;
  qty_damaged: number;
}

interface TransferOut {
  id: string;
  transfer_code: string | null;
  status: string;
  from_warehouse_id: string;
  from_warehouse_code: string;
  to_warehouse_id: string;
  to_warehouse_code: string;
  note: string;
  items: TransferItemOut[];
}

interface WarehouseOption {
  id: string;
  code: string;
  label: string;
}

const WAREHOUSE_LABELS: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Chi nhánh Quận 1",
  "HCM-TD": "Chi nhánh Thủ Đức",
  "HN-CG": "Chi nhánh Cầu Giấy",
};

const ADJUSTMENT_REASONS = [
  { value: "CYCLE_COUNT", label: "Kiểm kê định kỳ" },
  { value: "FOUND_STOCK", label: "Nhập bổ sung / tìm thấy hàng" },
  { value: "CORRECTION", label: "Điều chỉnh sai lệch sổ sách" },
  { value: "DAMAGE_QUARANTINE", label: "Cách ly hàng lỗi / hư hỏng" },
  { value: "SHRINKAGE", label: "Hao hụt / thất thoát" },
] as const;

const TRANSFER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ xuất kho",
  IN_TRANSIT: "Đang vận chuyển",
  RECEIVED: "Đã nhận đủ hàng",
  PARTIAL_RECEIVED: "Đã nhận một phần",
  CANCELLED: "Đã hủy",
};

function getWarehouseLabel(code: string, fallbackName?: string | null): string {
  return WAREHOUSE_LABELS[code] ?? fallbackName ?? code;
}

export function InventoryBrowser() {
  const searchParams = useSearchParams();
  const qpAction = searchParams.get("action");
  const qpVariantId = searchParams.get("variant_id");
  const qpSku = searchParams.get("sku") ?? "";
  const qpFromCode = searchParams.get("from") ?? "";
  const qpToCode = searchParams.get("to") ?? "";
  const qpQty = Number(searchParams.get("qty") ?? "0");
  const qpWarehouseCode = searchParams.get("warehouse") ?? "";
  const qpLowStock = searchParams.get("low_stock") === "1";

  const [data, setData] = useState<BalanceList | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [skuSearch, setSkuSearch] = useState(qpSku);
  const [selectedWarehouseCode, setSelectedWarehouseCode] = useState(qpWarehouseCode);
  const [lowStockOnly, setLowStockOnly] = useState(qpLowStock);
  const [activeVariantFilter, setActiveVariantFilter] = useState<string | null>(qpVariantId);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Transfer modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferVariantId, setTransferVariantId] = useState(qpVariantId ?? "");
  const [transferSku, setTransferSku] = useState(qpSku);
  const [transferFromId, setTransferFromId] = useState("");
  const [transferToId, setTransferToId] = useState("");
  const [transferQty, setTransferQty] = useState(qpQty > 0 ? qpQty : 5);
  const [transferNote, setTransferNote] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [activeTransfer, setActiveTransfer] = useState<TransferOut | null>(null);
  const [didAutoOpenTransfer, setDidAutoOpenTransfer] = useState(false);

  // Adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<BalanceItem | null>(null);
  const [adjustDelta, setAdjustDelta] = useState(5);
  const [adjustReason, setAdjustReason] = useState<(typeof ADJUSTMENT_REASONS)[number]["value"]>("FOUND_STOCK");
  const [adjustNote, setAdjustNote] = useState("");
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const load = useCallback(
    async (targetPage: number, variantIdFilter: string | null) => {
      setError(null);
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(targetPage),
          page_size: "100",
        });
        if (variantIdFilter) {
          qs.set("variant_id", variantIdFilter);
        }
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
        const payload = (await res.json()) as BalanceList;
        setData(payload);

        setWarehouses((prev) => {
          const map = new Map<string, WarehouseOption>(prev.map((w) => [w.id, w]));
          for (const item of payload.items) {
            if (!map.has(item.warehouse_id)) {
              map.set(item.warehouse_id, {
                id: item.warehouse_id,
                code: item.warehouse_code,
                label: getWarehouseLabel(item.warehouse_code, item.warehouse_name),
              });
            }
          }
          return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, "vi"));
        });
      } catch {
        setError("Không thể kết nối máy chủ.");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void load(page, activeVariantFilter), 0);
    return () => window.clearTimeout(timer);
  }, [load, page, activeVariantFilter]);

  useEffect(() => {
    if (didAutoOpenTransfer || qpAction !== "transfer" || !qpVariantId || warehouses.length === 0) {
      return;
    }
    const fromWh = warehouses.find((w) => w.code === qpFromCode);
    const toWh = warehouses.find((w) => w.code === qpToCode);
    const timer = window.setTimeout(() => {
      setTransferVariantId(qpVariantId);
      setTransferSku(qpSku);
      setTransferFromId(fromWh?.id ?? warehouses[0]?.id ?? "");
      setTransferToId(toWh?.id ?? warehouses.find((w) => w.id !== fromWh?.id)?.id ?? "");
      setTransferQty(qpQty > 0 ? qpQty : 5);
      setTransferNote(
        qpFromCode && qpToCode
          ? `Điều chuyển theo đề xuất BI từ ${getWarehouseLabel(qpFromCode)} sang ${getWarehouseLabel(qpToCode)}`
          : "Điều chuyển tồn kho nội bộ",
      );
      setActiveTransfer(null);
      setTransferError(null);
      setTransferModalOpen(true);
      setDidAutoOpenTransfer(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [didAutoOpenTransfer, qpAction, qpVariantId, qpSku, qpFromCode, qpToCode, qpQty, warehouses]);

  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = skuSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedWarehouseCode && item.warehouse_code !== selectedWarehouseCode) return false;
      if (lowStockOnly && item.available >= 5) return false;
      if (q) {
        const whLabel = getWarehouseLabel(item.warehouse_code, item.warehouse_name).toLowerCase();
        if (
          !item.sku.toLowerCase().includes(q) &&
          !item.warehouse_code.toLowerCase().includes(q) &&
          !whLabel.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [data, skuSearch, selectedWarehouseCode, lowStockOnly]);

  function openTransferForRow(item: BalanceItem) {
    const otherWh = warehouses.find((w) => w.id !== item.warehouse_id);
    setTransferVariantId(item.variant_id);
    setTransferSku(item.sku);
    setTransferFromId(item.warehouse_id);
    setTransferToId(otherWh?.id ?? "");
    setTransferQty(Math.max(1, Math.min(item.available || 1, 5)));
    setTransferNote(`Điều chuyển mã ${item.sku}`);
    setTransferError(null);
    setActiveTransfer(null);
    setTransferModalOpen(true);
  }

  function openAdjustForRow(item: BalanceItem) {
    setAdjustTarget(item);
    setAdjustDelta(5);
    setAdjustReason("FOUND_STOCK");
    setAdjustNote("");
    setAdjustError(null);
  }

  async function handleCreateTransfer(e: React.FormEvent) {
    e.preventDefault();
    setTransferError(null);
    if (!transferVariantId || !transferFromId || !transferToId) {
      setTransferError("Vui lòng chọn đầy đủ sản phẩm, kho xuất và kho nhận.");
      return;
    }
    if (transferFromId === transferToId) {
      setTransferError("Kho xuất và kho nhận không được trùng nhau.");
      return;
    }
    if (!Number.isInteger(transferQty) || transferQty < 1) {
      setTransferError("Số lượng điều chuyển phải là số nguyên lớn hơn 0.");
      return;
    }

    setTransferBusy(true);
    try {
      const res = await fetch("/api/backend/api/v1/inventory/transfers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `trf-${transferVariantId}-${Date.now()}`,
        },
        credentials: "include",
        body: JSON.stringify({
          from_warehouse_id: transferFromId,
          to_warehouse_id: transferToId,
          items: [{ variant_id: transferVariantId, qty: transferQty }],
          note: transferNote.trim(),
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | TransferOut
        | { detail?: string; message?: string; error?: { message?: string } }
        | null;
      if (!res.ok) {
        const msg =
          (body && "error" in body && body.error?.message) ||
          (body && "detail" in body && body.detail) ||
          (body && "message" in body && body.message) ||
          "Không thể tạo phiếu điều chuyển. Vui lòng kiểm tra tồn khả dụng tại kho xuất.";
        setTransferError(String(msg));
        return;
      }
      setActiveTransfer(body as TransferOut);
      setNotice("Đã tạo phiếu điều chuyển kho thành công.");
      void load(page, activeVariantFilter);
    } catch {
      setTransferError("Không thể kết nối máy chủ.");
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleTransferStep(step: "dispatch" | "receive") {
    if (!activeTransfer) return;
    setTransferBusy(true);
    setTransferError(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/inventory/transfers/${encodeURIComponent(activeTransfer.id)}/${step}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({}),
        },
      );
      const body = (await res.json().catch(() => null)) as
        | TransferOut
        | { detail?: string; error?: { message?: string } }
        | null;
      if (!res.ok) {
        const msg =
          (body && "error" in body && body.error?.message) ||
          (body && "detail" in body && body.detail) ||
          "Không thể cập nhật trạng thái phiếu điều chuyển.";
        setTransferError(String(msg));
        return;
      }
      setActiveTransfer(body as TransferOut);
      setNotice(
        step === "dispatch"
          ? "Đã xác nhận xuất kho thành công."
          : "Đã xác nhận nhận hàng và cộng tồn kho đích thành công.",
      );
      void load(page, activeVariantFilter);
    } catch {
      setTransferError("Không thể kết nối máy chủ.");
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleAdjustmentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    setAdjustError(null);
    if (!Number.isInteger(adjustDelta) || adjustDelta === 0) {
      setAdjustError("Số lượng điều chỉnh phải là số nguyên khác 0 (dương để tăng, âm để giảm).");
      return;
    }

    setAdjustBusy(true);
    try {
      const res = await fetch("/api/backend/api/v1/inventory/adjustments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `adj-${adjustTarget.variant_id}-${adjustTarget.warehouse_id}-${Date.now()}`,
        },
        credentials: "include",
        body: JSON.stringify({
          warehouse_id: adjustTarget.warehouse_id,
          variant_id: adjustTarget.variant_id,
          delta_qty: adjustDelta,
          reason_code: adjustReason,
          note: adjustNote.trim(),
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { detail?: string; error?: { message?: string } }
        | null;
      if (!res.ok) {
        const msg =
          body?.error?.message ||
          body?.detail ||
          "Không thể điều chỉnh tồn kho. Vui lòng kiểm tra lại số lượng.";
        setAdjustError(String(msg));
        return;
      }
      setNotice(
        `Đã điều chỉnh tồn kho mã ${adjustTarget.sku} (${adjustDelta > 0 ? `+${adjustDelta}` : adjustDelta}) tại ${getWarehouseLabel(adjustTarget.warehouse_code)}.`,
      );
      setAdjustTarget(null);
      void load(page, activeVariantFilter);
    } catch {
      setAdjustError("Không thể kết nối máy chủ.");
    } finally {
      setAdjustBusy(false);
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
            <input
              type="search"
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              placeholder="Tìm mã SKU hoặc tên kho..."
              className="min-h-[36px] w-56 rounded-lg border border-stone-200 bg-stone-50/70 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-400 focus:bg-white focus:outline-none"
            />
          </label>

          <select
            aria-label="Lọc theo kho hoặc chi nhánh"
            value={selectedWarehouseCode}
            onChange={(e) => setSelectedWarehouseCode(e.target.value)}
            className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2.5 text-xs text-stone-800 focus:border-stone-400 focus:outline-none"
          >
            <option value="">Tất cả kho và chi nhánh</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.code}>
                {w.label} ({w.code})
              </option>
            ))}
          </select>

          <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-lg border border-stone-200 px-3 text-xs font-medium text-stone-700 hover:bg-stone-50">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded"
            />
            Chỉ hiện hàng sắp hết (&lt; 5)
          </label>

          {activeVariantFilter ? (
            <button
              type="button"
              onClick={() => {
                setActiveVariantFilter(null);
                setSkuSearch("");
              }}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-stone-100 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-200"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Xem tất cả mã hàng
            </button>
          ) : null}
        </div>

        <a
          href="/api/analytics/export/transfers"
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Xuất CSV đề xuất chuyển kho
        </a>
      </div>

      {notice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 hover:text-emerald-950">
            Đóng
          </button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-stone-500">Đang tải tồn kho…</p>
      ) : filteredItems.length === 0 ? (
        <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Không có dòng tồn kho nào khớp với bộ lọc hiện tại.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[700px] text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50/70 text-left text-xs text-stone-500">
                <th className="px-4 py-2.5 font-medium">Mã SKU</th>
                <th className="px-4 py-2.5 font-medium">Kho / Chi nhánh</th>
                <th className="px-4 py-2.5 text-right font-medium">Tồn thực</th>
                <th className="px-4 py-2.5 text-right font-medium">Đang giữ chỗ</th>
                <th className="px-4 py-2.5 text-right font-medium">Khả dụng</th>
                <th className="px-4 py-2.5 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredItems.map((item) => (
                <tr
                  key={`${item.variant_id}-${item.warehouse_id}`}
                  className="hover:bg-stone-50/70"
                >
                  <td className="px-4 py-2.5 font-mono text-xs font-medium text-stone-900">
                    {item.sku}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-stone-800">
                    {getWarehouseLabel(item.warehouse_code, item.warehouse_name)}
                    <span className="ml-1.5 font-mono text-[11px] text-stone-400">
                      ({item.warehouse_code})
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-stone-700">
                    {item.on_hand}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-stone-500">
                    {item.reserved}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                      item.available <= 0
                        ? "text-red-600"
                        : item.available < 5
                          ? "text-amber-600"
                          : "text-emerald-700"
                    }`}
                  >
                    {item.available}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={item.available <= 0 || warehouses.length < 2}
                        onClick={() => openTransferForRow(item)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-900 bg-stone-900 px-2.5 text-[11px] font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Truck className="h-3 w-3" aria-hidden="true" />
                        Điều chuyển
                      </button>
                      <button
                        type="button"
                        onClick={() => openAdjustForRow(item)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
                      >
                        <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                        Điều chỉnh
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
          <p>
            Hiển thị <strong className="font-mono text-stone-800">{filteredItems.length}</strong> /{" "}
            <strong className="font-mono text-stone-800">{data.total}</strong> dòng tồn kho (Trang {page}/{totalPages})
          </p>
          {totalPages > 1 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
              >
                Trang trước
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
              >
                Trang sau
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Modal: Tạo và xử lý phiếu điều chuyển kho */}
      {transferModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="transfer-modal-title"
          onClick={() => setTransferModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="transfer-modal-title" className="text-base font-semibold text-stone-900">
                  Phiếu điều chuyển kho nội bộ
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Mã hàng: <span className="font-mono font-medium text-stone-800">{transferSku || transferVariantId}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {transferError ? (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
                {transferError}
              </p>
            ) : null}

            {activeTransfer ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-950">
                      Mã phiếu: {activeTransfer.transfer_code ?? activeTransfer.id.slice(0, 8)}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-emerald-800 border border-emerald-200">
                      {TRANSFER_STATUS_LABELS[activeTransfer.status] ?? activeTransfer.status}
                    </span>
                  </div>
                  <p className="mt-2 flex items-center gap-1.5 text-stone-700">
                    <span>{getWarehouseLabel(activeTransfer.from_warehouse_code)}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                    <span className="font-medium text-stone-900">
                      {getWarehouseLabel(activeTransfer.to_warehouse_code)}
                    </span>
                  </p>
                  {activeTransfer.items.map((it) => (
                    <p key={it.variant_id} className="mt-1 font-mono text-stone-600">
                      {it.sku}: Yêu cầu {it.qty_requested} · Đã xuất {it.qty_shipped} · Đã nhận {it.qty_received}
                    </p>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {activeTransfer.status === "PENDING" ? (
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={() => void handleTransferStep("dispatch")}
                      className="min-h-[38px] rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                    >
                      {transferBusy ? "Đang xử lý…" : "Xác nhận xuất kho"}
                    </button>
                  ) : null}
                  {activeTransfer.status === "IN_TRANSIT" ? (
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={() => void handleTransferStep("receive")}
                      className="min-h-[38px] rounded-lg bg-emerald-700 px-4 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                    >
                      {transferBusy ? "Đang xử lý…" : "Xác nhận kho đích đã nhận hàng"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setTransferModalOpen(false)}
                    className="min-h-[38px] rounded-lg border border-stone-300 px-4 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleCreateTransfer(e)} className="mt-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-stone-700">
                    Kho xuất hàng
                    <select
                      value={transferFromId}
                      onChange={(e) => setTransferFromId(e.target.value)}
                      required
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900"
                    >
                      <option value="">Chọn kho xuất</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.label} ({w.code})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-medium text-stone-700">
                    Kho nhận hàng
                    <select
                      value={transferToId}
                      onChange={(e) => setTransferToId(e.target.value)}
                      required
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900"
                    >
                      <option value="">Chọn kho nhận</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.label} ({w.code})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block text-xs font-medium text-stone-700">
                  Số lượng điều chuyển
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    required
                    value={transferQty}
                    onChange={(e) => setTransferQty(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs text-stone-900"
                  />
                </label>

                <label className="block text-xs font-medium text-stone-700">
                  Ghi chú vận hành
                  <input
                    type="text"
                    maxLength={300}
                    value={transferNote}
                    onChange={(e) => setTransferNote(e.target.value)}
                    placeholder="Ví dụ: Bổ sung size M cho chi nhánh Quận 1"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs text-stone-900"
                  />
                </label>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setTransferModalOpen(false)}
                    className="min-h-[38px] rounded-lg border border-stone-300 px-4 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={transferBusy}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                  >
                    <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    {transferBusy ? "Đang tạo phiếu…" : "Tạo phiếu điều chuyển"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}

      {/* Modal: Điều chỉnh số lượng tồn kho */}
      {adjustTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adjust-modal-title"
          onClick={() => setAdjustTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="adjust-modal-title" className="text-base font-semibold text-stone-900">
                  Điều chỉnh tồn kho
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  <span className="font-mono font-medium text-stone-800">{adjustTarget.sku}</span> ·{" "}
                  {getWarehouseLabel(adjustTarget.warehouse_code)} (Hiện có: {adjustTarget.available})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {adjustError ? (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
                {adjustError}
              </p>
            ) : null}

            <form onSubmit={(e) => void handleAdjustmentSubmit(e)} className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-stone-700">
                Số lượng thay đổi (số dương để tăng, số âm để giảm)
                <input
                  type="number"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs text-stone-900"
                />
              </label>

              <label className="block text-xs font-medium text-stone-700">
                Lý do điều chỉnh
                <select
                  value={adjustReason}
                  onChange={(e) =>
                    setAdjustReason(e.target.value as (typeof ADJUSTMENT_REASONS)[number]["value"])
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900"
                >
                  {ADJUSTMENT_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-stone-700">
                Ghi chú kiểm kê
                <input
                  type="text"
                  maxLength={300}
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Ví dụ: Nhập bổ sung đợt hàng tuần 4"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs text-stone-900"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="min-h-[38px] rounded-lg border border-stone-300 px-4 text-xs font-medium text-stone-700 hover:bg-stone-100"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={adjustBusy}
                  className="min-h-[38px] rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                >
                  {adjustBusy ? "Đang lưu…" : "Xác nhận điều chỉnh"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
