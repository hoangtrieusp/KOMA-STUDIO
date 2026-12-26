"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { CheckCircle2, Lock, MapPin, Pencil, QrCode, Truck, UserCheck } from "lucide-react";
import { browserApi } from "@/lib/api/browser-client";
import { VietQrCard } from "@/components/storefront/VietQrCard";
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
import {
  parseBackendShippingAddress,
  readSavedShippingProfile,
  writeSavedShippingProfile,
} from "@/lib/shipping-profile";
import {
  getStoredAttribution,
  trackGa4RecommendedEvent,
  trackMarketingEvent,
} from "@/lib/tracking";
import { PROVINCE_WARD_SUGGESTIONS, VN_PROVINCES } from "@/lib/vietnam-address";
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

interface AuthUserInfo {
  user_id: string;
  email: string;
  full_name?: string | null;
  role?: string;
  last_shipping_recipient?: string | null;
  last_shipping_address?: string | null;
}

const FREE_SHIPPING_THRESHOLD_VND = 500_000;
const FLAT_SHIPPING_FEE_VND = 30_000;
const VN_PHONE_RE = /^(0|\+84)(3|5|7|8|9)\d{8}$/;

interface CheckoutResult {
  order_id?: string;
  order_code: string;
  total_vnd?: number;
  payment_url?: string | null;
  qr_code?: string | null;
  expires_at?: string | null;
  payment_idempotency_key?: string | null;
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
  const [requestVatInvoice, setRequestVatInvoice] = useState(false);
  const [vatEntityName, setVatEntityName] = useState("");
  const [vatTaxId, setVatTaxId] = useState("");
  const [vatEmail, setVatEmail] = useState("");
  const [voucher, setVoucher] = useState<AppliedVoucher | null>(() => readStoredVoucher());
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<CheckoutResult | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserInfo | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [recipientLocked, setRecipientLocked] = useState(false);
  const [nameLocked, setNameLocked] = useState(false);

