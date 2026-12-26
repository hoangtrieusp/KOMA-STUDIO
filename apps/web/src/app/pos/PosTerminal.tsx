"use client";

import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Barcode,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  ScanLine,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { preparePosBarcodeScanner } from "@/lib/pos-barcode";
import { decodeEan13FromVideo } from "@/lib/pos-camera-scan";
import { formatVnd } from "@/lib/format";

/*
 * POS terminal for KOMA STUDIO.
 * Supports barcode scanning (USB/Camera EAN-13) and instant branch-scoped quick product search.
 */

interface ScanResult {
  id?: string;
  variant_id?: string;
  product_id: string;
  sku: string;
  ean13: string;
  product_name?: string;
  name?: string;
  color: string;
  size: string;
  list_price_vnd: number;
  sale_price_vnd: number;
  available_qty?: number;
  available_at_branch?: number;
  warehouse_id?: string;
  warehouse_code?: string;
}

interface PosProductListPayload {
  warehouse_id: string;
  warehouse_code: string;
  items: ScanResult[];
}

interface PosLine {
  variant_id: string;
  sku: string;
  name: string;
  variant_label: string;
  unit_price_vnd: number;
  available: number;
  qty: number;
}

interface PosOrderResult {
  order_id?: string;
  id?: string;
  order_code: string;
  total_vnd: number;
  discount_vnd: number;
  subtotal_vnd: number;
  payment_status: string;
  customer_phone?: string | null;
  receipt_signature?: string | null;
  items: {
    order_item_id?: string;
    variant_id: string;
    sku?: string;
    product_name?: string;
    name?: string;
    qty: number;
    unit_price_vnd: number;
  }[];
}

interface ShiftPayment {
  method: string;
  amount_vnd: number;
}

interface ShiftSummary {
  business_date: string;
  warehouse_id?: string;
  scope?: "SELF" | "BRANCH";
  order_count: number;
  gross_vnd: number;
  discount_vnd: number;
  sales_vnd: number;
  payments: ShiftPayment[];
  return_count: number;
  exchange_count: number;
  surcharge_vnd: number;
  refund_vnd: number;
  net_collected_vnd: number;
}

type PaymentMethod = "CASH" | "POS_QR";

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CASH: "Tiền mặt",
  POS_QR: "Chuyển khoản QR",
};

const EAN13_PREFIX = "893";
const CAMERA_DEBOUNCE_MS = 2_000;
const USB_DOUBLE_SCAN_DEBOUNCE_MS = 1_200;

function sanitizeBarcodeDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 13);
}

function isEan13(value: string): boolean {
  return /^\d{13}$/.test(value) && value.startsWith(EAN13_PREFIX);
}

// Stable server snapshot for useSyncExternalStore-based hydration flags.
const noopSubscribe = () => () => undefined;

