"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  PlusCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Truck,
  X,
} from "lucide-react";

type TabMode = "balances" | "transfers";
type StockStatusFilter = "" | "ALERT" | "LOW_STOCK" | "OUT_OF_STOCK" | "IN_STOCK";
type AdjustInputMode = "actual" | "delta";

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
  label: string;
  is_hub: boolean;
}

interface BalanceItem {
  variant_id: string;
  sku: string;
  product_name?: string | null;
  color?: string | null;
  size?: string | null;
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
  created_at: string;
  shipped_at?: string | null;
  received_at?: string | null;
  items: TransferItemOut[];
}

interface TransferList {
  items: TransferOut[];
  total: number;
  page: number;
  page_size: number;
}

interface ReceiveLineDraft {
  variant_id: string;
  sku: string;
  qty_shipped: number;
  qty_received: number;
  qty_damaged: number;
}

const WAREHOUSE_LABELS: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Chi nhánh Quận 1",
  "HCM-TD": "Chi nhánh Thủ Đức",
  "HN-CG": "Chi nhánh Cầu Giấy",
  "DN-HC": "Chi nhánh Hải Châu",
};

const STOCK_STATUS_PILLS: Array<{ value: StockStatusFilter; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "ALERT", label: "Cần nhập (< 5)" },
  { value: "LOW_STOCK", label: "Sắp hết (1–4)" },
  { value: "OUT_OF_STOCK", label: "Hết hàng (= 0)" },
  { value: "IN_STOCK", label: "Đủ hàng (≥ 5)" },
];

const TRANSFER_STATUS_PILLS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tất cả phiếu" },
  { value: "DRAFT", label: "Chờ xuất kho" },
  { value: "IN_TRANSIT", label: "Đang vận chuyển" },
  { value: "RECEIVED", label: "Đã nhận đủ" },
  { value: "PARTIAL_RECEIVED", label: "Nhận một phần" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const ADJUSTMENT_REASONS = [
  {
    value: "CYCLE_COUNT",
    label: "Kiểm kê định kỳ",
    sign: "both" as const,
    hint: "Cho phép tăng hoặc giảm theo số đếm thực tế tại kho.",
  },
  {
    value: "FOUND_STOCK",
    label: "Nhập bổ sung / tìm thấy hàng",
    sign: "positive" as const,
    hint: "Chỉ áp dụng cho điều chỉnh tăng (+).",
  },
  {
    value: "CORRECTION",
    label: "Điều chỉnh sai lệch sổ sách",
    sign: "both" as const,
    hint: "Cho phép tăng hoặc giảm, nên ghi rõ chứng từ đối chiếu.",
  },
  {
    value: "DAMAGE_QUARANTINE",
    label: "Cách ly hàng lỗi / hư hỏng",
    sign: "negative" as const,
    hint: "Chỉ áp dụng cho điều chỉnh giảm (−), chuyển sang kho cách ly.",
  },
  {
    value: "SHRINKAGE",
    label: "Hao hụt / thất thoát",
    sign: "negative" as const,
    hint: "Chỉ áp dụng cho điều chỉnh giảm (−).",
  },
] as const;

type AdjustmentReasonValue = (typeof ADJUSTMENT_REASONS)[number]["value"];

const TRANSFER_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Chờ xuất kho",
  PENDING: "Chờ xuất kho",
  IN_TRANSIT: "Đang vận chuyển",
  RECEIVED: "Đã nhận đủ hàng",
  PARTIAL_RECEIVED: "Nhận một phần",
  CANCELLED: "Đã hủy",
};

const TRANSFER_STATUS_BADGE: Record<string, string> = {
  DRAFT: "border-amber-200 bg-amber-50 text-amber-800",
  PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  IN_TRANSIT: "border-sky-200 bg-sky-50 text-sky-800",
  RECEIVED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  PARTIAL_RECEIVED: "border-orange-200 bg-orange-50 text-orange-800",
  CANCELLED: "border-stone-200 bg-stone-100 text-stone-600",
};

function getWarehouseLabel(code: string, fallbackName?: string | null): string {
  return WAREHOUSE_LABELS[code] ?? fallbackName ?? code;
}

function formatViNumber(value: number): string {
  return value.toLocaleString("vi-VN");
}

