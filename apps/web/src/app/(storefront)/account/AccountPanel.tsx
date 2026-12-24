"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FileCheck2, LogOut, ShieldOff, UserRound } from "lucide-react";

interface SessionUser {
  user_id?: string;
  email?: string;
  role?: string;
  branch_id?: string | null;
  warehouse_code?: string | null;
}

/**
 * Customer account surface: session card, affiliate entry, and the PDPL
 * "right to erasure" request (anonymize) which always requires the password.
 */
export function AccountPanel() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [anonymized, setAnonymized] = useState(false);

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
      <div className="rounded-lg border border-neutral-200 bg-white p-6">
        <p className="text-sm text-neutral-700">Bạn chưa đăng nhập.</p>
        {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
        <Link
          href="/admin/login"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Đăng nhập
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-neutral-200 bg-white p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-neutral-100">
              <UserRound className="h-5 w-5 text-neutral-700" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold">{user.email ?? "Khách thành viên"}</p>
              <p className="text-xs text-neutral-500">
                {user.role ?? "CUSTOMER"}
                {user.warehouse_code ? ` · ${user.warehouse_code}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Đăng xuất
          </button>
        </div>
      </section>

      <ReceiptTools />

      <section className="rounded-lg border border-neutral-200 bg-white p-5">
        <h2 className="text-sm font-semibold">Cộng tác viên (Affiliate)</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Chia sẻ link giới thiệu để nhận hoa hồng cho mỗi đơn hàng thành công.
        </p>
        <Link
          href="/account/affiliate"
          className="mt-3 inline-flex min-h-[40px] items-center rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:bg-neutral-100"
        >
          Quản lý link giới thiệu →
        </Link>
      </section>

      <section className="rounded-lg border border-red-200 bg-red-50/50 p-5">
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
            className="min-h-[40px] flex-1 rounded-lg border border-red-200 bg-white px-3 text-sm focus:border-red-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[40px] rounded-lg bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-50"
          >
            {submitting ? "Đang xử lý…" : "Xác nhận ẩn danh hoá"}
          </button>
        </form>
        {error ? <p className="mt-2 text-xs text-red-800">{error}</p> : null}
      </section>
    </div>
  );
}

interface ReceiptVerifyResult {
  valid: boolean;
  order_code: string;
  total_vnd: number;
  channel: string;
  warehouse_code: string;
  signature: string;
}

const RECEIPT_INPUT_CLASS =
  "min-h-[40px] flex-1 rounded-lg border border-neutral-200 bg-white px-3 font-mono text-xs focus:border-neutral-900 focus:outline-none";

/**
 * Digital receipt tools: verify the HMAC signature of an order receipt and
 * download the signed PDF through the same-origin BFF.
 */
function ReceiptTools() {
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
    <section className="rounded-lg border border-neutral-200 bg-white p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <FileCheck2 className="h-4 w-4" aria-hidden="true" />
        Hoá đơn điện tử có chữ ký số
      </h2>
      <p className="mt-1 text-xs text-neutral-500">
        Nhập mã đơn hàng để kiểm tra chữ ký và tải hoá đơn PDF.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          placeholder="Mã đơn hàng (UUID)"
          aria-label="Mã đơn hàng"
          className={RECEIPT_INPUT_CLASS}
        />
        <button
          type="button"
          onClick={() => void handleVerify()}
          disabled={verifying}
          className="min-h-[40px] rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
        >
          {verifying ? "Đang kiểm tra…" : "Kiểm tra chữ ký"}
        </button>
        {downloadHref ? (
          <a
            href={downloadHref}
            className="inline-flex min-h-[40px] items-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Tải hoá đơn PDF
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
            ? `Chữ ký hợp lệ · Đơn ${verified.order_code} · ${verified.warehouse_code}`
            : `Chữ ký KHÔNG hợp lệ cho đơn ${verified.order_code}.`}
          <span className="mt-1 block break-all font-mono text-[10px] opacity-70">
            {verified.signature}
          </span>
        </div>
      ) : null}
    </section>
  );
}
