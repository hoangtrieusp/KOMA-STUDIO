"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { CheckCircle2, MapPin, QrCode, Truck } from "lucide-react";
import { browserApi } from "@/lib/api/browser-client";
import {
  cartSubtotal,
  clearCart,
  getServerCartSnapshot,
  readCart,
  subscribeToCart,
} from "@/lib/cart";
import { type AppliedVoucher, VoucherBox } from "@/components/storefront/VoucherBox";
import { formatVnd } from "@/lib/format";
import { getStoredAttribution, trackMarketingEvent } from "@/lib/tracking";

type Fulfillment = "DELIVERY" | "BOPIS";
type PaymentMethod = "COD" | "PAYOS";
type StoreItem = {
  id?: string | null;
  code: string;
  name: string;
  supports_bopis: boolean;
  address?: string | null;
};

const FREE_SHIPPING_THRESHOLD_VND = 500_000;
const FLAT_SHIPPING_FEE_VND = 30_000;

interface CheckoutResult {
  order_code: string;
  total_vnd?: number;
  payment_url?: string | null;
}

export function CheckoutForm() {
  const lines = useSyncExternalStore(subscribeToCart, readCart, getServerCartSnapshot);
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("DELIVERY");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("COD");
  const [bopisStore, setBopisStore] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [voucher, setVoucher] = useState<AppliedVoucher | null>(null);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<CheckoutResult | null>(null);

  useEffect(() => {
    void trackMarketingEvent({ event_type: "begin_checkout" });

    browserApi
      .GET("/api/v1/catalog/stores", { params: {} })
      .then(({ data }) => {
        if (!data) return;
        const bopis = data.items.filter((s) => s.supports_bopis);
        setStores(bopis);
        const firstId = bopis[0]?.id ?? bopis[0]?.code ?? "";
        setBopisStore((prev) => prev || firstId);
      })
      .catch(() => {
        // Store list is optional for home delivery.
      });
  }, []);

  const subtotal = cartSubtotal(lines);
  const shippingFee =
    fulfillment === "BOPIS" || subtotal >= FREE_SHIPPING_THRESHOLD_VND ? 0 : FLAT_SHIPPING_FEE_VND;
  const discount = Math.min(voucher?.discount_vnd ?? 0, subtotal);
  const total = Math.max(0, subtotal - discount) + shippingFee;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (lines.length === 0) {
      setError("Giỏ hàng đang trống.");
      return;
    }
    if (!receiverName.trim() || !phone.trim()) {
      setError("Vui lòng nhập họ tên và số điện thoại người nhận.");
      return;
    }
    if (fulfillment === "DELIVERY" && !address.trim()) {
      setError("Vui lòng nhập địa chỉ giao hàng.");
      return;
    }
    if (fulfillment === "BOPIS" && !bopisStore) {
      setError("Vui lòng chọn cửa hàng nhận hàng.");
      return;
    }
    if (!privacyConsent) {
      setError("Vui lòng đồng ý xử lý dữ liệu cá nhân theo Luật 91/2025 để tiếp tục.");
      return;
    }

    setSubmitting(true);
    try {
      const cartSyncRes = await fetch("/api/backend/api/v1/orders/cart/items", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          items: lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })),
        }),
      });
      if (cartSyncRes.status === 401) {
        setError("Vui lòng đăng nhập tài khoản trước khi đặt hàng.");
        return;
      }
      if (!cartSyncRes.ok) {
        setError("Không thể đồng bộ giỏ hàng với máy chủ. Vui lòng thử lại.");
        return;
      }

      const attribution = getStoredAttribution();
      const res = await fetch("/api/backend/api/v1/orders/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          fulfillment,
          pickup_warehouse_id: fulfillment === "BOPIS" ? bopisStore : null,
          payment_method: paymentMethod,
          voucher_code: voucher?.code ?? null,
          receiver_name: receiverName.trim(),
          shipping_address: fulfillment === "DELIVERY" ? address.trim() : null,
          utm_source: attribution.utm_source ?? null,
          utm_medium: attribution.utm_medium ?? null,
          utm_campaign: attribution.utm_campaign ?? null,
          ref_code: attribution.ref_code ?? null,
          email_marketing_opt_in: marketingOptIn,
        }),
      });

      if (!res.ok) {
        setError(
          res.status === 401
            ? "Vui lòng đăng nhập tài khoản trước khi đặt hàng."
            : res.status === 409
              ? "Đơn hàng trùng lặp hoặc tồn kho vừa thay đổi. Vui lòng thử lại."
              : res.status === 422
                ? "Thông tin đơn hàng chưa hợp lệ. Vui lòng kiểm tra lại."
                : "Không thể tạo đơn hàng lúc này. Vui lòng thử lại sau.",
        );
        return;
      }

      const payload = (await res.json()) as {
        order_id?: string;
        order_code?: string;
        total_vnd?: number;
      };

      let paymentUrl: string | null = null;
      if (paymentMethod === "PAYOS" && payload.order_id) {
        try {
          const linkRes = await fetch("/api/backend/api/v1/payments/payos/create-link", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              order_id: payload.order_id,
              idempotency_key: crypto.randomUUID(),
            }),
          });
          if (linkRes.ok) {
            const linkData = (await linkRes.json()) as { checkout_url?: string | null };
            paymentUrl = linkData.checkout_url ?? null;
          }
        } catch {
          // Order already exists; let the user see confirmation and retry payment later.
        }
      }

      void trackMarketingEvent({ event_type: "purchase" });
      clearCart();
      setSuccess({
        order_code: payload.order_code ?? "(đang cập nhật)",
        total_vnd: payload.total_vnd,
        payment_url: paymentUrl,
      });
      if (paymentMethod === "PAYOS" && paymentUrl) {
        window.location.href = paymentUrl;
      }
    } catch {
      setError("Không thể kết nối máy chủ thanh toán.");
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold text-emerald-900">Đặt hàng thành công!</h2>
        <p className="mt-1 text-sm text-emerald-800">
          Mã đơn hàng: <span className="font-mono font-semibold">{success.order_code}</span>
        </p>
        <p className="mt-1 text-xs text-emerald-700">
          Hoá đơn số có chữ ký sẽ hiển thị trong mục Tài khoản khi đơn được xác nhận.
        </p>
        <Link
          href="/products"
          className="mt-5 inline-flex min-h-[44px] items-center rounded-lg bg-emerald-700 px-5 text-sm font-medium text-white hover:bg-emerald-600"
        >
          Tiếp tục mua sắm
        </Link>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="rounded-lg border border-neutral-200 bg-white p-6 text-center">
        <p className="text-sm text-neutral-600">Giỏ hàng đang trống, chưa thể thanh toán.</p>
        <Link href="/products" className="mt-4 inline-block text-sm font-medium underline">
          Quay lại bộ sưu tập
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-6 md:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <fieldset className="rounded-lg border border-neutral-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold">Hình thức nhận hàng</legend>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <ChoiceButton
              icon={<Truck className="h-4 w-4" aria-hidden="true" />}
              label="Giao tận nơi"
              active={fulfillment === "DELIVERY"}
              onClick={() => setFulfillment("DELIVERY")}
            />
            <ChoiceButton
              icon={<MapPin className="h-4 w-4" aria-hidden="true" />}
              label="Nhận tại cửa hàng (BOPIS)"
              active={fulfillment === "BOPIS"}
              onClick={() => setFulfillment("BOPIS")}
            />
          </div>

          {fulfillment === "BOPIS" ? (
            <label className="mt-3 block text-xs font-medium text-neutral-600">
              Cửa hàng nhận hàng
              <select
                value={bopisStore}
                onChange={(e) => setBopisStore(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm"
              >
                {stores.length === 0 ? <option value="">Đang tải cửa hàng…</option> : null}
                {stores.map((store) => (
                  <option key={store.code} value={store.id ?? store.code}>
                    {store.name} ({store.code})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </fieldset>

        <fieldset className="rounded-lg border border-neutral-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold">Thông tin người nhận</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-neutral-600">
              Họ tên
              <input
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                required
                className="mt-1 min-h-[40px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
              />
            </label>
            <label className="text-xs font-medium text-neutral-600">
              Số điện thoại
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className="mt-1 min-h-[40px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
              />
            </label>
          </div>
          {fulfillment === "DELIVERY" ? (
            <label className="mt-3 block text-xs font-medium text-neutral-600">
              Địa chỉ giao hàng
              <textarea
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                rows={2}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none"
              />
            </label>
          ) : null}
          <label className="mt-3 block text-xs font-medium text-neutral-600">
            Ghi chú (tuỳ chọn)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
          </label>
        </fieldset>

        <fieldset className="rounded-lg border border-neutral-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold">Phương thức thanh toán</legend>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <ChoiceButton
              icon={<Truck className="h-4 w-4" aria-hidden="true" />}
              label="Thanh toán khi nhận (COD)"
              active={paymentMethod === "COD"}
              onClick={() => setPaymentMethod("COD")}
            />
            <ChoiceButton
              icon={<QrCode className="h-4 w-4" aria-hidden="true" />}
              label="Chuyển khoản QR (payOS)"
              active={paymentMethod === "PAYOS"}
              onClick={() => setPaymentMethod("PAYOS")}
            />
          </div>
        </fieldset>

        <VoucherBox
          subtotalVnd={subtotal}
          applied={voucher}
          onApplied={setVoucher}
          onCleared={() => setVoucher(null)}
        />

        <fieldset className="space-y-3 rounded-lg border border-neutral-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold">Quyền dữ liệu cá nhân</legend>
          <label className="flex items-start gap-2 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => setPrivacyConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              Tôi đồng ý để KOMA STUDIO xử lý dữ liệu cá nhân của tôi cho mục đích xử lý đơn hàng,
              theo Luật Bảo vệ dữ liệu cá nhân 91/2025. <span className="text-red-600">*</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>Tôi muốn nhận email khuyến mãi và bản tin thời trang (tuỳ chọn).</span>
          </label>
        </fieldset>
      </div>

      <aside className="h-fit rounded-lg border border-neutral-200 bg-white p-5">
        <h2 className="text-sm font-semibold">Đơn hàng ({lines.length} sản phẩm)</h2>
        <ul className="mt-3 space-y-1.5 text-xs">
          {lines.map((l) => (
            <li key={l.variant_id} className="flex justify-between gap-2">
              <span className="min-w-0 truncate text-neutral-600">
                {l.name} × {l.qty}
              </span>
              <span className="shrink-0 tabular-nums">{formatVnd(l.price_vnd * l.qty)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1.5 border-t border-neutral-200 pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-neutral-500">Tạm tính</dt>
            <dd className="tabular-nums">{formatVnd(subtotal)}</dd>
          </div>
          {voucher ? (
            <div className="flex justify-between">
              <dt className="text-neutral-500">Mã {voucher.code}</dt>
              <dd className="tabular-nums text-emerald-700">−{formatVnd(discount)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between">
            <dt className="text-neutral-500">Vận chuyển</dt>
            <dd className="tabular-nums">
              {shippingFee === 0 ? "Miễn phí" : formatVnd(shippingFee)}
            </dd>
          </div>
          <div className="flex justify-between border-t border-neutral-200 pt-1.5 font-semibold">
            <dt>Tổng cộng</dt>
            <dd className="tabular-nums">{formatVnd(total)}</dd>
          </div>
        </dl>
        {error ? (
          <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={submitting}
          className="mt-4 flex min-h-[44px] w-full items-center justify-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
        >
          {submitting ? "Đang xử lý…" : "Đặt hàng"}
        </button>
        <p className="mt-2 text-[11px] text-neutral-400">
          Giá trị đơn tính bằng VND (số nguyên), không làm tròn thập phân.
        </p>
      </aside>
    </form>
  );
}

function ChoiceButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-left text-xs font-medium transition-colors ${
        active
          ? "border-neutral-900 bg-neutral-900 text-white"
          : "border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-100"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
