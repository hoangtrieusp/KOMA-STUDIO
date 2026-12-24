"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { XCircle } from "lucide-react";

export function CheckoutCancelView() {
  const params = useSearchParams();
  const orderCode = params.get("orderCode") || params.get("order_code");

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-amber-50/70 p-8 text-center">
      <XCircle className="mx-auto h-10 w-10 text-amber-600" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-semibold text-amber-950">Đã huỷ phiên thanh toán</h1>
      <p className="mt-2 text-sm text-amber-900">
        Giao dịch chuyển khoản QR chưa hoàn tất. Bạn có thể kiểm tra lại trạng thái đơn trong mục
        Tài khoản hoặc quay lại giỏ hàng để đặt lại.
      </p>
      {orderCode ? (
        <p className="mt-3 text-xs text-amber-800">
          Mã giao dịch:{" "}
          <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold">{orderCode}</span>
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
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
