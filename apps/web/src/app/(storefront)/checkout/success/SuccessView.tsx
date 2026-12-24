"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

export function CheckoutSuccessView() {
  const params = useSearchParams();
  const orderCode = params.get("orderCode") || params.get("order_code");
  const status = params.get("status");

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-emerald-200 bg-emerald-50/70 p-8 text-center">
      <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-semibold text-emerald-950">Thanh toán thành công</h1>
      <p className="mt-2 text-sm text-emerald-900">
        Cảm ơn bạn đã mua sắm tại KOMA STUDIO. Hệ thống đang xác nhận giao dịch và phát hành hoá
        đơn điện tử có chữ ký số cho đơn hàng của bạn.
      </p>
      {orderCode ? (
        <p className="mt-3 text-xs text-emerald-800">
          Mã giao dịch payOS:{" "}
          <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold">{orderCode}</span>
          {status ? ` · ${status}` : ""}
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          href="/account"
          className="inline-flex min-h-[44px] items-center rounded-lg bg-emerald-700 px-5 text-sm font-medium text-white hover:bg-emerald-600"
        >
          Xem đơn hàng & Tải hoá đơn PDF
        </Link>
        <Link
          href="/products"
          className="inline-flex min-h-[44px] items-center rounded-lg border border-emerald-300 bg-white px-5 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
        >
          Tiếp tục mua sắm
        </Link>
      </div>
    </div>
  );
}