  useEffect(() => {
    const initialCart = readCart();
    void trackMarketingEvent({
      event_type: "begin_checkout",
      items: initialCart.map((line) => ({
        item_id: line.variant_id,
        item_name: line.name,
        item_variant: line.variant_label,
        price: line.price_vnd,
        quantity: line.qty,
      })),
    });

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

    let active = true;
    fetch("/api/auth/me?optional=1", { credentials: "include", cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = (await res.json()) as Partial<AuthUserInfo> & { authenticated?: boolean };
        if (data.authenticated === false || !data.user_id || !data.email) return null;
        return data as AuthUserInfo;
      })
      .then((user) => {
        if (!active) return;
        setAuthUser(user);
        if (!user) return;

        const saved = readSavedShippingProfile(user.user_id);
        const fromOrder = parseBackendShippingAddress(user.last_shipping_address);

        const prefillName = (
          saved?.receiverName ||
          user.full_name ||
          user.last_shipping_recipient ||
          ""
        ).trim();
        const prefillPhone = (saved?.phone || fromOrder.phone || "").trim();
        const prefillProvince = saved?.province || fromOrder.province || "TP. Hồ Chí Minh";
        const prefillWard = (saved?.ward || fromOrder.ward || "").trim();
        const prefillStreet = (saved?.streetAddress || fromOrder.streetAddress || "").trim();
        const prefillNote = (saved?.note || fromOrder.note || "").trim();

        if (prefillName) setReceiverName(prefillName);
        if (prefillPhone) setPhone(prefillPhone);
        if (prefillProvince) setProvince(prefillProvince);
        if (prefillWard) setWard(prefillWard);
        if (prefillStreet) setStreetAddress(prefillStreet);
        if (prefillNote) setNote(prefillNote);

        const cleanPrefillPhone = prefillPhone.replace(/[\s.-]/g, "");
        const hasFullDeliveryProfile = Boolean(
          prefillName &&
            VN_PHONE_RE.test(cleanPrefillPhone) &&
            prefillProvince &&
            prefillWard &&
            prefillStreet,
        );
        if (hasFullDeliveryProfile) {
          setRecipientLocked(true);
          setNameLocked(true);
        }
      })
      .catch(() => {
        // Ignore auth check failures; submit flow still guards authentication.
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });

    return () => {
      active = false;
    };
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

    const cleanTaxId = vatTaxId.replace(/\s+/g, "");
    if (requestVatInvoice) {
      if (!vatEntityName.trim()) {
        setError("Vui lòng nhập tên đơn vị hoặc họ tên người mua trên hóa đơn GTGT.");
        return;
      }
      if (!/^[0-9-]{10,14}$/.test(cleanTaxId)) {
        setError("Mã số thuế doanh nghiệp hoặc số CCCD phải gồm 10–14 chữ số.");
        return;
      }
      const targetVatEmail = (vatEmail.trim() || authUser?.email || "").trim();
      if (!targetVatEmail || !targetVatEmail.includes("@")) {
        setError("Vui lòng nhập email hợp lệ để nhận hóa đơn điện tử GTGT.");
        return;
      }
    }

    const vatTag = requestVatInvoice
      ? `[HĐ GTGT: MST ${cleanTaxId} | ${vatEntityName.trim().slice(0, 60)} | ${(vatEmail.trim() || authUser?.email || "").trim().slice(0, 60)}]`
      : "";

    const composedAddress =
      fulfillment === "DELIVERY"
        ? [streetAddress.trim(), ward.trim(), province, `SĐT: ${cleanPhone}`, note.trim(), vatTag]
            .filter(Boolean)
            .join(", ")
            .slice(0, 300)
        : vatTag
          ? vatTag.slice(0, 300)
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

      const gaCheckoutItems = lines.map((line) => ({
        item_id: line.variant_id,
        item_name: line.name,
        item_variant: line.variant_label,
        price: line.price_vnd,
        quantity: line.qty,
      }));
      trackGa4RecommendedEvent({
        event_name: "add_shipping_info",
        shipping_tier: fulfillment,
        coupon: voucher?.code ?? undefined,
        value_vnd: total,
        items: gaCheckoutItems,
      });
      trackGa4RecommendedEvent({
        event_name: "add_payment_info",
        payment_type: paymentMethod,
        coupon: voucher?.code ?? undefined,
        value_vnd: total,
        items: gaCheckoutItems,
      });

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
        reservation_expires_at?: string | null;
      };

      let paymentUrl: string | null = null;
      let qrCode: string | null = null;
      let linkExpiresAt: string | null = payload.reservation_expires_at ?? null;
      const paymentIdempotencyKey = payload.order_id ? `pay-${payload.order_id}` : null;
      let paymentWarning: string | null = null;
      if (paymentMethod === "PAYOS" && payload.order_id && paymentIdempotencyKey) {
        try {
          window.sessionStorage.setItem("koma_last_payos_order_id", payload.order_id);
        } catch {
          // Ignore storage errors.
        }
        try {
          const linkRes = await fetch("/api/backend/api/v1/payments/payos/create-link", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              order_id: payload.order_id,
              idempotency_key: paymentIdempotencyKey,
            }),
          });
          if (linkRes.ok) {
            const linkData = (await linkRes.json()) as {
              checkout_url?: string | null;
              qr_code?: string | null;
              expires_at?: string | null;
            };
            paymentUrl = linkData.checkout_url ?? null;
            qrCode = linkData.qr_code ?? null;
            if (linkData.expires_at) linkExpiresAt = linkData.expires_at;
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

      void trackMarketingEvent({
        event_type: "purchase",
        order_id: payload.order_id,
        value_vnd: payload.total_vnd,
        items: lines.map((line) => ({
          item_id: line.variant_id,
          item_name: line.name,
          item_variant: line.variant_label,
          price: line.price_vnd,
          quantity: line.qty,
        })),
        use_beacon: paymentMethod === "PAYOS" && Boolean(paymentUrl),
      });
      if (authUser?.user_id) {
        writeSavedShippingProfile(authUser.user_id, {
          receiverName: receiverName.trim(),
          phone: cleanPhone,
          province,
          ward: ward.trim(),
          streetAddress: streetAddress.trim(),
          note: note.trim(),
        });
      }
      clearCart();
      writeStoredVoucher(null);
      setSuccess({
        order_id: payload.order_id,
        order_code: payload.order_code ?? "(đang cập nhật)",
        total_vnd: payload.total_vnd,
        payment_url: paymentUrl,
        qr_code: qrCode,
        expires_at: linkExpiresAt,
        payment_idempotency_key: paymentIdempotencyKey,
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
      const idemKey = success.payment_idempotency_key ?? `pay-${success.order_id}`;
      try {
        window.sessionStorage.setItem("koma_last_payos_order_id", success.order_id);
      } catch {
        // Ignore storage errors.
      }
      const linkRes = await fetch("/api/backend/api/v1/payments/payos/create-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          order_id: success.order_id,
          idempotency_key: idemKey,
        }),
      });
      if (linkRes.ok) {
        const linkData = (await linkRes.json()) as {
          checkout_url?: string | null;
          qr_code?: string | null;
          expires_at?: string | null;
        };
        if (linkData.qr_code || linkData.expires_at) {
          setSuccess((prev) =>
            prev
              ? {
                  ...prev,
                  qr_code: linkData.qr_code ?? prev.qr_code,
                  expires_at: linkData.expires_at ?? prev.expires_at,
                }
              : prev,
          );
        }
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
        {success.expires_at || success.qr_code ? (
          <PaymentExpiryAndQr
            expiresAt={success.expires_at ?? null}
            qrCode={success.qr_code ?? null}
            orderCode={success.order_code}
            onRetryPayment={
              !hasPaymentWarning && success.order_id
                ? () => void handleRetryPaymentLink()
                : undefined
            }
            retryingPayment={retryingPayment}
          />
        ) : null}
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

  const canLockRecipient = Boolean(
    receiverName.trim() &&
      VN_PHONE_RE.test(phone.replace(/[\s.-]/g, "")) &&
      (fulfillment === "BOPIS" || (province && ward.trim() && streetAddress.trim())),
  );

  return (
    <form onSubmit={handleSubmit} className="grid gap-6 md:grid-cols-[1fr_340px]">
      <div className="min-w-0 space-y-6">
        {authUser ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs sm:flex-nowrap">
            <div className="flex min-w-0 items-center gap-2 text-emerald-950">
              <UserCheck className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span className="min-w-0 truncate">
                Tài khoản đặt hàng:{" "}
                <strong className="font-semibold">
                  {authUser.full_name || authUser.email}
                </strong>
                {authUser.full_name ? (
                  <span className="text-emerald-800"> · {authUser.email}</span>
                ) : null}
              </span>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Đã xác thực
            </span>
          </div>
        ) : authChecked ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <span>
              Bạn chưa đăng nhập. Đăng nhập để tự động điền thông tin tài khoản và theo dõi đơn hàng.
            </span>
            <div className="flex items-center gap-2">
              <Link
                href="/login?next=/checkout"
                className="inline-flex min-h-[34px] items-center rounded-lg bg-neutral-900 px-3 font-medium text-white hover:bg-neutral-700"
              >
                Đăng nhập
              </Link>
              <Link
                href="/register?next=/checkout"
                className="inline-flex min-h-[34px] items-center rounded-lg border border-amber-300 bg-white px-3 font-medium text-amber-950 hover:bg-amber-100"
              >
                Đăng ký
              </Link>
            </div>
          </div>
        ) : null}

        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-neutral-900">Hình thức nhận hàng</h2>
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
        </section>

        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-neutral-900">Thông tin người nhận</h2>

