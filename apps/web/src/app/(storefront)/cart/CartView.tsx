"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { KomaImage } from "@/components/KomaImage";
import { type AppliedVoucher, VoucherBox } from "@/components/storefront/VoucherBox";
import {
  cartSubtotal,
  getServerCartSnapshot,
  readCart,
  subscribeToCart,
  updateCartQty,
} from "@/lib/cart";
import { formatVnd } from "@/lib/format";
import { trackGa4RecommendedEvent } from "@/lib/tracking";
import { readStoredVoucher, writeStoredVoucher } from "@/lib/voucher-storage";

const FREE_SHIPPING_THRESHOLD_VND = 500_000;
const ESTIMATED_STANDARD_SHIPPING_VND = 30_000;

export function CartView() {
  const lines = useSyncExternalStore(subscribeToCart, readCart, getServerCartSnapshot);
  const [voucher, setVoucher] = useState<AppliedVoucher | null>(() => readStoredVoucher());
  const viewCartSentRef = useRef(false);

  useEffect(() => {
    if (viewCartSentRef.current || lines.length === 0) return;
    viewCartSentRef.current = true;
    trackGa4RecommendedEvent({
      event_name: "view_cart",
      value_vnd: cartSubtotal(lines),
      items: lines.map((line) => ({
        item_id: line.variant_id,
        item_name: line.name,
        item_variant: line.variant_label,
        price: line.price_vnd,
        quantity: line.qty,
      })),
    });
  }, [lines]);

  function handleQtyChange(line: (typeof lines)[number], nextQty: number) {
    if (nextQty <= 0) {
      trackGa4RecommendedEvent({
        event_name: "remove_from_cart",
        value_vnd: line.price_vnd * line.qty,
        items: [
          {
            item_id: line.variant_id,
            item_name: line.name,
            item_variant: line.variant_label,
            price: line.price_vnd,
            quantity: line.qty,
          },
        ],
      });
    }
    updateCartQty(line.variant_id, nextQty);
  }

  function handleApplyVoucher(next: AppliedVoucher) {
    setVoucher(next);
    writeStoredVoucher(next);
  }

  function handleClearVoucher() {
    setVoucher(null);
    writeStoredVoucher(null);
  }

  if (lines.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center">
        <p className="text-sm text-neutral-600">Giỏ hàng đang trống.</p>
        <Link
          href="/products"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Tiếp tục mua sắm
        </Link>
      </div>
    );
  }

  const subtotal = cartSubtotal(lines);
  const discount = Math.min(voucher?.discount_vnd ?? 0, subtotal);
  const remaining = Math.max(0, FREE_SHIPPING_THRESHOLD_VND - subtotal);
  const shippingVnd = remaining === 0 ? 0 : ESTIMATED_STANDARD_SHIPPING_VND;
  const estimatedTotal = Math.max(0, subtotal - discount) + shippingVnd;

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_340px]">
      <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
        {lines.map((line) => (
          <li key={line.variant_id} className="flex items-center gap-4 p-4">
            <Link
              href={`/products/${line.slug}`}
              className="w-16 shrink-0 overflow-hidden rounded-lg border border-neutral-200"
            >
              <KomaImage src={line.image_src ?? ""} alt={line.name} sizes="64px" />
            </Link>
            <div className="min-w-0 flex-1">
              <Link
                href={`/products/${line.slug}`}
                className="line-clamp-2 text-sm font-medium hover:underline"
              >
                {line.name}
              </Link>
              <p className="mt-0.5 text-xs text-neutral-500">{line.variant_label}</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">{formatVnd(line.price_vnd)}</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Giảm số lượng"
                onClick={() => handleQtyChange(line, line.qty - 1)}
                className="flex h-11 w-11 items-center justify-center rounded-md border border-neutral-200 hover:bg-neutral-100"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="w-8 text-center text-sm font-medium tabular-nums">{line.qty}</span>
              <button
                type="button"
                aria-label="Tăng số lượng"
                onClick={() => handleQtyChange(line, line.qty + 1)}
                className="flex h-11 w-11 items-center justify-center rounded-md border border-neutral-200 hover:bg-neutral-100"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Xoá sản phẩm"
                onClick={() => handleQtyChange(line, 0)}
                className="ml-1 flex h-11 w-11 items-center justify-center rounded-md text-neutral-400 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      <aside className="h-fit space-y-4">
        <VoucherBox
          subtotalVnd={subtotal}
          applied={voucher}
          onApplied={handleApplyVoucher}
          onCleared={handleClearVoucher}
        />
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-sm font-semibold">Tóm tắt đơn hàng</h2>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-neutral-500">Tạm tính</dt>
              <dd className="font-medium tabular-nums">{formatVnd(subtotal)}</dd>
            </div>
            {voucher ? (
              <div className="flex justify-between text-emerald-700">
                <dt>Mã {voucher.code}</dt>
                <dd className="font-medium tabular-nums">−{formatVnd(discount)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt className="text-neutral-500">Vận chuyển (dự kiến)</dt>
              <dd
                className={
                  shippingVnd === 0
                    ? "font-medium text-emerald-700"
                    : "font-medium tabular-nums text-neutral-900"
                }
              >
                {shippingVnd === 0 ? "Miễn phí" : formatVnd(shippingVnd)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-neutral-200 pt-2 font-semibold">
              <dt>Tổng dự kiến</dt>
              <dd className="tabular-nums">{formatVnd(estimatedTotal)}</dd>
            </div>
          </dl>
          {remaining > 0 ? (
            <p className="mt-2 rounded-md bg-neutral-50 px-3 py-2 text-xs text-neutral-600">
              Thêm {formatVnd(remaining)} để được miễn phí vận chuyển, hoặc{" "}
              <span className="font-medium text-neutral-900">
                miễn phí khi nhận tại cửa hàng (BOPIS)
              </span>
              .
            </p>
          ) : null}
          <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">
            Giao dự kiến: TP.HCM / Hà Nội 1–2 ngày · Tỉnh khác 2–4 ngày làm việc. Hỗ trợ đổi trả
            miễn phí 14 ngày.
          </p>
          <Link
            href="/checkout"
            className="mt-4 flex min-h-[48px] items-center justify-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Tiến hành thanh toán
          </Link>
        </div>
      </aside>
    </div>
  );
}
