"use client";

import Link from "next/link";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useState } from "react";
import {
  Camera,
  Download,
  FileCheck2,
  LogOut,
  Package,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserRound,
  XCircle,
} from "lucide-react";
import { notifyAuthChanged } from "@/lib/auth-session";
import { formatVnd } from "@/lib/format";

interface SessionUser {
  user_id?: string;
  email?: string;
  full_name?: string | null;
  role?: string;
  branch_id?: string | null;
  warehouse_code?: string | null;
}

interface OrderSummaryItem {
  id: string;
  order_code: string;
  channel: string;
  status: string;
  payment_status: string;
  total_vnd: number;
  created_at: string;
  carrier_name?: string | null;
  tracking_code?: string | null;
  tracking_url?: string | null;
  estimated_delivery_date?: string | null;
}

interface OrderLineItem {
  id: string;
  sku: string;
  product_name: string;
  qty: number;
  unit_price_vnd: number;
}

interface ReceiptVerifyResult {
  valid: boolean;
  order_code: string;
  signature_version?: string | null;
}

const ORDER_STATUS_META: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Chờ xác nhận", className: "bg-amber-50 text-amber-800 border-amber-200" },
  PENDING_PAYMENT: {
    label: "Chờ thanh toán",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
  CONFIRMED: { label: "Đã xác nhận", className: "bg-blue-50 text-blue-800 border-blue-200" },
  PACKING: { label: "Đang đóng gói", className: "bg-indigo-50 text-indigo-800 border-indigo-200" },
  SHIPPING: { label: "Đang giao", className: "bg-indigo-50 text-indigo-800 border-indigo-200" },
  COMPLETED: {
    label: "Hoàn thành",
    className: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  DELIVERED: {
    label: "Đã giao",
    className: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  CANCELLED: { label: "Đã huỷ", className: "bg-neutral-100 text-neutral-600 border-neutral-200" },
  RETURN_REQUESTED: {
    label: "Đang yêu cầu trả hàng",
    className: "bg-orange-50 text-orange-800 border-orange-200",
  },
  RETURNED: { label: "Đã trả hàng", className: "bg-red-50 text-red-700 border-red-200" },
};

const PAYMENT_STATUS_LABEL: Record<string, string> = {
  UNPAID: "Chưa thanh toán",
  PENDING: "Chờ thanh toán",
  PAID: "Đã thanh toán",
  REFUNDED: "Đã hoàn tiền",
  PARTIALLY_REFUNDED: "Hoàn một phần",
};

const CANCELLABLE_STATUSES = new Set(["PENDING", "PENDING_PAYMENT", "CONFIRMED"]);
const RETURNABLE_STATUSES = new Set(["DELIVERED", "COMPLETED"]);

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/**
 * Customer account surface: session card, order history (with 1-click receipt
 * verify/PDF & cancellation), affiliate entry, and PDPL anonymize request.
 */
export function AccountPanel() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [anonymized, setAnonymized] = useState(false);
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const avatarStorageKey = user
    ? `koma_avatar_${user.user_id ?? user.email ?? "default"}`
    : null;

  useEffect(() => {
    if (!avatarStorageKey) return;
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(avatarStorageKey);
        setAvatarDataUrl(saved && saved.startsWith("data:image/") ? saved : null);
      } catch {
        setAvatarDataUrl(null);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [avatarStorageKey]);

  function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !avatarStorageKey) return;
    if (!file.type.startsWith("image/")) {
      setAvatarError("Vui lòng chọn tệp hình ảnh (JPG, PNG hoặc WebP).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError("Ảnh đại diện tối đa 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      if (!result || !result.startsWith("data:image/")) return;
      try {
        window.localStorage.setItem(avatarStorageKey, result);
        setAvatarDataUrl(result);
        setAvatarError(null);
      } catch {
        setAvatarError("Không đủ bộ nhớ trình duyệt để lưu ảnh này. Hãy chọn ảnh nhỏ hơn.");
      }
    };
    reader.readAsDataURL(file);
  }

  function handleAvatarRemove() {
    if (avatarStorageKey) {
      try {
        window.localStorage.removeItem(avatarStorageKey);
      } catch {
        // Ignore storage errors.
      }
    }
    setAvatarDataUrl(null);
    setAvatarError(null);
  }

  const loadSession = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/auth/me", { credentials: "include", cache: "no-store" });
      if (res.status === 401) {
        setUser(null);
        return;
      }
      if (!res.ok) {
        setError("Không thể xác minh phiên đăng nhập, vui lòng thử lại.");
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | (SessionUser & { user?: SessionUser })
        | null;
      setUser(data?.user ?? data);
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSession(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSession]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    setUser(null);
    notifyAuthChanged();
  }

  async function handleAnonymize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password) {
      setError("Vui lòng nhập mật khẩu để xác nhận yêu cầu ẩn danh hoá.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/anonymize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        setError(
          res.status === 401
            ? "Mật khẩu không chính xác. Tài khoản không được thay đổi."
            : "Không thể thực hiện yêu cầu ẩn danh hoá lúc này.",
        );
        return;
      }
      if (avatarStorageKey) {
        try {
          window.localStorage.removeItem(avatarStorageKey);
        } catch {
          // Ignore storage errors.
        }
      }
      setAvatarDataUrl(null);
      setAnonymized(true);
      setUser(null);
      setPassword("");
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-neutral-500">Đang tải tài khoản…</p>;
  }

  if (anonymized) {
    return (
      <div
        role="status"
        className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
      >
        Tài khoản của bạn đã được ẩn danh hoá. Mọi dữ liệu cá nhân đã được xoá theo Luật 91/2025.
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-6">
        <h2 className="text-base font-semibold">Bạn chưa đăng nhập</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Đăng nhập hoặc tạo tài khoản để xem lịch sử đơn hàng, theo dõi giao vận và tải hoá đơn
          điện tử có chữ ký số.
        </p>
        {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href="/login?next=/account"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Đăng nhập
          </Link>
          <Link
            href="/register?next=/account"
            className="inline-flex min-h-[44px] items-center rounded-lg border border-neutral-300 px-5 text-sm font-medium text-neutral-800 hover:bg-neutral-100"
          >
            Đăng ký tài khoản
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-neutral-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {avatarDataUrl ? (
              <span
                role="img"
                aria-label="Ảnh đại diện tài khoản"
                className="h-12 w-12 shrink-0 rounded-full bg-cover bg-center ring-1 ring-neutral-300"
                style={{ backgroundImage: `url("${avatarDataUrl}")` }}
              />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral-100 ring-1 ring-neutral-200">
                <UserRound className="h-6 w-6 text-neutral-700" aria-hidden="true" />
              </span>
            )}
            <div>
              <p className="text-sm font-semibold">
                {user.full_name || user.email || "Khách thành viên"}
              </p>
              {user.full_name && user.email ? (
                <p className="text-xs text-neutral-600">{user.email}</p>
              ) : null}
              <p className="text-xs text-neutral-500">
                {user.role ?? "CUSTOMER"}
                {user.warehouse_code ? ` · ${user.warehouse_code}` : ""}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-300 px-2.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100">
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  {avatarDataUrl ? "Đổi ảnh đại diện" : "Chọn ảnh đại diện"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleAvatarChange}
                    className="sr-only"
                  />
                </label>
                {avatarDataUrl ? (
                  <button
                    type="button"
                    onClick={handleAvatarRemove}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-neutral-200 px-2.5 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100 hover:text-red-700"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Xóa ảnh
                  </button>
                ) : null}
              </div>
              {avatarError ? <p className="mt-1 text-[11px] text-red-700">{avatarError}</p> : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-neutral-200 px-3.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Đăng xuất
          </button>
        </div>
      </section>

      <ProfileAndSecuritySection
        user={user}
        onNameUpdated={(nextName) => {
          setUser((prev) => (prev ? { ...prev, full_name: nextName } : prev));
          notifyAuthChanged();
        }}
      />

      <OrderHistorySection />

      <section className="rounded-xl border border-neutral-200 bg-white p-5">
        <h2 className="text-sm font-semibold">Cộng tác viên (Affiliate)</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Chia sẻ link giới thiệu để nhận hoa hồng cho mỗi đơn hàng thành công.
        </p>
        <Link
          href="/account/affiliate"
          className="mt-3 inline-flex min-h-[44px] items-center rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:bg-neutral-100"
        >
          Quản lý link giới thiệu →
        </Link>
      </section>

      <ManualReceiptLookup />

      <section className="rounded-xl border border-red-200 bg-red-50/50 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-red-800">
          <ShieldOff className="h-4 w-4" aria-hidden="true" />
          Ẩn danh hoá tài khoản (quyền xoá dữ liệu)
        </h2>
        <p className="mt-1 text-xs text-red-700/90">
          Thao tác này xoá vĩnh viễn thông tin cá nhân của bạn. Nhập mật khẩu để xác nhận.
        </p>
        <form onSubmit={handleAnonymize} className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu hiện tại"
            disabled={submitting}
            className="min-h-[44px] flex-1 rounded-lg border border-red-200 bg-white px-3 text-sm focus:border-red-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] rounded-lg bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-50"
          >
            {submitting ? "Đang xử lý…" : "Xác nhận ẩn danh hoá"}
          </button>
        </form>
        {error ? <p className="mt-2 text-xs text-red-800">{error}</p> : null}
      </section>
    </div>
  );
}

function OrderHistorySection() {
  const [orders, setOrders] = useState<OrderSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verifyMap, setVerifyMap] = useState<Record<string, string>>({});
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [returningId, setReturningId] = useState<string | null>(null);
  const [returnItems, setReturnItems] = useState<OrderLineItem[]>([]);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState("");
  const [returnDefective, setReturnDefective] = useState(false);
  const [returnLoading, setReturnLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/backend/api/v1/orders?page=1&page_size=20", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Không thể tải lịch sử đơn hàng lúc này.");
        return;
      }
      const data = (await res.json()) as { items?: OrderSummaryItem[] };
      setOrders(Array.isArray(data.items) ? data.items : []);
    } catch {
      setError("Không thể kết nối máy chủ đơn hàng.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadOrders(), 0);
    return () => window.clearTimeout(timer);
  }, [loadOrders]);

  async function handleVerifyOrder(orderId: string) {
    setActionBusyId(orderId);
    try {
      const res = await fetch(
        `/api/backend/api/v1/orders/${encodeURIComponent(orderId)}/receipt-verify`,
        { credentials: "include", cache: "no-store" },
      );
      if (!res.ok) {
        setVerifyMap((prev) => ({
          ...prev,
          [orderId]: "Đơn chưa có chữ ký hoá đơn (chỉ phát hành sau khi thanh toán).",
        }));
        return;
      }
      const data = (await res.json()) as ReceiptVerifyResult;
      setVerifyMap((prev) => ({
        ...prev,
        [orderId]: data.valid
          ? `Chữ ký hợp lệ (${data.signature_version ?? "HMAC-SHA256"})`
          : "Chữ ký KHÔNG hợp lệ.",
      }));
    } catch {
      setVerifyMap((prev) => ({ ...prev, [orderId]: "Lỗi kết nối khi kiểm tra chữ ký." }));
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleRetryPayos(orderId: string) {
    setActionBusyId(orderId);
    setError(null);
    setActionMessage(null);
    try {
      const res = await fetch("/api/backend/api/v1/payments/payos/create-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          order_id: orderId,
          idempotency_key: `retry-${orderId}`,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
          detail?: string;
        } | null;
        setError(
          body?.message ??
            body?.detail ??
            "Không thể khởi tạo lại liên kết thanh toán payOS (có thể đơn đã hết hạn giữ chỗ).",
        );
        return;
      }
      const data = (await res.json()) as { checkout_url?: string | null };
      if (data.checkout_url) {
        try {
          window.sessionStorage.setItem("koma_last_payos_order_id", orderId);
        } catch {
          // Ignore storage errors.
        }
        window.location.assign(data.checkout_url);
        return;
      }
      setError("Máy chủ không trả về đường dẫn thanh toán payOS.");
    } catch {
      setError("Không thể kết nối máy chủ thanh toán.");
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleCancelOrder(orderId: string) {
    const reason = cancelReason.trim() || "Khách hàng yêu cầu huỷ đơn";
    setActionBusyId(orderId);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/backend/api/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) {
        setError("Không thể huỷ đơn hàng này lúc này.");
        return;
      }
      setCancellingId(null);
      setCancelReason("");
      await loadOrders();
    } catch {
      setError("Không thể kết nối máy chủ để huỷ đơn.");
    } finally {
      setActionBusyId(null);
    }
  }

  async function toggleReturnForm(orderId: string) {
    if (returningId === orderId) {
      setReturningId(null);
      return;
    }
    setReturningId(orderId);
    setCancellingId(null);
    setError(null);
    setActionMessage(null);
    setReturnReason("");
    setReturnDefective(false);
    setReturnItems([]);
    setReturnQtyMap({});
    setReturnLoading(true);
    try {
      const res = await fetch(`/api/backend/api/v1/orders/${encodeURIComponent(orderId)}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Không thể tải chi tiết sản phẩm của đơn hàng.");
        setReturningId(null);
        return;
      }
      const data = (await res.json()) as { items?: OrderLineItem[] };
      const items = Array.isArray(data.items) ? data.items : [];
      setReturnItems(items);
      const initialQty: Record<string, number> = {};
      for (const item of items) {
        initialQty[item.id] = item.qty;
      }
      setReturnQtyMap(initialQty);
    } catch {
      setError("Không thể kết nối máy chủ để tải chi tiết đơn hàng.");
      setReturningId(null);
    } finally {
      setReturnLoading(false);
    }
  }

  async function handleSubmitReturn(orderId: string) {
    const selectedItems = returnItems
      .map((item) => ({
        order_item_id: item.id,
        qty: returnQtyMap[item.id] ?? 0,
        condition: returnDefective ? ("DEFECTIVE" as const) : ("NEW" as const),
      }))
      .filter((item) => item.qty > 0);
    if (selectedItems.length === 0) {
      setError("Vui lòng chọn ít nhất 1 sản phẩm để trả hàng.");
      return;
    }
    const reason = returnReason.trim();
    if (!reason) {
      setError("Vui lòng nhập lý do trả hàng.");
      return;
    }
    setActionBusyId(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/backend/api/v1/orders/${encodeURIComponent(orderId)}/return`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          reason,
          is_defective: returnDefective,
          items: selectedItems,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { detail?: string; message?: string } | null;
        setError(body?.message ?? body?.detail ?? "Không thể gửi yêu cầu trả hàng lúc này.");
        return;
      }
      const created = (await res.json()) as { refund_vnd: number };
      setReturningId(null);
      setActionMessage(
        `Đã gửi yêu cầu trả hàng (dự kiến hoàn ${formatVnd(created.refund_vnd)}). CSKH sẽ phản hồi sớm.`,
      );
      await loadOrders();
    } catch {
      setError("Không thể kết nối máy chủ để gửi yêu cầu trả hàng.");
    } finally {
      setActionBusyId(null);
    }
  }

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Package className="h-4 w-4" aria-hidden="true" />
          Lịch sử đơn hàng
        </h2>
        <span className="text-xs text-neutral-500 tabular-nums">{orders.length} đơn</span>
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      {actionMessage ? (
        <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {actionMessage}
        </p>
      ) : null}

      {loading ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <div className="h-20 animate-pulse rounded-lg bg-neutral-100" />
          <div className="h-20 animate-pulse rounded-lg bg-neutral-100" />
        </div>
      ) : orders.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-neutral-200 p-6 text-center">
          <p className="text-sm text-neutral-600">Bạn chưa có đơn hàng nào.</p>
          <Link
            href="/products"
            className="mt-3 inline-flex min-h-[40px] items-center rounded-lg bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-700"
          >
            Khám phá bộ sưu tập
          </Link>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-neutral-200">
          {orders.map((order) => {
            const statusMeta = ORDER_STATUS_META[order.status] ?? {
              label: order.status,
              className: "bg-neutral-100 text-neutral-700 border-neutral-200",
            };
            const payLabel = PAYMENT_STATUS_LABEL[order.payment_status] ?? order.payment_status;
            const canCancel = CANCELLABLE_STATUSES.has(order.status);
            const canReturn = RETURNABLE_STATUSES.has(order.status);
            const verifyMsg = verifyMap[order.id];

            return (
              <li key={order.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-semibold">{order.order_code}</p>
                    <p className="text-xs text-neutral-500">
                      {formatOrderDate(order.created_at)} · {order.channel} · {payLabel}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.className}`}
                    >
                      {statusMeta.label}
                    </span>
                    <p className="mt-1 text-sm font-semibold tabular-nums">
                      {formatVnd(order.total_vnd)}
                    </p>
                  </div>
                </div>

                {order.tracking_code || order.carrier_name ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-sky-950">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold">
                        Vận chuyển: {order.carrier_name || "Đối tác giao hàng"}
                      </span>
                      {order.tracking_code ? (
                        <span className="font-mono text-[11px] font-medium text-sky-900">
                          Mã vận đơn: {order.tracking_code}
                        </span>
                      ) : null}
                      {order.estimated_delivery_date ? (
                        <span className="text-sky-800">
                          Dự kiến giao: {order.estimated_delivery_date}
                        </span>
                      ) : null}
                    </div>
                    {order.tracking_url ? (
                      <a
                        href={order.tracking_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-sky-800 underline underline-offset-2 hover:text-sky-950"
                      >
                        Theo dõi hành trình →
                      </a>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  {order.status === "PENDING_PAYMENT" ? (
                    <button
                      type="button"
                      disabled={actionBusyId === order.id}
                      onClick={() => void handleRetryPayos(order.id)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-medium text-white hover:bg-teal-600 disabled:opacity-50"
                    >
                      Thanh toán lại (payOS)
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={actionBusyId === order.id}
                    onClick={() => void handleVerifyOrder(order.id)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-neutral-300 px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-100 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Kiểm tra chữ ký
                  </button>

                  {order.payment_status === "PAID" ? (
                    <>
                      <a
                        href={`/api/backend/api/v1/orders/${encodeURIComponent(order.id)}/receipt.pdf`}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-neutral-900 px-3 text-xs font-medium text-white hover:bg-neutral-700"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Tải hoá đơn PDF
                      </a>
                      <Link
                        href={`/verify?code=${encodeURIComponent(order.order_code)}`}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-neutral-300 px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-100"
                      >
                        <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Tra cứu công khai
                      </Link>
                    </>
                  ) : null}

                  {canCancel ? (
                    <button
                      type="button"
                      onClick={() => {
                        setReturningId(null);
                        setCancellingId((prev) => (prev === order.id ? null : order.id));
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Huỷ đơn
                    </button>
                  ) : null}

                  {canReturn ? (
                    <button
                      type="button"
                      onClick={() => void toggleReturnForm(order.id)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 px-3 text-xs font-medium text-amber-800 hover:bg-amber-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Yêu cầu trả hàng
                    </button>
                  ) : null}
                </div>

                {verifyMsg ? (
                  <p role="status" className="rounded-md bg-neutral-50 px-3 py-1.5 text-xs text-neutral-700">
                    {verifyMsg}
                  </p>
                ) : null}

                {cancellingId === order.id ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50/50 p-3">
                    <input
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Lý do huỷ đơn (VD: đổi ý, đặt nhầm size)"
                      className="min-h-[38px] flex-1 rounded-md border border-red-200 bg-white px-3 text-xs focus:border-red-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={actionBusyId === order.id}
                      onClick={() => void handleCancelOrder(order.id)}
                      className="min-h-[38px] rounded-md bg-red-700 px-3.5 text-xs font-medium text-white hover:bg-red-600 disabled:opacity-50"
                    >
                      Xác nhận huỷ
                    </button>
                  </div>
                ) : null}

                {returningId === order.id ? (
                  <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                    <p className="text-xs font-medium text-amber-900">
                      Chọn sản phẩm và lý do trả hàng
                    </p>
                    {returnLoading ? (
                      <p className="text-xs text-neutral-500">Đang tải danh sách sản phẩm…</p>
                    ) : (
                      <>
                        <div className="space-y-2">
                          {returnItems.map((item) => (
                            <div
                              key={item.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200/70 bg-white px-3 py-2 text-xs"
                            >
                              <div>
                                <p className="font-medium text-neutral-900">{item.product_name}</p>
                                <p className="text-neutral-500">
                                  SKU: {item.sku} · Đã mua: {item.qty}
                                </p>
                              </div>
                              <label className="flex items-center gap-1.5 text-neutral-700">
                                SL trả:
                                <input
                                  type="number"
                                  min={0}
                                  max={item.qty}
                                  value={returnQtyMap[item.id] ?? 0}
                                  onChange={(e) => {
                                    const raw = Number(e.target.value);
                                    const clamped = Number.isFinite(raw)
                                      ? Math.max(0, Math.min(item.qty, Math.floor(raw)))
                                      : 0;
                                    setReturnQtyMap((prev) => ({ ...prev, [item.id]: clamped }));
                                  }}
                                  className="w-16 rounded border border-neutral-300 px-2 py-1 text-right text-xs tabular-nums"
                                />
                              </label>
                            </div>
                          ))}
                        </div>
                        <input
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          placeholder="Lý do trả hàng (VD: mặc không vừa, lỗi đường may)"
                          className="min-h-[38px] w-full rounded-md border border-amber-200 bg-white px-3 text-xs focus:border-amber-500 focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-xs text-neutral-700">
                            <input
                              type="checkbox"
                              checked={returnDefective}
                              onChange={(e) => setReturnDefective(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-neutral-300"
                            />
                            Sản phẩm bị lỗi / hư hỏng
                          </label>
                          <button
                            type="button"
                            disabled={actionBusyId === order.id}
                            onClick={() => void handleSubmitReturn(order.id)}
                            className="min-h-[38px] rounded-md bg-amber-700 px-3.5 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-50"
                          >
                            {actionBusyId === order.id ? "Đang gửi…" : "Gửi yêu cầu trả hàng"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ManualReceiptLookup() {
  const [orderId, setOrderId] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState<ReceiptVerifyResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleVerify() {
    const id = orderId.trim();
    if (!id) {
      setError("Nhập mã đơn hàng (UUID) để kiểm tra.");
      return;
    }
    setVerifying(true);
    setError(null);
    setVerified(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/orders/${encodeURIComponent(id)}/receipt-verify`,
        { credentials: "include", cache: "no-store" },
      );
      if (!res.ok) {
        setError(
          res.status === 404
            ? "Không tìm thấy hoá đơn cho đơn hàng này."
            : "Không thể kiểm tra chữ ký hoá đơn lúc này.",
        );
        return;
      }
      setVerified((await res.json()) as ReceiptVerifyResult);
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setVerifying(false);
    }
  }

  const downloadHref = orderId.trim()
    ? `/api/backend/api/v1/orders/${encodeURIComponent(orderId.trim())}/receipt.pdf`
    : undefined;

  return (
    <details className="rounded-xl border border-neutral-200 bg-white p-5">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
        <FileCheck2 className="h-4 w-4" aria-hidden="true" />
        Tra cứu nhanh hoá đơn theo mã UUID (nâng cao)
      </summary>
      <p className="mt-2 text-xs text-neutral-500">
        Dùng khi bạn muốn kiểm tra chữ ký số hoặc tải hoá đơn PDF bằng mã UUID trực tiếp.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          placeholder="Mã đơn hàng (UUID)"
          aria-label="Mã đơn hàng"
          className="min-h-[40px] flex-1 rounded-lg border border-neutral-200 bg-white px-3 font-mono text-xs focus:border-neutral-900 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void handleVerify()}
          disabled={verifying}
          className="min-h-[40px] rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
        >
          {verifying ? "Đang kiểm tra…" : "Kiểm tra"}
        </button>
        {downloadHref ? (
          <a
            href={downloadHref}
            className="inline-flex min-h-[40px] items-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Tải PDF
          </a>
        ) : null}
      </div>
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
      {verified ? (
        <div
          role="status"
          className={`mt-3 rounded-md px-3 py-2 text-xs ${
            verified.valid ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"
          }`}
        >
          {verified.valid
            ? `Chữ ký hợp lệ · Đơn ${verified.order_code}`
            : `Chữ ký KHÔNG hợp lệ cho đơn ${verified.order_code}.`}
        </div>
      ) : null}
    </details>
  );
}

function ProfileAndSecuritySection({
  user,
  onNameUpdated,
}: {
  user: SessionUser;
  onNameUpdated: (nextName: string) => void;
}) {
  const [fullName, setFullName] = useState(user.full_name ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    const trimmed = fullName.trim();
    if (!trimmed) {
      setProfileError("Họ tên không được để trống.");
      return;
    }
    setSavingProfile(true);
    setProfileError(null);
    setProfileNotice(null);
    try {
      const res = await fetch("/api/backend/api/v1/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ full_name: trimmed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
          detail?: string;
        } | null;
        setProfileError(body?.message ?? body?.detail ?? "Không thể cập nhật họ tên lúc này.");
        return;
      }
      const updated = (await res.json()) as { full_name?: string | null };
      const resolved = updated.full_name ?? trimmed;
      setFullName(resolved);
      onNameUpdated(resolved);
      setProfileNotice("Đã cập nhật thông tin hồ sơ.");
    } catch {
      setProfileError("Không thể kết nối máy chủ.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);
    if (!currentPassword || !newPassword) {
      setPasswordError("Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Xác nhận mật khẩu mới chưa khớp.");
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch("/api/backend/api/v1/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
          detail?: string | Array<{ msg?: string }>;
        } | null;
        const firstDetail = Array.isArray(body?.detail)
          ? body?.detail[0]?.msg
          : body?.detail;
        setPasswordError(
          body?.message ?? firstDetail ?? "Đổi mật khẩu thất bại. Vui lòng kiểm tra lại.",
        );
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice("Đổi mật khẩu thành công. Các phiên đăng nhập cũ trên thiết bị khác đã được thu hồi.");
    } catch {
      setPasswordError("Không thể kết nối máy chủ.");
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <section className="grid gap-4 md:grid-cols-2">
      <div className="rounded-xl border border-neutral-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-neutral-900">Thông tin cá nhân</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Cập nhật tên hiển thị dùng cho đơn hàng và hoá đơn điện tử.
        </p>
        <form onSubmit={handleUpdateProfile} className="mt-3 space-y-3">
          <div>
            <label htmlFor="profile-full-name" className="block text-xs font-medium text-neutral-700">
              Họ và tên
            </label>
            <input
              id="profile-full-name"
              type="text"
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Nhập họ và tên"
              disabled={savingProfile}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="min-h-[40px] rounded-lg bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {savingProfile ? "Đang lưu…" : "Lưu thay đổi"}
          </button>
          {profileNotice ? (
            <p role="status" className="text-xs font-medium text-emerald-700">
              {profileNotice}
            </p>
          ) : null}
          {profileError ? (
            <p role="alert" className="text-xs text-red-700">
              {profileError}
            </p>
          ) : null}
        </form>
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-neutral-900">Đổi mật khẩu</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Tối thiểu 8 ký tự, gồm ít nhất 1 chữ hoa và 1 ký tự đặc biệt.
        </p>
        <form onSubmit={handleChangePassword} className="mt-3 space-y-2.5">
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Mật khẩu hiện tại"
            disabled={savingPassword}
            className="min-h-[40px] w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm focus:border-neutral-900 focus:outline-none"
          />
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Mật khẩu mới"
            disabled={savingPassword}
            className="min-h-[40px] w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm focus:border-neutral-900 focus:outline-none"
          />
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Xác nhận mật khẩu mới"
            disabled={savingPassword}
            className="min-h-[40px] w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm focus:border-neutral-900 focus:outline-none"
          />
          <button
            type="submit"
            disabled={savingPassword}
            className="min-h-[40px] rounded-lg border border-neutral-900 bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {savingPassword ? "Đang cập nhật…" : "Cập nhật mật khẩu"}
          </button>
          {passwordNotice ? (
            <p role="status" className="text-xs font-medium text-emerald-700">
              {passwordNotice}
            </p>
          ) : null}
          {passwordError ? (
            <p role="alert" className="text-xs text-red-700">
              {passwordError}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}