export function PosTerminal() {
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

  const [barcode, setBarcode] = useState("");
  const [lines, setLines] = useState<PosLine[]>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickItems, setQuickItems] = useState<ScanResult[]>([]);
  const [quickLoading, setQuickLoading] = useState(true);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [activeWarehouseId, setActiveWarehouseId] = useState<string | null>(null);
  const [activeWarehouseCode, setActiveWarehouseCode] = useState<string | null>(null);
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherMessage, setVoucherMessage] = useState<string | null>(null);
  const [discountVnd, setDiscountVnd] = useState(0);
  const [customerPhone, setCustomerPhone] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [placing, setPlacing] = useState(false);
  const [order, setOrder] = useState<PosOrderResult | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [shift, setShift] = useState<ShiftSummary | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [exchangeReason, setExchangeReason] = useState("");
  const [exchangeBusy, setExchangeBusy] = useState(false);
  const [exchangeResult, setExchangeResult] = useState<{
    refund_vnd: number;
    restocked_qty: number;
    status: string;
  } | null>(null);
  const [exchangeError, setExchangeError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStopRef = useRef<(() => void) | null>(null);
  const isComposingRef = useRef(false);
  const lastSubmittedRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  // Mirror of the scan handler for the camera loop (avoids stale closures/restarts).
  const scanHandlerRef = useRef<((code: string) => Promise<void>) | null>(null);

  useEffect(() => {
    return () => cameraStopRef.current?.();
  }, []);

  useEffect(() => {
    if (!order) return;
    const whParam = activeWarehouseId
      ? `?warehouse_id=${encodeURIComponent(activeWarehouseId)}`
      : "";
    fetch(`/api/backend/api/v1/pos/shift-summary${whParam}`, { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ShiftSummary | null) => {
        if (data) setShift(data);
      })
      .catch(() => undefined);
  }, [order, activeWarehouseId]);

  useEffect(() => {
    if (!hydrated) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setQuickLoading(true);
      setQuickError(null);
      try {
        const qs = new URLSearchParams({ limit: "12" });
        if (quickQuery.trim()) qs.set("q", quickQuery.trim());
        const res = await fetch(`/api/backend/api/v1/pos/products?${qs.toString()}`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          setQuickError("Không thể tải danh sách sản phẩm tại chi nhánh.");
          return;
        }
        const data = (await res.json()) as PosProductListPayload;
        if (!controller.signal.aborted) {
          setQuickItems(Array.isArray(data.items) ? data.items : []);
          if (data.warehouse_id) setActiveWarehouseId(data.warehouse_id);
          if (data.warehouse_code) setActiveWarehouseCode(data.warehouse_code);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setQuickError("Không thể kết nối máy chủ POS.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setQuickLoading(false);
        }
      }
    }, quickQuery.trim() ? 250 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [hydrated, quickQuery, order]);

  const subtotal = lines.reduce((sum, l) => sum + l.unit_price_vnd * l.qty, 0);
  const total = Math.max(0, subtotal - discountVnd);

  function addScanItemToCart(item: ScanResult) {
    const resolvedVariantId = item.variant_id ?? item.id;
    const resolvedName = item.product_name ?? item.name ?? item.sku;
    const resolvedAvailable = item.available_qty ?? item.available_at_branch ?? 0;
    if (!resolvedVariantId) {
      setScanError("Dữ liệu sản phẩm thiếu mã biến thể.");
      return;
    }
    if (resolvedAvailable <= 0) {
      setScanError(`${resolvedName} (${item.size}/${item.color}) đã hết hàng tại quầy.`);
      return;
    }
    if (item.warehouse_id && !activeWarehouseId) {
      setActiveWarehouseId(item.warehouse_id);
    }
    setScanError(null);
    setLines((prev) => {
      const existing = prev.find((l) => l.variant_id === resolvedVariantId);
      if (existing) {
        if (existing.qty + 1 > resolvedAvailable) {
          setScanError(`Chỉ còn ${resolvedAvailable} sản phẩm cho mã này.`);
          return prev;
        }
        return prev.map((l) =>
          l.variant_id === resolvedVariantId ? { ...l, qty: l.qty + 1 } : l,
        );
      }
      return [
        ...prev,
        {
          variant_id: resolvedVariantId,
          sku: item.sku,
          name: resolvedName,
          variant_label: [item.size, item.color].filter(Boolean).join(" · "),
          unit_price_vnd: item.sale_price_vnd,
          available: resolvedAvailable,
          qty: 1,
        },
      ];
    });
  }

  async function handleScan(rawValue: string, event?: FormEvent) {
    event?.preventDefault();
    if (isComposingRef.current) return;
    const code = sanitizeBarcodeDigits(rawValue);
    if (!code || scanning) return;
    const now = Date.now();
    if (
      event &&
      code === lastSubmittedRef.current.code &&
      now - lastSubmittedRef.current.at < USB_DOUBLE_SCAN_DEBOUNCE_MS
    ) {
      return;
    }
    if (!isEan13(code)) {
      setScanError("Mã vạch phải là EAN-13 hợp lệ, bắt đầu bằng 893 (KOMA STUDIO).");
      return;
    }
    lastSubmittedRef.current = { code, at: now };

    setScanning(true);
    setScanError(null);
    try {
      const whParam = activeWarehouseId
        ? `?warehouse_id=${encodeURIComponent(activeWarehouseId)}`
        : "";
      const res = await fetch(
        `/api/backend/api/v1/pos/scan/${encodeURIComponent(code)}${whParam}`,
        {
          credentials: "include",
          cache: "no-store",
        },
      );
      if (res.status === 404) {
        setScanError(`Không tìm thấy sản phẩm với mã ${code} tại chi nhánh này.`);
        return;
      }
      if (!res.ok) {
        setScanError("Không thể quét mã lúc này. Vui lòng thử lại.");
        return;
      }
      const item = (await res.json()) as ScanResult;
      setBarcode("");
      addScanItemToCart(item);
    } catch {
      setScanError("Không thể kết nối máy chủ POS.");
    } finally {
      setScanning(false);
    }
  }

  // Keep the camera decode loop pointing at the latest scan handler.
  useEffect(() => {
    scanHandlerRef.current = (code: string) => handleScan(code);
  });

  async function handleOpenCamera() {
    setCameraError(null);
    try {
      await preparePosBarcodeScanner();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play();
      setCameraActive(true);

      // Decode loop: one frame roughly every 350ms, paused while a scan is in flight
      // with CAMERA_DEBOUNCE_MS cooldown per identical barcode to prevent duplicate rings.
      let stopped = false;
      let scanInFlight = false;
      let lastCode: string | null = null;
      let lastCodeAt = 0;
      let timer: number | undefined;
      const tick = async () => {
        if (stopped) return;
        if (!scanInFlight) {
          try {
            const code = await decodeEan13FromVideo(video);
            const now = Date.now();
            if (code && (code !== lastCode || now - lastCodeAt >= CAMERA_DEBOUNCE_MS)) {
              lastCode = code;
              lastCodeAt = now;
              scanInFlight = true;
              try {
                await scanHandlerRef.current?.(code);
              } finally {
                scanInFlight = false;
              }
            }
          } catch {
            // Ignore per-frame decode errors (blur, no symbol) and keep scanning.
          }
        }
        if (!stopped) timer = window.setTimeout(tick, 350);
      };
      timer = window.setTimeout(tick, 350);

      cameraStopRef.current = () => {
        stopped = true;
        if (timer !== undefined) window.clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
      };
    } catch {
      setCameraError(
        "Không mở được camera hoặc trình duyệt không hỗ trợ quét. Bạn có thể nhập mã vạch thủ công.",
      );
    }
  }

  function stopCamera() {
    cameraStopRef.current?.();
    cameraStopRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }

  function updateQty(variantId: string, delta: number) {
    setLines((prev) =>
      prev
        .map((l) =>
          l.variant_id === variantId
            ? { ...l, qty: Math.min(l.available, Math.max(0, l.qty + delta)) }
            : l,
        )
        .filter((l) => l.qty > 0),
    );
  }

  async function handleApplyVoucher() {
    const code = voucherCode.trim();
    if (!code) {
      setVoucherMessage("Vui lòng nhập mã giảm giá.");
      return;
    }
    setVoucherMessage(null);
    try {
      const res = await fetch("/api/backend/api/v1/orders/vouchers/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code, subtotal_vnd: subtotal }),
      });
      if (!res.ok) {
        setVoucherMessage("Không kiểm tra được mã giảm giá lúc này.");
        return;
      }
      const data = (await res.json()) as {
        valid: boolean;
        discount_vnd?: number;
        message?: string;
      };
      if (!data.valid) {
        setDiscountVnd(0);
        setVoucherMessage(data.message || "Mã giảm giá không hợp lệ hoặc đã hết hạn.");
        return;
      }
      setDiscountVnd(data.discount_vnd ?? 0);
      setVoucherMessage(`Đã áp dụng: giảm ${formatVnd(data.discount_vnd ?? 0)}.`);
    } catch {
      setVoucherMessage("Không thể kết nối máy chủ.");
    }
  }

  async function handleCheckout() {
    if (lines.length === 0 || placing) return;
    setPlacing(true);
    setCheckoutError(null);
    try {
      const res = await fetch("/api/backend/api/v1/pos/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          idempotency_key: crypto.randomUUID(),
          warehouse_id: activeWarehouseId ?? undefined,
          items: lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })),
          payment_method: paymentMethod,
          voucher_code: voucherCode.trim() || null,
          customer_phone: customerPhone.trim() || null,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          message?: string;
          detail?: string;
        } | null;
        setCheckoutError(
          errBody?.message ??
            (res.status === 409 || res.status === 422
              ? "Không thể tạo đơn: tồn kho, mã giảm giá hoặc SĐT khách hàng chưa hợp lệ."
              : "Không thể tạo đơn hàng tại quầy. Vui lòng thử lại."),
        );
        return;
      }
      const data = (await res.json()) as PosOrderResult;
      setOrder(data);
      setLines([]);
      setVoucherCode("");
      setCustomerPhone("");
      setDiscountVnd(0);
      setVoucherMessage(null);
    } catch {
      setCheckoutError("Không thể kết nối máy chủ POS.");
    } finally {
      setPlacing(false);
    }
  }

  function startNewOrder() {
    setOrder(null);
    setCheckoutError(null);
    setExchangeOpen(false);
    setExchangeResult(null);
    setExchangeError(null);
    setExchangeReason("");
  }

  /**
   * In-counter exchange/return: sends the sold lines back with their condition.
   * The backend restocks returned goods and computes the refund (BIGINT VND).
   */
  async function handleExchange() {
    const resolvedOrderId = order?.order_id ?? order?.id;
    if (!order || !resolvedOrderId || exchangeBusy) return;
    const validItems = order.items
      .filter((item) => Boolean(item.order_item_id))
      .map((item) => ({
        order_item_id: item.order_item_id as string,
        qty: item.qty,
        condition: "NEW",
      }));
    if (validItems.length === 0) {
      setExchangeError("Không tìm thấy mã dòng sản phẩm (order_item_id) để xử lý đổi/trả.");
      return;
    }
    setExchangeBusy(true);
    setExchangeError(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/pos/orders/${encodeURIComponent(resolvedOrderId)}/exchange`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            idempotency_key: `pos-ex-${resolvedOrderId}`,
            items: validItems,
            reason: exchangeReason.trim() || "Đổi/trả tại quầy",
          }),
        },
      );
      if (!res.ok) {
        setExchangeError(
          res.status === 409 || res.status === 422
            ? "Không thể đổi/trả: đơn hàng đã thay đổi hoặc đã được xử lý trước đó."
            : "Không thể xử lý đổi/trả lúc này. Vui lòng thử lại.",
        );
        return;
      }
      const data = (await res.json()) as {
        refund_vnd: number;
        restocked_qty?: number;
        order_status?: string;
        status?: string;
      };
      setExchangeResult({
        refund_vnd: data.refund_vnd,
        restocked_qty: data.restocked_qty ?? validItems.reduce((s, i) => s + i.qty, 0),
        status: data.order_status ?? data.status ?? "RETURNED",
      });
    } catch {
      setExchangeError("Không thể kết nối máy chủ POS.");
    } finally {
      setExchangeBusy(false);
    }
  }

  if (!hydrated) {
    return <p className="text-sm text-stone-500">Đang khởi động quầy bán hàng…</p>;
  }

  if (order) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="pos-thermal-receipt rounded-xl border border-emerald-200 bg-emerald-50 p-6">
          <div className="pos-thermal-only mb-2 hidden border-b border-dashed border-black pb-2 text-center">
            <p className="text-sm font-bold tracking-wider">KOMA STUDIO</p>
            <p className="text-[10px]">HÓA ĐƠN BÁN LẺ TẠI QUẦY (80MM)</p>
          </div>
          <h1 className="no-print text-lg font-semibold text-emerald-900">Đơn hàng đã tạo</h1>
          <p className="mt-1 text-sm text-emerald-800">
            Mã đơn: <span className="font-mono font-semibold">{order.order_code}</span>
          </p>
          {order.customer_phone ? (
            <p className="mt-0.5 text-xs text-emerald-800">
              SĐT khách hàng: <span className="font-mono font-semibold">{order.customer_phone}</span>
            </p>
          ) : null}
          <ul className="mt-3 divide-y divide-emerald-200/70 text-sm">
            {order.items.map((item, idx) => (
              <li key={item.order_item_id ?? idx} className="flex justify-between py-1.5">
                <span>
                  {item.product_name ?? item.name ?? item.sku ?? "Sản phẩm"} × {item.qty}
                </span>
                <span className="tabular-nums">{formatVnd(item.unit_price_vnd * item.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 space-y-1 border-t border-emerald-200 pt-3 text-sm">
            <div className="flex justify-between">
              <span>Tạm tính</span>
              <span className="tabular-nums">{formatVnd(order.subtotal_vnd)}</span>
            </div>
            <div className="flex justify-between">
              <span>Giảm giá</span>
              <span className="tabular-nums">−{formatVnd(order.discount_vnd)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Tổng cộng</span>
              <span className="tabular-nums">{formatVnd(order.total_vnd)}</span>
            </div>
          </div>
          {order.receipt_signature ? (
            <p className="mt-3 break-all rounded bg-white/70 p-2 font-mono text-[10px] text-emerald-900">
              Chữ ký hoá đơn: {order.receipt_signature}
            </p>
          ) : null}
          <p className="pos-thermal-only mt-3 hidden border-t border-dashed border-black pt-2 text-center text-[10px]">
            Cảm ơn quý khách · Đổi trả trong 14 ngày
          </p>
        </div>

        <div className="no-print flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-stone-900 px-5 text-sm font-medium text-white hover:bg-stone-700"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            In hoá đơn (80mm)
          </button>
          <button
            type="button"
            onClick={startNewOrder}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-stone-300 px-5 text-sm font-medium hover:bg-stone-100"
          >
            Đơn mới
          </button>
        </div>

        <section className="no-print rounded-xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Đổi / trả tại quầy
            </h2>
            <button
              type="button"
              onClick={() => setExchangeOpen((v) => !v)}
              className="min-h-[32px] rounded-lg border border-stone-200 px-3 text-xs font-medium hover:bg-stone-100"
            >
              {exchangeOpen ? "Đóng" : "Mở"}
            </button>
          </div>

          {exchangeOpen ? (
            <div className="mt-3 space-y-2">
              <label className="block text-xs font-medium text-stone-600">
                Lý do (tuỳ chọn)
                <input
                  value={exchangeReason}
                  onChange={(e) => setExchangeReason(e.target.value)}
                  maxLength={500}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-stone-300 px-3 text-sm focus:border-stone-900 focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleExchange()}
                disabled={exchangeBusy || exchangeResult !== null}
                className="min-h-[40px] w-full rounded-lg bg-amber-700 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
              >
                {exchangeBusy
                  ? "Đang xử lý…"
                  : exchangeResult
                    ? "Đã xử lý đổi/trả"
                    : `Đổi/trả ${order.items.reduce((n, i) => n + i.qty, 0)} sản phẩm`}
              </button>
              {exchangeError ? (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
                  {exchangeError}
                </p>
              ) : null}
              {exchangeResult ? (
                <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  Đã hoàn {formatVnd(exchangeResult.refund_vnd)} · nhập lại kho{" "}
                  {exchangeResult.restocked_qty} sản phẩm · trạng thái {exchangeResult.status}.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        {shift ? <ShiftSummaryCard shift={shift} warehouseCode={activeWarehouseCode} /> : null}
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <section className="space-y-4">
        <form onSubmit={(e) => void handleScan(barcode, e)} className="rounded-xl border border-stone-200 bg-white p-4">
          <label htmlFor="pos-barcode" className="text-xs font-medium text-stone-600">
            Quét hoặc nhập mã vạch EAN-13 (893…)
          </label>
          <div className="mt-1 flex gap-2">
            <div className="relative flex-1">
              <Barcode
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
              <input
                id="pos-barcode"
                autoFocus
                inputMode="numeric"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                lang="en"
                maxLength={13}
                value={barcode}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  setBarcode(sanitizeBarcodeDigits(e.currentTarget.value));
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229 || isComposingRef.current) {
                    if (e.key === "Enter") {
                      e.preventDefault();
                    }
                  }
                }}
                onChange={(e) => {
                  if (isComposingRef.current || (e.nativeEvent as InputEvent).isComposing) {
                    setBarcode(e.target.value);
                  } else {
                    setBarcode(sanitizeBarcodeDigits(e.target.value));
                  }
                }}
                placeholder="8938505974200"
                className="min-h-[44px] w-full rounded-lg border border-stone-300 pr-3 pl-9 font-mono text-sm focus:border-stone-900 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={scanning}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-stone-900 px-4 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              {scanning ? "Đang quét…" : "Thêm"}
            </button>
            <button
              type="button"
              onClick={() => void handleOpenCamera()}
              className="inline-flex min-h-[44px] items-center rounded-lg border border-stone-300 px-4 text-sm font-medium hover:bg-stone-100"
            >
              Camera
            </button>
          </div>
          <video
            ref={videoRef}
            muted
            playsInline
            className="mt-3 aspect-video w-full rounded-lg bg-stone-900"
            hidden={!cameraActive}
          />
          {cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="mt-2 text-xs font-medium text-stone-500 underline hover:text-stone-900"
            >
              Tắt camera
            </button>
          ) : null}
          {cameraError ? <p className="mt-2 text-xs text-amber-700">{cameraError}</p> : null}
          {scanError ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {scanError}
            </p>
          ) : null}
        </form>

        <div className="rounded-xl border border-stone-200 bg-white">
          <h2 className="border-b border-stone-200 px-4 py-3 text-sm font-semibold">
            Giỏ quầy ({lines.length} sản phẩm)
          </h2>
          {lines.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-stone-500">
              Chưa có sản phẩm. Quét mã vạch hoặc chọn nhanh bên dưới.
            </p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {lines.map((line) => (
                <li key={line.variant_id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{line.name}</p>
                    <p className="text-xs text-stone-500">
                      {line.variant_label} · {line.sku}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums">
                      {formatVnd(line.unit_price_vnd)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Giảm số lượng"
                      onClick={() => updateQty(line.variant_id, -1)}
                      className="flex h-11 w-11 items-center justify-center rounded-md border border-stone-200 text-sm hover:bg-stone-100"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-sm tabular-nums">{line.qty}</span>
                    <button
                      type="button"
                      aria-label="Tăng số lượng"
                      onClick={() => updateQty(line.variant_id, 1)}
                      className="flex h-11 w-11 items-center justify-center rounded-md border border-stone-200 text-sm hover:bg-stone-100"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="Xoá dòng"
                      onClick={() => updateQty(line.variant_id, -line.qty)}
                      className="ml-1 flex h-11 w-11 items-center justify-center rounded-md text-stone-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                Tìm &amp; chọn nhanh sản phẩm tại quầy
              </h2>
              <p className="text-xs text-stone-500">
                Hiển thị biến thể còn tồn kho tại chi nhánh · bấm để thêm ngay vào giỏ.
              </p>
            </div>
            {activeWarehouseCode ? (
              <span className="rounded-full bg-stone-100 px-2.5 py-1 font-mono text-[11px] font-medium text-stone-700">
                Kho: {activeWarehouseCode}
              </span>
            ) : null}
          </div>

          <div className="relative mt-3">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
              aria-hidden="true"
            />
            <input
              id="pos-quick-search"
              type="search"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Tìm theo tên sản phẩm, SKU, mã EAN-13, màu hoặc size…"
              className="min-h-[40px] w-full rounded-lg border border-stone-300 pr-3 pl-9 text-sm focus:border-stone-900 focus:outline-none"
            />
          </div>

          {quickError ? (
            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {quickError}
            </p>
          ) : null}

          {quickLoading && quickItems.length === 0 ? (
            <p className="mt-4 py-6 text-center text-xs text-stone-500">
              Đang tải sản phẩm có sẵn tại chi nhánh…
            </p>
          ) : quickItems.length === 0 ? (
            <p className="mt-4 py-6 text-center text-xs text-stone-500">
              Không tìm thấy sản phẩm còn hàng khớp từ khoá.
            </p>
          ) : (
            <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {quickItems.map((item) => {
                const variantId = item.id ?? item.variant_id ?? item.sku;
                const displayName = item.product_name ?? item.name ?? item.sku;
                const avail = item.available_qty ?? item.available_at_branch ?? 0;
                const inCart = lines.find((l) => l.variant_id === variantId)?.qty ?? 0;
                const maxed = inCart >= avail;
                return (
                  <li
                    key={variantId}
                    className="flex items-start justify-between gap-2.5 rounded-lg border border-stone-200 p-3 transition hover:border-stone-400"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-stone-900">{displayName}</p>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {item.color} / {item.size} · <span className="font-mono">{item.sku}</span>
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-stone-500">
                        EAN-13: {item.ean13}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 text-xs">
                        <span className="font-semibold tabular-nums text-stone-900">
                          {formatVnd(item.sale_price_vnd)}
                        </span>
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums">
                          Còn {avail}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={maxed || avail <= 0}
                      onClick={() => addScanItemToCart(item)}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-stone-900 px-2.5 text-xs font-medium text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:bg-stone-300"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {inCart > 0 ? `Thêm (${inCart})` : "Thêm"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <aside className="h-fit space-y-4 rounded-xl border border-stone-200 bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <ReceiptText className="h-4 w-4" aria-hidden="true" />
          Thanh toán tại quầy
        </h2>

        <div>
          <label htmlFor="pos-customer-phone" className="text-xs font-medium text-stone-600">
            SĐT khách hàng (tuỳ chọn)
          </label>
          <input
            id="pos-customer-phone"
            type="tel"
            inputMode="tel"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="0901 234 567"
            className="mt-1 min-h-[40px] w-full rounded-lg border border-stone-300 px-3 text-sm tabular-nums focus:border-stone-900 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-stone-500">
            Lưu lên đơn để tra cứu bảo hành &amp; chăm sóc hậu mãi.
          </p>
        </div>

        <div>
          <label htmlFor="pos-voucher" className="text-xs font-medium text-stone-600">
            Mã giảm giá
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="pos-voucher"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
              placeholder="KOMA10"
              className="min-h-[40px] flex-1 rounded-lg border border-stone-300 px-3 text-sm uppercase focus:border-stone-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleApplyVoucher()}
              className="min-h-[40px] rounded-lg border border-stone-300 px-3 text-xs font-medium hover:bg-stone-100"
            >
              Áp dụng
            </button>
          </div>
          {voucherMessage ? (
            <p className="mt-1 text-[11px] text-stone-600">{voucherMessage}</p>
          ) : null}
        </div>

        <fieldset>
          <legend className="text-xs font-medium text-stone-600">Phương thức thanh toán</legend>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {(Object.keys(PAYMENT_LABELS) as PaymentMethod[]).map((method) => (
              <button
                key={method}
                type="button"
                aria-pressed={paymentMethod === method}
                onClick={() => setPaymentMethod(method)}
                className={`min-h-[40px] rounded-lg border px-2 text-xs font-medium ${
                  paymentMethod === method
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-300 bg-white hover:bg-stone-100"
                }`}
              >
                {PAYMENT_LABELS[method]}
              </button>
            ))}
          </div>
        </fieldset>

        <dl className="space-y-1.5 border-t border-stone-200 pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-stone-500">Tạm tính</dt>
            <dd className="tabular-nums">{formatVnd(subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">Giảm giá</dt>
            <dd className="tabular-nums">−{formatVnd(discountVnd)}</dd>
          </div>
          <div className="flex justify-between text-base font-semibold">
            <dt>Khách phải trả</dt>
            <dd className="tabular-nums">{formatVnd(total)}</dd>
          </div>
        </dl>

        {checkoutError ? (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
            {checkoutError}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => void handleCheckout()}
          disabled={lines.length === 0 || placing}
          className="flex min-h-[48px] w-full items-center justify-center rounded-lg bg-stone-900 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-40"
        >
          {placing ? "Đang tạo đơn…" : `Thu tiền · ${formatVnd(total)}`}
        </button>

        <p className="flex items-center gap-1 text-[11px] text-stone-400">
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Đổi/trả tại quầy hỗ trợ sau khi tạo đơn.
        </p>
      </aside>
    </div>
  );
}

function ShiftSummaryCard({
  shift,
  warehouseCode,
}: {
  shift: ShiftSummary;
  warehouseCode: string | null;
}) {
  const payments = Array.isArray(shift.payments) ? shift.payments : [];
  const labelForMethod = (method: string) =>
    method === "CASH" ? "Tiền mặt" : method === "POS_QR" ? "Chuyển khoản QR" : method;

  return (
    <section className="no-print rounded-xl border border-stone-200 bg-white p-4">
      <h2 className="text-sm font-semibold">
        Ca bán hàng {shift.business_date}
        {warehouseCode ? ` · ${warehouseCode}` : ""}
      </h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-[11px] text-stone-500 uppercase">Số đơn</dt>
          <dd className="font-semibold tabular-nums">{shift.order_count ?? 0}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-stone-500 uppercase">Doanh thu</dt>
          <dd className="font-semibold tabular-nums">{formatVnd(shift.sales_vnd ?? 0)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-stone-500 uppercase">Hoàn tiền</dt>
          <dd className="font-semibold tabular-nums">{formatVnd(shift.refund_vnd ?? 0)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-stone-500 uppercase">Thực thu</dt>
          <dd className="font-semibold tabular-nums">{formatVnd(shift.net_collected_vnd ?? 0)}</dd>
        </div>
      </dl>
      {payments.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2 text-[11px]">
          {payments.map((p) => (
            <li key={p.method} className="rounded-full bg-stone-100 px-2.5 py-1">
              {labelForMethod(p.method)}: {formatVnd(p.amount_vnd)}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
