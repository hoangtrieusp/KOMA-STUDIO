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
import { formatStoreName } from "@/lib/store-display";
import { formatVnd } from "@/lib/format";
import { getStoredAttribution, trackMarketingEvent } from "@/lib/tracking";
import { readStoredVoucher, writeStoredVoucher } from "@/lib/voucher-storage";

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
const VN_PHONE_RE = /^(0|\+84)(3|5|7|8|9)\d{8}$/;

/** 34 tỉnh/thành phố Việt Nam theo địa giới hành chính 2 cấp (hiệu lực từ 01/07/2025). */
const VN_PROVINCES = [
  "TP. Hồ Chí Minh",
  "TP. Hà Nội",
  "TP. Đà Nẵng",
  "TP. Hải Phòng",
  "TP. Cần Thơ",
  "TP. Huế",
  "An Giang",
  "Bắc Ninh",
  "Cà Mau",
  "Cao Bằng",
  "Đắk Lắk",
  "Điện Biên",
  "Đồng Nai",
  "Đồng Tháp",
  "Gia Lai",
  "Hà Tĩnh",
  "Hưng Yên",
  "Khánh Hòa",
  "Lai Châu",
  "Lâm Đồng",
  "Lạng Sơn",
  "Lào Cai",
  "Nghệ An",
  "Ninh Bình",
  "Phú Thọ",
  "Quảng Ngãi",
  "Quảng Ninh",
  "Quảng Trị",
  "Sơn La",
  "Tây Ninh",
  "Thái Nguyên",
  "Thanh Hóa",
  "Tuyên Quang",
  "Vĩnh Long",
] as const;

interface CheckoutResult {
  order_id?: string;
  order_code: string;
  total_vnd?: number;
  payment_url?: string | null;
  payment_warning?: string | null;
}

