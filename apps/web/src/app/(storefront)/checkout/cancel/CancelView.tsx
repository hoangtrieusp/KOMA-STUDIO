"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { RefreshCw, XCircle } from "lucide-react";

interface CancelStatusPayload {
  order_id: string;
  order_code: string;
  status: string;
  payment_status: string;
}

export function CheckoutCancelView() {
  const params = useSearchParams();
  const orderCode = params.get("orderCode") || params.get("order_code");
  const payosStatus = params.get("status");

  const [orderInfo, setOrderInfo] = useState<CancelStatusPayload | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderCode || !/^\d+$/.test(orderCode)) return;
    let active = true;
    fetch(`/api/backend/api/v1/payments/by-payos-code/${encodeURIComponent(orderCode)}/cancel`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok || !active) return;
        const data = (await res.json()) as CancelStatusPayload;
        if (active) setOrderInfo(data);
      })
      .catch(() => {
        // Non-blocking: user can still manage the order from /account.
      });
    return () => {
      active = false;
    };
  }, [orderCode]);

  async function handleRetryPayment() {
    if (!orderInfo?.order_id || retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const idemKey = `retry-${orderInfo.order_id.slice(0, 8)}-${Date.now()}`;
      try {
        window.sessionStorage.setItem("koma_last_payos_order_id", orderInfo.order_id);
      } catch {
        // Ignore storage errors.
      }
      const res = await fetch("/api/backend/api/v1/payments/payos/create-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          order_id: orderInfo.order_id,
          idempotency_key: idemKey,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { checkout_url?: string | null };
        if (data.checkout_url) {
          window.location.href = data.checkout_url;
          return;
        }
      }
      const err = (await res.json().catch(() => null)) as { message?: string } | null;
      setRetryError(
        err?.message ??
          "Không thể tạo liên kết thanh toán mới (có thể phiên giữ chỗ đã hết hạn). Vui lòng kiểm tra trong mục Tài khoản.",
      );
    } catch {
      setRetryError("Không thể kết nối máy chủ thanh toán. Vui lòng thử lại.");
    } finally {
      setRetrying(false);
    }
  }

  const canRetry =
    orderInfo !== null &&
    orderInfo.status === "PENDING_PAYMENT" &&
    orderInfo.payment_status !== "PAID";

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-amber-50/70 p-8 text-center">
      <XCircle className="mx-auto h-10 w-10 text-amber-600" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-semibold text-amber-950">Đã huỷ phiên thanh toán</h1>
      <p className="mt-2 text-sm text-amber-900">
        {orderInfo?.payment_status === "PAID"
          ? "Máy chủ ghi nhận đơn hàng này đã được thanh toán thành công."
          : "Giao dịch chuyển khoản VietQR chưa hoàn tất và liên kết thanh toán cũ đã được đóng. Bạn có thể thanh toán lại hoặc kiểm tra đơn trong mục Tài khoản."}
      </p>
      {orderInfo?.order_code || orderCode ? (
        <p className="mt-3 text-xs text-amber-800">
          Mã đơn / tham chiếu:{" "}
          <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold">
            {orderInfo?.order_code ?? orderCode}
          </span>
          {payosStatus ? (
            <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 font-mono text-[11px]">
              {payosStatus}
            </span>
          ) : null}
        </p>
      ) : null}
      {retryError ? (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
          {retryError}
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {canRetry ? (
          <button
            type="button"
            disabled={retrying}
            onClick={() => void handleRetryPayment()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-amber-700 px-5 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`} aria-hidden="true" />
            {retrying ? "Đang tạo liên kết…" : "Thanh toán lại ngay"}
          </button>
        ) : null}
        <Link
          href="/account"
          className="inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Kiểm tra đơn trong Tài khoản
        </Link>
        <Link
          href="/products"
          className="inline-flex min-h-[44px] items-center rounded-lg border border-neutral-300 bg-white px-5 text-sm font-medium text-neutral-800 hover:bg-neutral-100"
        >
          Quay lại bộ sưu tập
        </Link>
      </div>
    </div>
  );
}