          {recipientLocked && canLockRecipient ? (
            <div className="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-800">
                  <Lock className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
                  Thông tin nhận hàng đã lưu
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRecipientLocked(false);
                    setNameLocked(false);
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-100"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Thay đổi
                </button>
              </div>
              <dl className="mt-3 space-y-1.5 text-xs text-neutral-700">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-neutral-500">Người nhận:</dt>
                  <dd className="font-medium text-neutral-900">
                    {receiverName} · {phone}
                  </dd>
                </div>
                {fulfillment === "DELIVERY" ? (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-neutral-500">Địa chỉ:</dt>
                    <dd className="font-medium text-neutral-900">
                      {[streetAddress, ward, province].filter(Boolean).join(", ")}
                    </dd>
                  </div>
                ) : null}
                {note.trim() ? (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-neutral-500">Ghi chú:</dt>
                    <dd>{note}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ) : (
            <>
              {authUser && canLockRecipient ? (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setRecipientLocked(true);
                      setNameLocked(true);
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-neutral-200 px-2.5 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100"
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Khoá lại thông tin
                  </button>
                </div>
              ) : null}
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-neutral-600">
                  <span className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1">
                      Họ và tên
                      {nameLocked ? (
                        <Lock className="h-3 w-3 text-neutral-400" aria-hidden="true" />
                      ) : null}
                    </span>
                    {nameLocked ? (
                      <button
                        type="button"
                        onClick={() => setNameLocked(false)}
                        className="text-[11px] font-medium text-neutral-700 underline underline-offset-2 hover:text-neutral-950"
                      >
                        Đổi người nhận
                      </button>
                    ) : null}
                  </span>
                  <input
                    value={receiverName}
                    onChange={(e) => setReceiverName(e.target.value)}
                    readOnly={nameLocked}
                    required
                    placeholder="Nguyễn Văn An"
                    className={`mt-1 min-h-[44px] w-full rounded-lg border px-3 text-sm focus:outline-none ${
                      nameLocked
                        ? "cursor-not-allowed border-neutral-200 bg-neutral-100 text-neutral-700"
                        : "border-neutral-300 focus:border-neutral-900"
                    }`}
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
                  <div className="grid items-end gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium text-neutral-600">
                      Tỉnh / Thành phố
                      <select
                        value={province}
                        onChange={(e) => {
                          setProvince(e.target.value);
                          setWard("");
                        }}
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
                        list="vn-ward-suggestions"
                        value={ward}
                        onChange={(e) => setWard(e.target.value)}
                        required
                        maxLength={80}
                        placeholder="Chọn gợi ý hoặc nhập Phường/Xã"
                        className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
                      />
                      <datalist id="vn-ward-suggestions">
                        {(PROVINCE_WARD_SUGGESTIONS[province] ?? []).map((suggestedWard) => (
                          <option key={suggestedWard} value={suggestedWard} />
                        ))}
                      </datalist>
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
              {authUser ? (
                <p className="mt-2.5 text-[11px] text-neutral-500">
                  Thông tin nhận hàng sẽ tự động lưu cho tài khoản của bạn sau khi đặt đơn.
                </p>
              ) : null}
            </>
          )}
        </section>

        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-neutral-900">Phương thức thanh toán</h2>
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
        </section>

        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-neutral-900">
            Hóa đơn điện tử GTGT (Nghị định 254/2026/NĐ-CP)
          </h2>
          <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={requestVatInvoice}
              onChange={(e) => {
                const next = e.target.checked;
                setRequestVatInvoice(next);
                if (next && !vatEmail && authUser?.email) {
                  setVatEmail(authUser.email);
                }
              }}
              className="mt-0.5 h-4 w-4 rounded border-neutral-300 accent-neutral-900"
            />
            <span>
              <strong>Yêu cầu xuất hóa đơn GTGT</strong> cho doanh nghiệp hoặc cá nhân (hỗ trợ cung
              cấp MST / số định danh CCCD theo Điều 10 NĐ 254/2026/NĐ-CP).
            </span>
          </label>
          {requestVatInvoice ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-neutral-600 sm:col-span-2">
                Tên đơn vị / Họ tên người mua
                <input
                  value={vatEntityName}
                  onChange={(e) => setVatEntityName(e.target.value)}
                  required={requestVatInvoice}
                  maxLength={120}
                  placeholder="VD: Công ty TNHH Thời Trang KOMA"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
                />
              </label>
              <label className="text-xs font-medium text-neutral-600">
                Mã số thuế / Số CCCD
                <input
                  value={vatTaxId}
                  onChange={(e) => setVatTaxId(e.target.value)}
                  required={requestVatInvoice}
                  maxLength={14}
                  placeholder="VD: 0312345678"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
                />
              </label>
              <label className="text-xs font-medium text-neutral-600">
                Email nhận hóa đơn
                <input
                  type="email"
                  value={vatEmail}
                  onChange={(e) => setVatEmail(e.target.value)}
                  required={requestVatInvoice}
                  maxLength={120}
                  placeholder="ketoan@congty.vn"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
                />
              </label>
            </div>
          ) : null}
        </section>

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
      </div>

      <aside className="h-fit min-w-0 rounded-xl border border-neutral-200 bg-white p-5 md:sticky md:top-24">
        <h2 className="text-sm font-semibold text-neutral-900">Đơn hàng ({lines.length} sản phẩm)</h2>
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

        <div className="mt-4 space-y-2.5 border-t border-neutral-200 pt-3.5">
          <label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-neutral-700">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => setPrivacyConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300 accent-neutral-900"
            />
            <span>
              Tôi đồng ý xử lý dữ liệu cá nhân để giao đơn hàng theo{" "}
              <Link
                href="/privacy"
                target="_blank"
                className="font-medium text-neutral-900 underline underline-offset-2"
              >
                Chính sách bảo mật
              </Link>{" "}
              &amp;{" "}
              <Link
                href="/terms"
                target="_blank"
                className="font-medium text-neutral-900 underline underline-offset-2"
              >
                Điều khoản
              </Link>{" "}
              (Luật 91/2025). <span className="text-red-600">*</span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-neutral-600">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300 accent-neutral-900"
            />
            <span>Nhận ưu đãi &amp; bản tin thời trang qua email (tuỳ chọn).</span>
          </label>
        </div>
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

function PaymentExpiryAndQr({
  expiresAt,
  qrCode,
  orderCode,
  onRetryPayment,
  retryingPayment,
}: {
  expiresAt: string | null;
  qrCode: string | null;
  orderCode: string;
  onRetryPayment?: () => void;
  retryingPayment?: boolean;
}) {
  const [remainingSec, setRemainingSec] = useState<number>(() => {
    if (!expiresAt) return 1;
    const target = Date.parse(expiresAt);
    return Number.isNaN(target) ? 0 : Math.max(0, Math.floor((target - Date.now()) / 1000));
  });

  useEffect(() => {
    if (!expiresAt) return;
    const target = Date.parse(expiresAt);
    if (Number.isNaN(target)) return;
    const id = window.setInterval(() => {
      setRemainingSec(Math.max(0, Math.floor((target - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  const isExpired = Boolean(expiresAt) && remainingSec <= 0;
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  return (
    <>
      {expiresAt ? (
        <div className="mt-2 flex flex-col items-center gap-2">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 py-1 font-mono text-xs font-semibold tabular-nums text-amber-900">
            {remainingSec > 0
              ? `Thời gian giữ chỗ thanh toán còn lại: ${formatted}`
              : "Phiên giữ chỗ đã hết hạn — vui lòng tạo lại liên kết hoặc đặt lại đơn"}
          </p>
          {isExpired && onRetryPayment ? (
            <button
              type="button"
              disabled={retryingPayment}
              onClick={onRetryPayment}
              className="inline-flex min-h-[40px] items-center rounded-lg bg-amber-700 px-4 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-50"
            >
              {retryingPayment ? "Đang tạo mã mới…" : "Tạo lại mã thanh toán VietQR"}
            </button>
          ) : null}
        </div>
      ) : null}
      {qrCode ? <VietQrCard qrCode={qrCode} orderCode={orderCode} expired={isExpired} /> : null}
    </>
  );
}