export function CheckoutForm() {
  const lines = useSyncExternalStore(subscribeToCart, readCart, getServerCartSnapshot);
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("DELIVERY");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("COD");
  const [bopisStore, setBopisStore] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [phone, setPhone] = useState("");
  const [province, setProvince] = useState<string>("TP. Hồ Chí Minh");
  const [ward, setWard] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [note, setNote] = useState("");
  const [voucher, setVoucher] = useState<AppliedVoucher | null>(() => readStoredVoucher());
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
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
    setNeedsLogin(false);

    if (lines.length === 0) {
      setError("Giỏ hàng đang trống.");
      return;
    }
    if (!receiverName.trim() || !phone.trim()) {
      setError("Vui lòng nhập họ tên và số điện thoại người nhận.");
      return;
    }
    const cleanPhone = phone.replace(/[\s.-]/g, "");
    if (!VN_PHONE_RE.test(cleanPhone)) {
      setError("Số điện thoại chưa đúng định dạng Việt Nam (VD: 0901234567).");
      return;
    }
    if (fulfillment === "DELIVERY" && (!streetAddress.trim() || !ward.trim() || !province)) {
      setError("Vui lòng nhập đầy đủ số nhà/đường, Phường/Xã và Tỉnh/Thành phố.");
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

    const composedAddress =
      fulfillment === "DELIVERY"
        ? [streetAddress.trim(), ward.trim(), province, `SĐT: ${cleanPhone}`, note.trim()]
            .filter(Boolean)
            .join(", ")
            .slice(0, 300)
        : null;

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
        setNeedsLogin(true);
        setError("Vui lòng đăng nhập tài khoản để hoàn tất đặt hàng (giỏ hàng của bạn vẫn được giữ nguyên).");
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
          shipping_address: composedAddress,
          utm_source: attribution.utm_source ?? null,
          utm_medium: attribution.utm_medium ?? null,
          utm_campaign: attribution.utm_campaign ?? null,
          ref_code: attribution.ref_code ?? null,
          email_marketing_opt_in: marketingOptIn,
        }),
      });

      if (!res.ok) {
        if (res.status === 401) {
          setNeedsLogin(true);
        }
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
      let paymentWarning: string | null = null;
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
          if (!paymentUrl) {
            paymentWarning =
              "Đơn hàng đã được tạo nhưng chưa thể mở cổng thanh toán payOS lúc này. Vui lòng thử tạo lại liên kết thanh toán bên dưới hoặc thanh toán lại trong mục Tài khoản.";
          }
        } catch {
          paymentWarning =
            "Đơn hàng đã được tạo nhưng mất kết nối khi khởi tạo liên kết payOS. Vui lòng thử tạo lại liên kết thanh toán bên dưới.";
        }
      }

      void trackMarketingEvent({ event_type: "purchase" });
      clearCart();
      writeStoredVoucher(null);
      setSuccess({
        order_id: payload.order_id,
        order_code: payload.order_code ?? "(đang cập nhật)",
        total_vnd: payload.total_vnd,
        payment_url: paymentUrl,
        payment_warning: paymentWarning,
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

  async function handleRetryPaymentLink() {
    if (!success?.order_id || retryingPayment) return;
    setRetryingPayment(true);
    try {
      const linkRes = await fetch("/api/backend/api/v1/payments/payos/create-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          order_id: success.order_id,
          idempotency_key: crypto.randomUUID(),
        }),
      });
      if (linkRes.ok) {
        const linkData = (await linkRes.json()) as { checkout_url?: string | null };
        if (linkData.checkout_url) {
          window.location.href = linkData.checkout_url;
          return;
        }
      }
      setSuccess((prev) =>
        prev
          ? {
              ...prev,
              payment_warning:
                "Chưa thể kết nối cổng thanh toán payOS. Bạn có thể thanh toán lại sau trong mục Tài khoản.",
            }
          : prev,
      );
    } catch {
      setSuccess((prev) =>
        prev
          ? {
              ...prev,
              payment_warning:
                "Lỗi kết nối máy chủ thanh toán. Vui lòng thử lại sau trong mục Tài khoản.",
            }
          : prev,
      );
    } finally {
      setRetryingPayment(false);
    }
  }

  if (success) {
    const hasPaymentWarning = Boolean(success.payment_warning);
    return (
      <div
        className={`rounded-xl border p-6 text-center ${
          hasPaymentWarning
            ? "border-amber-200 bg-amber-50"
            : "border-emerald-200 bg-emerald-50"
        }`}
      >
        <CheckCircle2
          className={`mx-auto h-9 w-9 ${hasPaymentWarning ? "text-amber-600" : "text-emerald-600"}`}
          aria-hidden="true"
        />
        <h2
          className={`mt-3 text-lg font-semibold ${
            hasPaymentWarning ? "text-amber-950" : "text-emerald-900"
          }`}
        >
          {hasPaymentWarning ? "Đơn hàng đã tạo — chờ thanh toán" : "Đặt hàng thành công!"}
        </h2>
        <p
          className={`mt-1 text-sm ${hasPaymentWarning ? "text-amber-900" : "text-emerald-800"}`}
        >
          Mã đơn hàng: <span className="font-mono font-semibold">{success.order_code}</span>
        </p>
        {hasPaymentWarning ? (
          <p role="alert" className="mx-auto mt-2 max-w-md text-xs text-amber-900">
            {success.payment_warning}
          </p>
        ) : (
          <p className="mt-1 text-xs text-emerald-700">
            Bạn có thể theo dõi trạng thái đơn hàng và tải hoá đơn có chữ ký số ngay trong mục Tài
            khoản.
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          {hasPaymentWarning && success.order_id ? (
            <button
              type="button"
              disabled={retryingPayment}
              onClick={() => void handleRetryPaymentLink()}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-amber-700 px-5 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
            >
              {retryingPayment ? "Đang tạo liên kết…" : "Thử tạo lại liên kết thanh toán"}
            </button>
          ) : null}
          <Link
            href="/account"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-emerald-700 px-5 text-sm font-medium text-white hover:bg-emerald-600"
          >
            Xem đơn hàng của tôi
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

  if (lines.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center">
        <p className="text-sm text-neutral-600">Giỏ hàng đang trống, chưa thể thanh toán.</p>
        <Link
          href="/products"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Quay lại bộ sưu tập
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-6 md:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <fieldset className="rounded-xl border border-neutral-200 bg-white p-5">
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
              label="Nhận tại cửa hàng"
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
                className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm"
              >
                {stores.length === 0 ? <option value="">Đang tải cửa hàng…</option> : null}
                {stores.map((store) => (
                  <option key={store.code} value={store.id ?? store.code}>
                    {formatStoreName(store.code, store.name)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </fieldset>

        <fieldset className="rounded-xl border border-neutral-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold">Thông tin người nhận</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-neutral-600">
              Họ và tên
              <input
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                required
                placeholder="Nguyễn Văn An"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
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
                placeholder="0901234567"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
              />
            </label>
          </div>
          {fulfillment === "DELIVERY" ? (
            <div className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-neutral-600">
                  Tỉnh / Thành phố (địa giới 2 cấp)
                  <select
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    required
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm focus:border-neutral-900 focus:outline-none"
                  >
                    {VN_PROVINCES.map((prov) => (
                      <option key={prov} value={prov}>
                        {prov}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-neutral-600">
                  Phường / Xã
                  <input
                    value={ward}
                    onChange={(e) => setWard(e.target.value)}
                    required
                    maxLength={80}
                    placeholder="VD: Phường Tăng Nhơn Phú"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-neutral-600">
                Số nhà, tên đường
                <input
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="VD: 123 Lê Văn Việt"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
                />
              </label>
            </div>
          ) : null}
          <label className="mt-3 block text-xs font-medium text-neutral-600">
            Ghi chú giao hàng (tuỳ chọn)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={80}
              placeholder="Giao giờ hành chính, gọi trước khi đến…"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
          </label>
        </fieldset>

        <fieldset className="rounded-xl border border-neutral-200 bg-white p-5">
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
          onApplied={(next) => {
            setVoucher(next);
            writeStoredVoucher(next);
          }}
          onCleared={() => {
            setVoucher(null);
            writeStoredVoucher(null);
          }}
        />

        <fieldset className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold">Quyền dữ liệu cá nhân</legend>
          <label className="flex items-start gap-2.5 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => setPrivacyConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              Tôi đồng ý để KOMA STUDIO xử lý dữ liệu cá nhân của tôi cho mục đích xử lý đơn hàng,
              theo Luật Bảo vệ dữ liệu cá nhân 91/2025. <span className="text-red-600">*</span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>Tôi muốn nhận email khuyến mãi và bản tin thời trang (tuỳ chọn).</span>
          </label>
        </fieldset>
      </div>

      <aside className="h-fit rounded-xl border border-neutral-200 bg-white p-5">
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
          <div role="alert" className="mt-3 space-y-2 rounded-lg bg-red-50 px-3 py-2.5 text-xs text-red-800">
            <p>{error}</p>
            {needsLogin ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href="/login?next=/checkout"
                  className="inline-flex min-h-[36px] items-center rounded-md bg-neutral-900 px-3 font-medium text-white hover:bg-neutral-700"
                >
                  Đăng nhập ngay →
                </Link>
                <Link
                  href="/register?next=/checkout"
                  className="inline-flex min-h-[36px] items-center rounded-md border border-neutral-300 bg-white px-3 font-medium text-neutral-800 hover:bg-neutral-100"
                >
                  Đăng ký nhanh
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
        <button
          type="submit"
          disabled={submitting}
          className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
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