function formatDateTimeVi(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${min} ${dd}/${mm}/${yyyy}`;
}

function translateApiError(raw: string, fallback: string): string {
  if (!raw) return fallback;
  if (raw.includes("SHRINKAGE_REQUIRES_NEGATIVE_DELTA")) {
    return "Lý do Hao hụt / thất thoát chỉ chấp nhận số lượng giảm (số âm).";
  }
  if (raw.includes("DAMAGE_QUARANTINE_REQUIRES_NEGATIVE_DELTA")) {
    return "Lý do Cách ly hàng lỗi / hư hỏng chỉ chấp nhận số lượng giảm (số âm).";
  }
  if (raw.includes("FOUND_STOCK_REQUIRES_POSITIVE_DELTA")) {
    return "Lý do Nhập bổ sung / tìm thấy hàng chỉ chấp nhận số lượng tăng (số dương).";
  }
  if (raw.includes("INSUFFICIENT_STOCK")) {
    return "Tồn khả dụng tại kho không đủ để thực hiện thao tác này.";
  }
  if (raw.includes("TRANSFER_INVALID_STATUS")) {
    return "Trạng thái phiếu điều chuyển không hợp lệ cho thao tác này.";
  }
  if (raw.includes("Warehouse is outside your branch scope") || raw.includes("assigned store branch")) {
    return "Tài khoản của bạn chỉ được phép thao tác trên chi nhánh được phân quyền.";
  }
  if (raw.includes("Source and destination must differ")) {
    return "Kho xuất và kho nhận không được trùng nhau.";
  }
  return raw;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function stockBadge(available: number): { label: string; className: string } {
  if (available <= 0) {
    return { label: "Hết hàng", className: "border-red-200 bg-red-50 text-red-700" };
  }
  if (available < 5) {
    return { label: "Sắp hết", className: "border-amber-200 bg-amber-50 text-amber-800" };
  }
  return { label: "Đủ hàng", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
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

  const [tab, setTab] = useState<TabMode>("balances");
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);

  // Balances tab state
  const [balanceData, setBalanceData] = useState<BalanceList | null>(null);
  const [balancePage, setBalancePage] = useState(1);
  const [searchInput, setSearchInput] = useState(qpSku);
  const [appliedSearch, setAppliedSearch] = useState(qpSku);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState("");
  const [pendingWarehouseCode, setPendingWarehouseCode] = useState(qpWarehouseCode);
  const [stockStatus, setStockStatus] = useState<StockStatusFilter>(qpLowStock ? "ALERT" : "");
  const [activeVariantFilter, setActiveVariantFilter] = useState<string | null>(qpVariantId);

  // Transfers tab state
  const [transferData, setTransferData] = useState<TransferList | null>(null);
  const [transferPage, setTransferPage] = useState(1);
  const [transferStatusFilter, setTransferStatusFilter] = useState("");
  const [rowActionBusyId, setRowActionBusyId] = useState<string | null>(null);

  // Shared UI state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const reqSeqRef = useRef(0);

  // Transfer modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferVariantId, setTransferVariantId] = useState(qpVariantId ?? "");
  const [transferSku, setTransferSku] = useState(qpSku);
  const [transferProductName, setTransferProductName] = useState<string | null>(null);
  const [transferSourceAvailable, setTransferSourceAvailable] = useState<number | null>(null);
  const [transferFromId, setTransferFromId] = useState("");
  const [transferToId, setTransferToId] = useState("");
  const [transferQty, setTransferQty] = useState(qpQty > 0 ? qpQty : 5);
  const [transferNote, setTransferNote] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [activeTransfer, setActiveTransfer] = useState<TransferOut | null>(null);
  const [didAutoOpenTransfer, setDidAutoOpenTransfer] = useState(false);

  // Receiving inspection modal state
  const [receiveTarget, setReceiveTarget] = useState<TransferOut | null>(null);
  const [receiveLines, setReceiveLines] = useState<ReceiveLineDraft[]>([]);
  const [receiveNote, setReceiveNote] = useState("");
  const [receiveBusy, setReceiveBusy] = useState(false);
  const [receiveError, setReceiveError] = useState<string | null>(null);

  // Adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<BalanceItem | null>(null);
  const [adjustMode, setAdjustMode] = useState<AdjustInputMode>("actual");
  const [adjustActual, setAdjustActual] = useState(0);
  const [adjustDelta, setAdjustDelta] = useState(5);
  const [adjustReason, setAdjustReason] = useState<AdjustmentReasonValue>("CYCLE_COUNT");
  const [adjustNote, setAdjustNote] = useState("");
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  // 1. Fetch all physical warehouses once on mount
  useEffect(() => {
    let active = true;
    async function loadWarehouses() {
      try {
        const res = await fetch("/api/backend/api/v1/inventory/warehouses", {
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok || !active) return;
        const payload = (await res.json()) as {
          items: Array<{ id: string; code: string; name: string; is_hub: boolean }>;
        };
        if (!active) return;
        const mapped: WarehouseOption[] = payload.items.map((w) => ({
          id: w.id,
          code: w.code,
          name: w.name,
          label: getWarehouseLabel(w.code, w.name),
          is_hub: w.is_hub,
        }));
        setWarehouses(mapped);
        if (pendingWarehouseCode) {
          const match = mapped.find((w) => w.code === pendingWarehouseCode);
          if (match) {
            setSelectedWarehouseId(match.id);
          }
          setPendingWarehouseCode("");
        }
      } catch {
        // Fallback: warehouses populate from balance items
      }
    }
    void loadWarehouses();
    return () => {
      active = false;
    };
  }, [pendingWarehouseCode]);

  // 2. Load balances (server-side filtering)
  const loadBalances = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setError(null);
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(balancePage),
        page_size: "50",
      });
      if (selectedWarehouseId) qs.set("warehouse_id", selectedWarehouseId);
      if (activeVariantFilter) qs.set("variant_id", activeVariantFilter);
      if (appliedSearch.trim()) qs.set("q", appliedSearch.trim());
      if (stockStatus) qs.set("stock_status", stockStatus);

      const res = await fetch(`/api/backend/api/v1/inventory/balances?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (seq !== reqSeqRef.current) return;
      if (res.status === 401 || res.status === 403) {
        setError("Phiên quản trị không hợp lệ hoặc ngoài phạm vi chi nhánh. Vui lòng đăng nhập lại.");
        setBalanceData(null);
        return;
      }
      if (!res.ok) {
        setError("Không tải được dữ liệu tồn kho.");
        return;
      }
      const payload = (await res.json()) as BalanceList;
      if (seq !== reqSeqRef.current) return;
      setBalanceData(payload);

      setWarehouses((prev) => {
        if (prev.length >= 2) return prev;
        const map = new Map<string, WarehouseOption>(prev.map((w) => [w.id, w]));
        for (const item of payload.items) {
          if (!map.has(item.warehouse_id)) {
            map.set(item.warehouse_id, {
              id: item.warehouse_id,
              code: item.warehouse_code,
              name: item.warehouse_name ?? item.warehouse_code,
              label: getWarehouseLabel(item.warehouse_code, item.warehouse_name),
              is_hub: item.warehouse_code.startsWith("HUB"),
            });
          }
        }
        return Array.from(map.values()).sort((a, b) =>
          a.is_hub !== b.is_hub ? (a.is_hub ? -1 : 1) : a.label.localeCompare(b.label, "vi"),
        );
      });
    } catch {
      if (seq === reqSeqRef.current) {
        setError("Không thể kết nối máy chủ.");
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [balancePage, selectedWarehouseId, activeVariantFilter, appliedSearch, stockStatus]);

  // 3. Load transfers (server-side)
  const loadTransfers = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setError(null);
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(transferPage),
        page_size: "20",
      });
      if (transferStatusFilter) qs.set("status", transferStatusFilter);

      const res = await fetch(`/api/backend/api/v1/inventory/transfers?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (seq !== reqSeqRef.current) return;
      if (res.status === 401 || res.status === 403) {
        setError("Phiên quản trị không hợp lệ. Vui lòng đăng nhập lại.");
        setTransferData(null);
        return;
      }
      if (!res.ok) {
        setError("Không tải được danh sách phiếu điều chuyển.");
        return;
      }
      const payload = (await res.json()) as TransferList;
      if (seq !== reqSeqRef.current) return;
      setTransferData(payload);
    } catch {
      if (seq === reqSeqRef.current) {
        setError("Không thể kết nối máy chủ.");
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [transferPage, transferStatusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (tab === "balances") {
        void loadBalances();
      } else {
        void loadTransfers();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [tab, loadBalances, loadTransfers]);

  // Auto-open transfer modal from deep link (?action=transfer&...)
  useEffect(() => {
    if (didAutoOpenTransfer || qpAction !== "transfer" || !qpVariantId || warehouses.length === 0) {
      return;
    }
    const fromWh = warehouses.find((w) => w.code === qpFromCode);
    const toWh = warehouses.find((w) => w.code === qpToCode);
    const timer = window.setTimeout(() => {
      setTransferVariantId(qpVariantId);
      setTransferSku(qpSku);
      setTransferProductName(null);
      setTransferSourceAvailable(null);
      setTransferFromId(fromWh?.id ?? warehouses[0]?.id ?? "");
      setTransferToId(toWh?.id ?? warehouses.find((w) => w.id !== fromWh?.id)?.id ?? "");
      setTransferQty(qpQty > 0 ? qpQty : 5);
      setTransferNote(
        qpFromCode && qpToCode
          ? `Điều chuyển theo đề xuất từ ${getWarehouseLabel(qpFromCode)} sang ${getWarehouseLabel(qpToCode)}`
          : "Điều chuyển tồn kho nội bộ",
      );
      setActiveTransfer(null);
      setTransferError(null);
      setTransferModalOpen(true);
      setDidAutoOpenTransfer(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [didAutoOpenTransfer, qpAction, qpVariantId, qpSku, qpFromCode, qpToCode, qpQty, warehouses]);

  const balanceItems = useMemo(() => balanceData?.items ?? [], [balanceData]);
  const balanceTotal = balanceData?.total ?? 0;
  const balanceTotalPages = balanceData
    ? Math.max(1, Math.ceil(balanceData.total / balanceData.page_size))
    : 1;

  const transferItems = useMemo(() => transferData?.items ?? [], [transferData]);
  const transferTotal = transferData?.total ?? 0;
  const transferTotalPages = transferData
    ? Math.max(1, Math.ceil(transferData.total / transferData.page_size))
    : 1;

  const balanceKpis = useMemo(() => {
    let totalOnHand = 0;
    let totalReserved = 0;
    let alertCount = 0;
    let outCount = 0;
    for (const it of balanceItems) {
      totalOnHand += it.on_hand;
      totalReserved += it.reserved;
      if (it.available <= 0) {
        outCount += 1;
        alertCount += 1;
      } else if (it.available < 5) {
        alertCount += 1;
      }
    }
    return { totalOnHand, totalReserved, alertCount, outCount };
  }, [balanceItems]);

  const transferKpis = useMemo(() => {
    let draftCount = 0;
    let inTransitCount = 0;
    let receivedCount = 0;
    for (const trf of transferItems) {
      if (trf.status === "DRAFT" || trf.status === "PENDING") draftCount += 1;
      else if (trf.status === "IN_TRANSIT") inTransitCount += 1;
      else if (trf.status === "RECEIVED" || trf.status === "PARTIAL_RECEIVED") receivedCount += 1;
    }
    return { draftCount, inTransitCount, receivedCount };
  }, [transferItems]);

  function handleSwitchTab(next: TabMode) {
    if (next === tab) return;
    reqSeqRef.current += 1;
    setError(null);
    setLoading(true);
    setTab(next);
  }

  function openTransferForRow(item: BalanceItem) {
    const otherWh = warehouses.find((w) => w.id !== item.warehouse_id);
    setTransferVariantId(item.variant_id);
    setTransferSku(item.sku);
    setTransferProductName(item.product_name ?? null);
    setTransferSourceAvailable(item.available);
    setTransferFromId(item.warehouse_id);
    setTransferToId(otherWh?.id ?? "");
    setTransferQty(Math.max(1, Math.min(item.available || 1, 5)));
    setTransferNote(`Điều chuyển mã ${item.sku}`);
    setTransferError(null);
    setActiveTransfer(null);
    setTransferModalOpen(true);
  }

  function openReceiveModal(trf: TransferOut) {
    setReceiveTarget(trf);
    setReceiveLines(
      trf.items.map((it) => ({
        variant_id: it.variant_id,
        sku: it.sku,
        qty_shipped: it.qty_shipped || it.qty_requested,
        qty_received: it.qty_shipped || it.qty_requested,
        qty_damaged: 0,
      })),
    );
    setReceiveNote("");
    setReceiveError(null);
  }

  function openAdjustForRow(item: BalanceItem) {
    setAdjustTarget(item);
    setAdjustReason("CYCLE_COUNT");
    setAdjustMode("actual");
    setAdjustActual(item.on_hand);
    setAdjustDelta(0);
    setAdjustNote("");
    setAdjustError(null);
  }

  const selectedReasonMeta = useMemo(
    () => ADJUSTMENT_REASONS.find((r) => r.value === adjustReason) ?? ADJUSTMENT_REASONS[0],
    [adjustReason],
  );

  function handleReasonChange(nextReason: AdjustmentReasonValue) {
    setAdjustReason(nextReason);
    setAdjustError(null);
    const meta = ADJUSTMENT_REASONS.find((r) => r.value === nextReason);
    if (!meta || !adjustTarget) return;

    if (meta.sign === "positive") {
      setAdjustMode("delta");
      setAdjustDelta((prev) => (prev > 0 ? prev : Math.max(1, Math.abs(prev) || 5)));
    } else if (meta.sign === "negative") {
      setAdjustMode("delta");
      setAdjustDelta((prev) => (prev < 0 ? prev : -Math.max(1, Math.abs(prev) || 1)));
    } else {
      setAdjustActual(adjustTarget.on_hand);
    }
  }

  const computedDelta = useMemo(() => {
    if (!adjustTarget) return 0;
    return adjustMode === "actual" ? adjustActual - adjustTarget.on_hand : adjustDelta;
  }, [adjustTarget, adjustMode, adjustActual, adjustDelta]);

  const previewOnHand = adjustTarget ? adjustTarget.on_hand + computedDelta : 0;
  const previewAvailable = adjustTarget ? previewOnHand - adjustTarget.reserved : 0;

  const adjustValidationError = useMemo(() => {
    if (!adjustTarget) return null;
    if (!Number.isInteger(computedDelta) || computedDelta === 0) {
      return "Số lượng chênh lệch phải khác 0.";
    }
    if (selectedReasonMeta.sign === "positive" && computedDelta <= 0) {
      return "Lý do này chỉ cho phép điều chỉnh tăng (số dương).";
    }
    if (selectedReasonMeta.sign === "negative" && computedDelta >= 0) {
      return "Lý do này chỉ cho phép điều chỉnh giảm (số âm).";
    }
    if (previewOnHand < 0) {
      return "Tồn thực sau điều chỉnh không được nhỏ hơn 0.";
    }
    if (previewOnHand < adjustTarget.reserved) {
      return `Tồn thực mới (${previewOnHand}) không được nhỏ hơn số đang giữ chỗ (${adjustTarget.reserved}).`;
    }
    return null;
  }, [adjustTarget, computedDelta, selectedReasonMeta.sign, previewOnHand]);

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
    if (transferSourceAvailable !== null && transferQty > transferSourceAvailable) {
      setTransferError(
        `Số lượng chuyển (${transferQty}) vượt quá tồn khả dụng tại kho xuất (${transferSourceAvailable}).`,
      );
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
        const raw =
          (body && "error" in body && body.error?.message) ||
          (body && "detail" in body && body.detail) ||
          (body && "message" in body && body.message) ||
          "";
        setTransferError(
          translateApiError(
            String(raw),
            "Không thể tạo phiếu điều chuyển. Vui lòng kiểm tra tồn khả dụng tại kho xuất.",
          ),
        );
        return;
      }
      setActiveTransfer(body as TransferOut);
      setNotice("Đã tạo phiếu điều chuyển kho. Nhấn 'Xác nhận xuất kho' để trừ tồn kho nguồn.");
      if (tab === "balances") void loadBalances();
      else void loadTransfers();
    } catch {
      setTransferError("Không thể kết nối máy chủ.");
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleTransferStep(transferId: string, step: "dispatch" | "receive", fromModal: boolean) {
    if (fromModal) {
      setTransferBusy(true);
      setTransferError(null);
    } else {
      setRowActionBusyId(transferId);
      setError(null);
    }
    try {
      const res = await fetch(
        `/api/backend/api/v1/inventory/transfers/${encodeURIComponent(transferId)}/${step}`,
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
        const raw =
          (body && "error" in body && body.error?.message) ||
          (body && "detail" in body && body.detail) ||
          "";
        const msg = translateApiError(String(raw), "Không thể cập nhật trạng thái phiếu điều chuyển.");
        if (fromModal) setTransferError(msg);
        else setError(msg);
        return;
      }
      if (fromModal) {
        setActiveTransfer(body as TransferOut);
      }
      setNotice(
        step === "dispatch"
          ? "Đã xác nhận xuất kho. Hàng đang ở trạng thái vận chuyển."
          : "Đã xác nhận kho đích nhận đủ hàng và cộng tồn kho thành công.",
      );
      if (tab === "balances") void loadBalances();
      else void loadTransfers();
    } catch {
      const msg = "Không thể kết nối máy chủ.";
      if (fromModal) setTransferError(msg);
      else setError(msg);
    } finally {
      setTransferBusy(false);
      setRowActionBusyId(null);
    }
  }

  async function handleSubmitReceiveInspection(e: React.FormEvent) {
    e.preventDefault();
    if (!receiveTarget) return;
    setReceiveError(null);

    for (const line of receiveLines) {
      if (line.qty_received < 0 || line.qty_damaged < 0) {
        setReceiveError(`Số lượng nhận và hư hỏng của mã ${line.sku} không được âm.`);
        return;
      }
      if (line.qty_received + line.qty_damaged > line.qty_shipped) {
        setReceiveError(
          `Tổng nhận (${line.qty_received}) + hư hỏng (${line.qty_damaged}) của mã ${line.sku} vượt quá số đã xuất (${line.qty_shipped}).`,
        );
        return;
      }
    }

    setReceiveBusy(true);
    try {
      const res = await fetch(
        `/api/backend/api/v1/inventory/transfers/${encodeURIComponent(receiveTarget.id)}/receive`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            items: receiveLines.map((l) => ({
              variant_id: l.variant_id,
              qty_received: l.qty_received,
              qty_damaged: l.qty_damaged,
            })),
            note: receiveNote.trim(),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as
        | TransferOut
        | { detail?: string; error?: { message?: string } }
        | null;
      if (!res.ok) {
        const raw =
          (body && "error" in body && body.error?.message) ||
          (body && "detail" in body && body.detail) ||
          "";
        setReceiveError(
          translateApiError(String(raw), "Không thể hoàn tất kiểm nhận phiếu điều chuyển."),
        );
        return;
      }
      const updated = body as TransferOut;
      setNotice(
        updated.status === "PARTIAL_RECEIVED"
          ? `Đã ghi nhận nhận một phần cho phiếu ${updated.transfer_code ?? updated.id.slice(0, 8)} và cập nhật tồn kho đích.`
          : `Đã kiểm nhận đủ hàng cho phiếu ${updated.transfer_code ?? updated.id.slice(0, 8)} và cộng tồn kho đích.`,
      );
      setReceiveTarget(null);
      if (tab === "balances") void loadBalances();
      else void loadTransfers();
    } catch {
      setReceiveError("Không thể kết nối máy chủ.");
    } finally {
      setReceiveBusy(false);
    }
  }

  async function handleAdjustmentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    setAdjustError(null);
    if (adjustValidationError) {
      setAdjustError(adjustValidationError);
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
          delta_qty: computedDelta,
          reason_code: adjustReason,
          note: adjustNote.trim(),
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { detail?: string; error?: { message?: string } }
        | null;
      if (!res.ok) {
        const raw = body?.error?.message || body?.detail || "";
        setAdjustError(
          translateApiError(String(raw), "Không thể điều chỉnh tồn kho. Vui lòng kiểm tra lại số lượng."),
        );
        return;
      }
      setNotice(
        `Đã điều chỉnh tồn kho mã ${adjustTarget.sku} (${computedDelta > 0 ? `+${computedDelta}` : computedDelta}) tại ${getWarehouseLabel(adjustTarget.warehouse_code)}.`,
      );
      setAdjustTarget(null);
      void loadBalances();
    } catch {
      setAdjustError("Không thể kết nối máy chủ.");
    } finally {
      setAdjustBusy(false);
    }
  }

  function handleExportBalancesCsv() {
    if (balanceItems.length === 0) return;
    const headers = [
      "Mã SKU",
      "Tên sản phẩm",
      "Phân loại",
      "Kho / Chi nhánh",
      "Mã kho",
      "Tồn thực",
      "Đang giữ chỗ",
      "Khả dụng",
      "Trạng thái",
    ];
    const rows = balanceItems.map((it) => {
      const variantLabel = [it.color, it.size].filter(Boolean).join(" / ");
      const statusText = stockBadge(it.available).label;
      return [
        escapeCsvCell(it.sku),
        escapeCsvCell(it.product_name ?? ""),
        escapeCsvCell(variantLabel),
        escapeCsvCell(getWarehouseLabel(it.warehouse_code, it.warehouse_name)),
        escapeCsvCell(it.warehouse_code),
        escapeCsvCell(it.on_hand),
        escapeCsvCell(it.reserved),
        escapeCsvCell(it.available),
        escapeCsvCell(statusText),
      ].join(",");
    });
    const csv = `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `ton-kho-koma-trang-${balancePage}-${stamp}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportTransfersCsv() {
    if (transferItems.length === 0) return;
    const headers = [
      "Mã phiếu",
      "Trạng thái",
      "Kho xuất",
      "Kho nhận",
      "Mã SKU",
      "SL yêu cầu",
      "SL đã xuất",
      "SL đã nhận",
      "SL hư hỏng",
      "Ngày tạo",
      "Ngày xuất",
      "Ngày nhận",
      "Ghi chú",
    ];
    const rows: string[] = [];
    for (const trf of transferItems) {
      const lines = trf.items.length > 0 ? trf.items : [];
      for (const it of lines) {
        rows.push(
          [
            escapeCsvCell(trf.transfer_code ?? trf.id.slice(0, 8)),
            escapeCsvCell(TRANSFER_STATUS_LABELS[trf.status] ?? trf.status),
            escapeCsvCell(getWarehouseLabel(trf.from_warehouse_code)),
            escapeCsvCell(getWarehouseLabel(trf.to_warehouse_code)),
            escapeCsvCell(it.sku),
            escapeCsvCell(it.qty_requested),
            escapeCsvCell(it.qty_shipped),
            escapeCsvCell(it.qty_received),
            escapeCsvCell(it.qty_damaged),
            escapeCsvCell(formatDateTimeVi(trf.created_at)),
            escapeCsvCell(formatDateTimeVi(trf.shipped_at)),
            escapeCsvCell(formatDateTimeVi(trf.received_at)),
            escapeCsvCell(trf.note),
          ].join(","),
        );
      }
    }
    const csv = `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `phieu-dieu-chuyen-koma-trang-${transferPage}-${stamp}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Adaptive 4-card KPI Summary Strip */}
      {tab === "balances" ? (
        <section
          aria-label="Tổng quan tồn kho chi nhánh"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <div className="rounded-xl border border-stone-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Tổng dòng SKU-Kho</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-950">
              {formatViNumber(balanceTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Tồn thực trang hiện tại</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-950">
              {formatViNumber(balanceKpis.totalOnHand)}
              <span className="ml-1 text-xs font-normal text-stone-500">sp</span>
            </p>
          </div>
          <div className="rounded-xl border border-sky-200/80 bg-sky-50/40 p-3.5">
            <p className="text-[11px] font-medium text-sky-800">Đang giữ chỗ (đơn chờ)</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-sky-900">
              {formatViNumber(balanceKpis.totalReserved)}
              <span className="ml-1 text-xs font-normal text-sky-700">sp</span>
            </p>
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
            <p className="text-[11px] font-medium text-amber-800">Cảnh báo sắp hết / hết</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-amber-900">
              {formatViNumber(balanceKpis.alertCount)}
              <span className="ml-1.5 text-xs font-normal text-red-700">
                ({formatViNumber(balanceKpis.outCount)} hết hàng)
              </span>
            </p>
          </div>
        </section>
      ) : (
        <section
          aria-label="Tổng quan phiếu điều chuyển"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <div className="rounded-xl border border-stone-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Tổng phiếu điều chuyển</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-950">
              {formatViNumber(transferTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
            <p className="text-[11px] font-medium text-amber-800">Chờ xuất kho</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-amber-900">
              {formatViNumber(transferKpis.draftCount)}
            </p>
          </div>
          <div className="rounded-xl border border-sky-200/80 bg-sky-50/40 p-3.5">
            <p className="text-[11px] font-medium text-sky-800">Đang vận chuyển</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-sky-900">
              {formatViNumber(transferKpis.inTransitCount)}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
            <p className="text-[11px] font-medium text-emerald-800">Đã nhận / một phần</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-900">
              {formatViNumber(transferKpis.receivedCount)}
            </p>
          </div>
        </section>
      )}

      {/* Top tab bar & refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1">
          <button
            type="button"
            onClick={() => handleSwitchTab("balances")}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "balances"
                ? "bg-stone-900 text-white"
                : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            Tồn kho chi nhánh
          </button>
          <button
            type="button"
            onClick={() => handleSwitchTab("transfers")}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "transfers"
                ? "bg-stone-900 text-white"
                : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            Phiếu điều chuyển
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === "transfers" ? (
            <button
              type="button"
              disabled={transferItems.length === 0}
              onClick={handleExportTransfersCsv}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Xuất CSV phiếu chuyển
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => (tab === "balances" ? void loadBalances() : void loadTransfers())}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      {tab === "balances" ? (
        <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3.5">
          {/* Quick status pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {STOCK_STATUS_PILLS.map((pill) => {
                const active = stockStatus === pill.value;
                return (
                  <button
                    key={pill.value || "all"}
                    type="button"
                    onClick={() => {
                      setStockStatus(pill.value);
                      setBalancePage(1);
                    }}
                    className={`min-h-[32px] rounded-full border px-3 text-xs font-medium transition-colors ${
                      active
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <span className="text-xs font-medium tabular-nums text-stone-500">
              {loading ? "Đang tải…" : `${formatViNumber(balanceTotal)} bản ghi`}
            </span>
          </div>

          {/* Search + warehouse select + exports */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setAppliedSearch(searchInput);
                  setBalancePage(1);
                }}
                className="flex items-center gap-1.5"
              >
                <label className="relative flex items-center">
                  <Search
                    className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      if (e.target.value === "" && appliedSearch !== "") {
                        setAppliedSearch("");
                        setBalancePage(1);
                      }
                    }}
                    placeholder="Tìm mã SKU, tên sản phẩm, kho…"
                    className="min-h-[36px] w-60 rounded-lg border border-stone-200 bg-stone-50/70 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-400 focus:bg-white focus:outline-none"
                  />
                </label>
                <button
                  type="submit"
                  className="min-h-[36px] rounded-lg bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-800"
                >
                  Tìm
                </button>
              </form>

              <select
                aria-label="Lọc theo kho hoặc chi nhánh"
                value={selectedWarehouseId}
                onChange={(e) => {
                  setSelectedWarehouseId(e.target.value);
                  setBalancePage(1);
                }}
                className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2.5 text-xs text-stone-800 focus:border-stone-400 focus:outline-none"
              >
                <option value="">Tất cả kho và chi nhánh ({warehouses.length})</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label} ({w.code})
                  </option>
                ))}
              </select>

              {activeVariantFilter || appliedSearch || selectedWarehouseId || stockStatus ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveVariantFilter(null);
                    setSearchInput("");
                    setAppliedSearch("");
                    setSelectedWarehouseId("");
                    setStockStatus("");
                    setBalancePage(1);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-stone-100 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-200"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Xóa bộ lọc
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={balanceItems.length === 0}
                onClick={handleExportBalancesCsv}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Xuất CSV tồn kho
              </button>
              <a
                href="/api/analytics/export/transfers"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Đề xuất chuyển kho (.xlsx)
              </a>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {TRANSFER_STATUS_PILLS.map((pill) => {
              const active = transferStatusFilter === pill.value;
              return (
                <button
                  key={pill.value || "all"}
                  type="button"
                  onClick={() => {
                    setTransferStatusFilter(pill.value);
                    setTransferPage(1);
                  }}
                  className={`min-h-[32px] rounded-full border px-3 text-xs font-medium transition-colors ${
                    active
                      ? "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
          <span className="text-xs font-medium tabular-nums text-stone-500">
            {loading ? "Đang tải…" : `${formatViNumber(transferTotal)} phiếu`}
          </span>
        </div>
      )}

      {notice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-950"
          >
            Đóng
          </button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {/* Main content */}
      {tab === "balances" ? (
        loading ? (
          <p className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
            Đang tải dữ liệu tồn kho…
          </p>
        ) : balanceItems.length === 0 ? (
          <p className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
            Không có dòng tồn kho nào khớp với bộ lọc hiện tại.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
            <table className="w-full min-w-[780px] text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-left text-xs text-stone-500">
                  <th className="px-4 py-2.5 font-medium">Sản phẩm / Mã SKU</th>
                  <th className="px-4 py-2.5 font-medium">Kho / Chi nhánh</th>
                  <th className="px-4 py-2.5 text-right font-medium">Tồn thực</th>
                  <th className="px-4 py-2.5 text-right font-medium">Đang giữ chỗ</th>
                  <th className="px-4 py-2.5 text-right font-medium">Khả dụng</th>
                  <th className="px-4 py-2.5 text-center font-medium">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {balanceItems.map((item) => {
                  const badge = stockBadge(item.available);
                  const variantMeta = [item.color, item.size].filter(Boolean).join(" · ");
                  return (
                    <tr
                      key={`${item.variant_id}-${item.warehouse_id}`}
                      className="hover:bg-stone-50/70"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-xs font-semibold text-stone-900">
                          {item.sku}
                        </div>
                        {item.product_name ? (
                          <div className="mt-0.5 text-xs text-stone-600 line-clamp-1">
                            {item.product_name}
                            {variantMeta ? (
                              <span className="ml-1.5 text-[11px] text-stone-400">
                                ({variantMeta})
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-stone-800 whitespace-nowrap">
                        {getWarehouseLabel(item.warehouse_code, item.warehouse_name)}
                        <span className="ml-1.5 font-mono text-[11px] text-stone-400">
                          ({item.warehouse_code})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-stone-700">
                        {formatViNumber(item.on_hand)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-stone-500">
                        {formatViNumber(item.reserved)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          item.available <= 0
                            ? "text-red-600"
                            : item.available < 5
                              ? "text-amber-700"
                              : "text-emerald-700"
                        }`}
                      >
                        {formatViNumber(item.available)}
                      </td>
                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={item.available <= 0 || warehouses.length < 2}
                            title={
                              item.available <= 0
                                ? "Không đủ tồn khả dụng để điều chuyển"
                                : warehouses.length < 2
                                  ? "Cần ít nhất 2 kho vật lý để điều chuyển"
                                  : "Tạo phiếu điều chuyển sang kho khác"
                            }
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : loading ? (
        <p className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Đang tải danh sách phiếu điều chuyển…
        </p>
      ) : transferItems.length === 0 ? (
        <p className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Chưa có phiếu điều chuyển kho nào khớp với bộ lọc hiện tại.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50/70 text-left text-xs text-stone-500">
                <th className="px-4 py-2.5 font-medium">Mã phiếu &amp; Mốc thời gian</th>
                <th className="px-4 py-2.5 font-medium">Tuyến điều chuyển</th>
                <th className="px-4 py-2.5 font-medium">Chi tiết hàng hóa</th>
                <th className="px-4 py-2.5 font-medium">Trạng thái</th>
                <th className="px-4 py-2.5 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {transferItems.map((trf) => {
                const isBusy = rowActionBusyId === trf.id;
                const badgeCls =
                  TRANSFER_STATUS_BADGE[trf.status] ?? "border-stone-200 bg-stone-100 text-stone-700";
                return (
                  <tr key={trf.id} className="align-top hover:bg-stone-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-stone-900">
                        {trf.transfer_code ?? trf.id.slice(0, 8)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-stone-500">
                        Tạo: {formatDateTimeVi(trf.created_at)}
                      </div>
                      {trf.shipped_at ? (
                        <div className="text-[10px] text-sky-700">
                          Xuất: {formatDateTimeVi(trf.shipped_at)}
                        </div>
                      ) : null}
                      {trf.received_at ? (
                        <div className="text-[10px] text-emerald-700">
                          Nhận: {formatDateTimeVi(trf.received_at)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-800">
                      <div className="flex items-center gap-1.5 font-medium">
                        <span>{getWarehouseLabel(trf.from_warehouse_code)}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                        <span>{getWarehouseLabel(trf.to_warehouse_code)}</span>
                      </div>
                      {trf.note ? (
                        <div className="mt-0.5 text-[11px] text-stone-500 line-clamp-2">
                          {trf.note}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="space-y-0.5 font-mono text-[11px] text-stone-700">
                        {trf.items.slice(0, 3).map((it) => (
                          <div key={it.variant_id} className="flex flex-wrap items-center gap-1.5">
                            <span>
                              {it.sku}: YC {it.qty_requested} · Xuất {it.qty_shipped} · Nhận{" "}
                              {it.qty_received}
                            </span>
                            {it.qty_damaged > 0 ? (
                              <span className="rounded bg-red-100 px-1.5 py-0.5 font-sans text-[10px] font-medium text-red-700">
                                Hư hỏng: {it.qty_damaged}
                              </span>
                            ) : null}
                          </div>
                        ))}
                        {trf.items.length > 3 ? (
                          <div className="text-stone-400">+{trf.items.length - 3} mã khác</div>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeCls}`}
                      >
                        {TRANSFER_STATUS_LABELS[trf.status] ?? trf.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {trf.status === "DRAFT" || trf.status === "PENDING" ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTransferStep(trf.id, "dispatch", false)}
                          className="min-h-[30px] rounded-lg bg-stone-900 px-3 text-[11px] font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                        >
                          {isBusy ? "Đang xử lý…" : "Xác nhận xuất kho"}
                        </button>
                      ) : trf.status === "IN_TRANSIT" ? (
                        <button
                          type="button"
                          onClick={() => openReceiveModal(trf)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-emerald-700 px-3 text-[11px] font-medium text-white hover:bg-emerald-600"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Kiểm &amp; nhận hàng
                        </button>
                      ) : (
                        <span className="text-xs text-stone-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination footer */}
      {tab === "balances" && balanceData ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
          <p>
            Hiển thị <strong className="font-mono text-stone-800">{formatViNumber(balanceItems.length)}</strong> /{" "}
            <strong className="font-mono text-stone-800">{formatViNumber(balanceTotal)}</strong> dòng tồn kho (Trang{" "}
            {balanceTotal === 0 ? 0 : balancePage}/{balanceTotal === 0 ? 0 : balanceTotalPages})
          </p>
          {balanceTotalPages > 1 && balanceTotal > 0 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={balancePage <= 1}
                onClick={() => setBalancePage((p) => Math.max(1, p - 1))}
                className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
              >
                Trang trước
              </button>
              <button
                type="button"
                disabled={balancePage >= balanceTotalPages}
                onClick={() => setBalancePage((p) => Math.min(balanceTotalPages, p + 1))}
                className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
              >
                Trang sau
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "transfers" && transferData ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
          <p>
            Hiển thị <strong className="font-mono text-stone-800">{formatViNumber(transferItems.length)}</strong> /{" "}
            <strong className="font-mono text-stone-800">{formatViNumber(transferTotal)}</strong> phiếu điều chuyển
            (Trang {transferTotal === 0 ? 0 : transferPage}/{transferTotal === 0 ? 0 : transferTotalPages})
          </p>
          {transferTotalPages > 1 && transferTotal > 0 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={transferPage <= 1}
                onClick={() => setTransferPage((p) => Math.max(1, p - 1))}
                className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
              >
                Trang trước
              </button>
              <button
                type="button"
                disabled={transferPage >= transferTotalPages}
                onClick={() => setTransferPage((p) => Math.min(transferTotalPages, p + 1))}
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
                  Mã hàng:{" "}
                  <span className="font-mono font-medium text-stone-800">
                    {transferSku || transferVariantId}
                  </span>
                  {transferProductName ? ` · ${transferProductName}` : ""}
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
                    <span className="rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 font-medium text-emerald-800">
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
                      {it.sku}: Yêu cầu {it.qty_requested} · Đã xuất {it.qty_shipped} · Đã nhận{" "}
                      {it.qty_received}
                    </p>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {activeTransfer.status === "DRAFT" || activeTransfer.status === "PENDING" ? (
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={() => void handleTransferStep(activeTransfer.id, "dispatch", true)}
                      className="min-h-[38px] rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                    >
                      {transferBusy ? "Đang xử lý…" : "Xác nhận xuất kho"}
                    </button>
                  ) : null}
                  {activeTransfer.status === "IN_TRANSIT" ? (
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={() => void handleTransferStep(activeTransfer.id, "receive", true)}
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
                      {warehouses
                        .filter((w) => w.id !== transferFromId)
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.label} ({w.code})
                          </option>
                        ))}
                    </select>
                  </label>
                </div>

                <label className="block text-xs font-medium text-stone-700">
                  Số lượng điều chuyển
                  {transferSourceAvailable !== null ? (
                    <span className="ml-1.5 font-normal text-stone-500">
                      (Tối đa khả dụng: {formatViNumber(transferSourceAvailable)})
                    </span>
                  ) : null}
                  <input
                    type="number"
                    min={1}
                    max={transferSourceAvailable ?? 100000}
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

      {/* Modal: Kiểm nhận hàng chuyển kho (hỗ trợ nhận thiếu / hư hỏng) */}
      {receiveTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receive-modal-title"
          onClick={() => setReceiveTarget(null)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="receive-modal-title" className="text-base font-semibold text-stone-900">
                  Kiểm nhận hàng chuyển kho
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Phiếu{" "}
                  <span className="font-mono font-medium text-stone-800">
                    {receiveTarget.transfer_code ?? receiveTarget.id.slice(0, 8)}
                  </span>{" "}
                  · {getWarehouseLabel(receiveTarget.from_warehouse_code)} →{" "}
                  {getWarehouseLabel(receiveTarget.to_warehouse_code)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiveTarget(null)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {receiveError ? (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
                {receiveError}
              </p>
            ) : null}

            <form onSubmit={(e) => void handleSubmitReceiveInspection(e)} className="mt-4 space-y-4">
              <div className="max-h-64 overflow-y-auto rounded-xl border border-stone-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Mã SKU</th>
                      <th className="px-3 py-2 text-right font-medium">Đã xuất</th>
                      <th className="px-3 py-2 text-right font-medium">Nhận đạt chuẩn</th>
                      <th className="px-3 py-2 text-right font-medium">Hư hỏng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {receiveLines.map((line, idx) => (
                      <tr key={line.variant_id}>
                        <td className="px-3 py-2 font-mono font-medium text-stone-900">
                          {line.sku}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-stone-600">
                          {line.qty_shipped}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            max={line.qty_shipped}
                            value={line.qty_received}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setReceiveLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, qty_received: val } : it,
                                ),
                              );
                            }}
                            aria-label={`Số lượng nhận đạt chuẩn ${line.sku}`}
                            className="w-20 rounded-md border border-stone-300 px-2 py-1 text-right font-mono text-xs"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            max={line.qty_shipped}
                            value={line.qty_damaged}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setReceiveLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, qty_damaged: val } : it,
                                ),
                              );
                            }}
                            aria-label={`Số lượng hư hỏng ${line.sku}`}
                            className="w-20 rounded-md border border-stone-300 px-2 py-1 text-right font-mono text-xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <label className="block text-xs font-medium text-stone-700">
                Ghi chú kiểm nhận tại kho đích
                <input
                  type="text"
                  maxLength={300}
                  value={receiveNote}
                  onChange={(e) => setReceiveNote(e.target.value)}
                  placeholder="VD: Đã kiểm đếm đủ số lượng, bao bì nguyên vẹn"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs text-stone-900"
                />
              </label>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReceiveTarget(null)}
                  className="min-h-[38px] rounded-lg border border-stone-300 px-4 text-xs font-medium text-stone-700 hover:bg-stone-100"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={receiveBusy}
                  className="min-h-[38px] rounded-lg bg-emerald-700 px-4 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  {receiveBusy ? "Đang xác nhận…" : "Xác nhận nhập kho đích"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal: Điều chỉnh số lượng tồn kho (Kiểm kê / Chênh lệch) */}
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
                  {getWarehouseLabel(adjustTarget.warehouse_code, adjustTarget.warehouse_name)}
                </p>
                {adjustTarget.product_name ? (
                  <p className="mt-0.5 text-[11px] text-stone-500">{adjustTarget.product_name}</p>
                ) : null}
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

            <form onSubmit={(e) => void handleAdjustmentSubmit(e)} className="mt-4 space-y-3.5">
              <label className="block text-xs font-medium text-stone-700">
                Lý do điều chỉnh
                <select
                  value={adjustReason}
                  onChange={(e) => handleReasonChange(e.target.value as AdjustmentReasonValue)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900"
                >
                  {ADJUSTMENT_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-[11px] font-normal text-stone-500">
                  {selectedReasonMeta.hint}
                </span>
              </label>

              {/* Mode toggle */}
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-stone-100 p-1">
                <button
                  type="button"
                  disabled={selectedReasonMeta.sign !== "both"}
                  onClick={() => {
                    setAdjustMode("actual");
                    setAdjustActual(adjustTarget.on_hand + adjustDelta);
                  }}
                  className={`min-h-[32px] rounded-md text-xs font-medium transition-colors disabled:opacity-45 ${
                    adjustMode === "actual"
                      ? "bg-white text-stone-900 shadow-xs"
                      : "text-stone-600 hover:text-stone-900"
                  }`}
                >
                  Nhập tồn thực tế
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode("delta");
                    setAdjustDelta(computedDelta);
                  }}
                  className={`min-h-[32px] rounded-md text-xs font-medium transition-colors ${
                    adjustMode === "delta"
                      ? "bg-white text-stone-900 shadow-xs"
                      : "text-stone-600 hover:text-stone-900"
                  }`}
                >
                  Nhập chênh lệch (±)
                </button>
              </div>

              {adjustMode === "actual" ? (
                <label className="block text-xs font-medium text-stone-700">
                  Tồn thực tế sau kiểm đếm
                  <input
                    type="number"
                    min={adjustTarget.reserved}
                    required
                    value={adjustActual}
                    onChange={(e) => setAdjustActual(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs text-stone-900"
                  />
                </label>
              ) : (
                <label className="block text-xs font-medium text-stone-700">
                  Số lượng chênh lệch (
                  {selectedReasonMeta.sign === "positive"
                    ? "số dương > 0"
                    : selectedReasonMeta.sign === "negative"
                      ? "số âm < 0"
                      : "số dương để tăng, số âm để giảm"}
                  )
                  <input
                    type="number"
                    required
                    value={adjustDelta}
                    onChange={(e) => setAdjustDelta(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs text-stone-900"
                  />
                </label>
              )}

              {/* Live preview panel */}
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
                <div className="flex items-center justify-between text-stone-600">
                  <span>Tồn thực</span>
                  <span className="font-mono tabular-nums text-stone-900">
                    {formatViNumber(adjustTarget.on_hand)} →{" "}
                    <strong className={previewOnHand < adjustTarget.reserved ? "text-red-600" : ""}>
                      {formatViNumber(previewOnHand)}
                    </strong>{" "}
                    <span
                      className={
                        computedDelta > 0
                          ? "text-emerald-700"
                          : computedDelta < 0
                            ? "text-amber-700"
                            : "text-stone-400"
                      }
                    >
                      ({computedDelta > 0 ? `+${computedDelta}` : computedDelta})
                    </span>
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-stone-600">
                  <span>Đang giữ chỗ</span>
                  <span className="font-mono tabular-nums text-stone-700">
                    {formatViNumber(adjustTarget.reserved)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between border-t border-stone-200 pt-1.5 font-medium text-stone-800">
                  <span>Khả dụng sau điều chỉnh</span>
                  <span
                    className={`font-mono tabular-nums ${
                      previewAvailable < 0
                        ? "text-red-600"
                        : previewAvailable < 5
                          ? "text-amber-700"
                          : "text-emerald-700"
                    }`}
                  >
                    {formatViNumber(previewAvailable)}
                  </span>
                </div>
                {adjustValidationError && computedDelta !== 0 ? (
                  <p className="mt-2 flex items-start gap-1.5 text-[11px] text-red-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{adjustValidationError}</span>
                  </p>
                ) : null}
              </div>

              <label className="block text-xs font-medium text-stone-700">
                Ghi chú kiểm kê
                <input
                  type="text"
                  maxLength={300}
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Ví dụ: Kiểm kê cuối tuần đợt 4"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs text-stone-900"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="min-h-[38px] rounded-lg border border-stone-300 px-4 text-xs font-medium text-stone-700 hover:bg-stone-100"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={adjustBusy || Boolean(adjustValidationError)}
                  className="min-h-[38px] rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-45"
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
