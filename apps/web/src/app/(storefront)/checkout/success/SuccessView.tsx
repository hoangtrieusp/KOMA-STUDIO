"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, Download, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";

interface PaymentStatusPayload {
  order_id: string;
  order_code?: string;
  status: string;
  payment_status: string;
  paid_at?: string | null;
  has_receipt_signature?: boolean;
}

const MAX_POLL_ATTEMPTS = 20;
const MAX_SSE_RECONNECTS = 3;
const POLL_INTERVAL_MS = 3000;

export function CheckoutSuccessView() {
  const params = useSearchParams();
  const urlOrderId = params.get("order_id");
  const orderCodeParam = params.get("orderCode") || params.get("order_code");

  const [storedOrderId, setStoredOrderId] = useState<string | null>(null);
  const resolvedOrderId = urlOrderId || storedOrderId;
  const [statusData, setStatusData] = useState<PaymentStatusPayload | null>(null);
  const [checking, setChecking] = useState(Boolean(urlOrderId || orderCodeParam));
  const [pollCount, setPollCount] = useState(0);
  const [liveMode, setLiveMode] = useState<"sse" | "polling">("polling");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (urlOrderId) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const saved = window.sessionStorage.getItem("koma_last_payos_order_id");
        if (saved && active) {
          setStoredOrderId(saved);
          return;
        }
      } catch {
        // Ignore storage access errors.
      }
      // Cross-tab / mobile banking app fallback: resolve via authenticated payOS orderCode lookup.
      if (orderCodeParam && /^\d+$/.test(orderCodeParam)) {
        try {
          const res = await fetch(
            `/api/backend/api/v1/payments/by-payos-code/${encodeURIComponent(orderCodeParam)}/status`,
            { credentials: "include", cache: "no-store" },
          );
          if (!active) return;
          if (res.ok) {
            const data = (await res.json()) as PaymentStatusPayload;
            setStatusData(data);
            setStoredOrderId(data.order_id);
            setChecking(false);
            return;
          }
          if (res.status === 401) {
            setErrorMsg(
              "Vui lòng đăng nhập tài khoản đã đặt hàng để xác thực trạng thái giao dịch.",
            );
          }
        } catch {
          // Fall through to manual check UI.
        }
      }
      if (active) setChecking(false);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [urlOrderId, orderCodeParam]);

  const fetchStatus = useCallback(async (oid: string): Promise<PaymentStatusPayload | null> => {
    setChecking(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/payments/orders/${encodeURIComponent(oid)}/status`,
        { credentials: "include", cache: "no-store" },
      );
      if (res.status === 401) {
        setErrorMsg("Vui lòng đăng nhập tài khoản đã đặt hàng để xác thực trạng thái giao dịch.");
        return null;
      }
      if (!res.ok) {
        setErrorMsg("Không thể truy vấn trạng thái thanh toán từ máy chủ lúc này.");
        return null;
      }
      const data = (await res.json()) as PaymentStatusPayload;
      setStatusData(data);
      return data;
    } catch {
      setErrorMsg("Mất kết nối máy chủ khi xác thực giao dịch.");
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!resolvedOrderId) return;
    let active = true;
    let attempts = 0;
    let timer: number | null = null;
    let sse: EventSource | null = null;
    let fallbackStarted = false;

    async function poll() {
      if (!active || !resolvedOrderId) return;
      attempts += 1;
      setPollCount(attempts);
      const data = await fetchStatus(resolvedOrderId);
      if (!active) return;
      const done =
        data?.payment_status === "PAID" ||
        data?.status === "CANCELLED" ||
        data?.status === "FAILED";
      if (!done && attempts < MAX_POLL_ATTEMPTS) {
        timer = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
      }
    }

    function startPollingFallback() {
      if (!active || fallbackStarted) return;
      fallbackStarted = true;
      setLiveMode("polling");
      void poll();
    }

    if (typeof EventSource !== "undefined") {
      try {
        let sseErrors = 0;
        const streamUrl = `/api/backend/api/v1/payments/orders/${encodeURIComponent(resolvedOrderId)}/stream`;
        sse = new EventSource(streamUrl, { withCredentials: true });
        sse.addEventListener("status", (event) => {
          if (!active) return;
          try {
            const payload = JSON.parse((event as MessageEvent).data) as PaymentStatusPayload;
            sseErrors = 0;
            setLiveMode("sse");
            setChecking(false);
            setErrorMsg(null);
            setStatusData(payload);
            const done =
              payload.payment_status === "PAID" ||
              payload.status === "CANCELLED" ||
              payload.status === "FAILED";
            if (done && sse) {
              sse.close();
              sse = null;
            }
          } catch {
            // Ignore malformed SSE frame.
          }
        });
        sse.onerror = () => {
          sseErrors += 1;
          // Allow native EventSource auto-reconnect (using server retry: 3000) for transient blips.
          if (sseErrors < MAX_SSE_RECONNECTS && sse?.readyState === EventSource.CONNECTING) {
            return;
          }
          if (sse) {
            sse.close();
            sse = null;
          }
          startPollingFallback();
        };
      } catch {
        startPollingFallback();
      }
    } else {
      const initTimer = window.setTimeout(() => startPollingFallback(), 0);
      timer = initTimer;
    }

    return () => {
      active = false;
      if (sse) sse.close();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [resolvedOrderId, fetchStatus]);

  const isPaid = statusData?.payment_status === "PAID";
  const isCancelled = statusData?.status === "CANCELLED" || statusData?.status === "FAILED";
  const isPaidNeedsRefund = isPaid && isCancelled;
  const displayOrderCode = statusData?.order_code || orderCodeParam;

  if (isPaidNeedsRefund) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-amber-50/70 p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold text-amber-950">
          Đã ghi nhận thanh toán — đang đối soát hoàn tiền
        </h1>
        <p className="mt-2 text-sm text-amber-900">
          Khoản chuyển khoản của bạn đến sau khi thời gian giữ tồn kho kết thúc hoặc đơn hàng đã bị
          hủy. Hệ thống đã đánh dấu trạng thái{" "}
          <span className="font-mono font-semibold">PAID_NEEDS_REFUND</span> và ghi sổ đối soát để
          bộ phận CSKH hoàn tiền tự động.
        </p>
        {displayOrderCode ? (
          <p className="mt-3 text-xs text-amber-800">
            Mã đơn hàng:{" "}
            <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold">
              {displayOrderCode}
            </span>
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/account"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-amber-700 px-5 text-sm font-medium text-white hover:bg-amber-600"
          >
            Kiểm tra đơn hàng
          </Link>
          <Link
            href="/products"
            className="inline-flex min-h-[44px] items-center rounded-lg border border-amber-300 bg-white px-5 text-sm font-medium text-amber-900 hover:bg-amber-100"
          >
            Đặt lại đơn mới
          </Link>
        </div>
      </div>
    );
  }

  if (isPaid) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-emerald-200 bg-emerald-50/70 p-8 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold text-emerald-950">
          Thanh toán đã được xác thực
        </h1>
        <p className="mt-2 text-sm text-emerald-900">
          Máy chủ KOMA STUDIO đã xác nhận giao dịch thành công và phát hành biên lai điện tử nội bộ
          có chữ ký số HMAC-SHA256 cho đơn hàng của bạn.
        </p>
        {displayOrderCode ? (
          <p className="mt-3 text-xs text-emerald-800">
            Mã đơn hàng:{" "}
            <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold">
              {displayOrderCode}
            </span>
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {resolvedOrderId ? (
            <a
              href={`/api/backend/api/v1/orders/${encodeURIComponent(resolvedOrderId)}/receipt.pdf`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-700 px-5 text-sm font-medium text-white hover:bg-emerald-600"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Tải biên lai điện tử (PDF)
            </a>
          ) : null}
          {displayOrderCode ? (
            <Link
              href={`/verify?code=${encodeURIComponent(displayOrderCode)}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-5 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Xác thực công khai
            </Link>
          ) : null}
          <Link
            href="/account"
            className="inline-flex min-h-[44px] items-center rounded-lg border border-emerald-300 bg-white px-5 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
          >
            Xem đơn hàng
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-amber-50/70 p-8 text-center">
      {isCancelled || errorMsg || !resolvedOrderId ? (
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-700" aria-hidden="true" />
      ) : (
        <Clock className="mx-auto h-10 w-10 animate-pulse text-amber-700" aria-hidden="true" />
      )}
      <h1 className="mt-4 text-xl font-semibold text-amber-950">
        {isCancelled
          ? "Giao dịch đã bị huỷ hoặc chưa hoàn tất"
          : resolvedOrderId
            ? "Đang xác thực thanh toán từ máy chủ"
            : "Chưa thể xác thực trạng thái giao dịch"}
      </h1>
      <p className="mt-2 text-sm text-amber-900">
        {errorMsg
          ? errorMsg
          : isCancelled
            ? "Đơn hàng chưa ghi nhận thanh toán thành công. Bạn có thể kiểm tra hoặc đặt lại trong mục Tài khoản."
            : resolvedOrderId
              ? liveMode === "sse"
                ? "Đang lắng nghe tín hiệu xác nhận thanh toán thời gian thực (SSE) từ payOS. Trang sẽ tự động cập nhật ngay khi ngân hàng xác nhận."
                : `Hệ thống đang đối soát webhook từ payOS (lần kiểm tra ${pollCount}/${MAX_POLL_ATTEMPTS}). Trang sẽ tự động cập nhật ngay khi ngân hàng xác nhận.`
              : "Chúng tôi không xác nhận thanh toán chỉ dựa trên tham số URL để đảm bảo toàn vẹn dữ liệu. Vui lòng kiểm tra trạng thái thực tế trong mục Tài khoản."}
      </p>
      {displayOrderCode ? (
        <p className="mt-3 text-xs text-amber-800">
          Mã tham chiếu:{" "}
          <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold">
            {displayOrderCode}
          </span>
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {resolvedOrderId ? (
          <button
            type="button"
            disabled={checking}
            onClick={() => void fetchStatus(resolvedOrderId)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-amber-700 px-5 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} aria-hidden="true" />
            {checking ? "Đang kiểm tra…" : "Kiểm tra lại ngay"}
          </button>
        ) : null}
        <Link
          href="/account"
          className="inline-flex min-h-[44px] items-center rounded-lg border border-amber-300 bg-white px-5 text-sm font-medium text-amber-900 hover:bg-amber-100"
        >
          Kiểm tra trong Tài khoản
        </Link>
      </div>
    </div>
  );
}
