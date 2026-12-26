"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, PackageCheck, Search, ShieldAlert, Truck } from "lucide-react";
import { formatVnd } from "@/lib/format";

interface PublicOrderStatus {
  order_code: string;
  valid: boolean;
  total_vnd?: number | null;
  paid_at?: string | null;
  channel?: string | null;
  warehouse_code?: string | null;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "Chưa thanh toán / Đang chờ xác nhận";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function TrackOrderClient() {
  const params = useSearchParams();
  const initialCode = (params.get("code") || params.get("order_code") || "").trim();

  const [codeInput, setCodeInput] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<PublicOrderStatus | null>(null);

  const lookup = useCallback(async (rawCode: string) => {
    const cleaned = rawCode.trim();
    if (cleaned.length < 4) {
      setOrder(null);
      setError("Vui lòng nhập mã đơn hàng hợp lệ (tối thiểu 4 ký tự).");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/orders/public/verify-receipt?order_code=${encodeURIComponent(cleaned)}`,
        { cache: "no-store" },
      );
      if (res.status === 404) {
        setOrder(null);
        setError("Không tìm thấy đơn hàng khớp với mã này. Vui lòng kiểm tra lại email xác nhận.");
        return;
      }
      if (!res.ok) {
        setOrder(null);
        setError("Không thể tra cứu đơn hàng lúc này. Vui lòng thử lại sau.");
        return;
      }
      const data = (await res.json()) as PublicOrderStatus;
      setOrder(data);
    } catch {
      setOrder(null);
      setError("Không thể kết nối máy chủ tra cứu.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode.length >= 4) {
      const timer = window.setTimeout(() => void lookup(initialCode), 0);
      return () => window.clearTimeout(timer);
    }
  }, [initialCode, lookup]);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void lookup(codeInput);
  }

  const isPaid = Boolean(order?.paid_at);

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="flex flex-wrap gap-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
            aria-hidden="true"
          />
          <input
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="Nhập mã đơn hàng (VD: KM-2026-...)"
            aria-label="Mã đơn hàng cần tra cứu"
            className="min-h-[44px] w-full rounded-lg border border-stone-300 pr-3 pl-9 font-mono text-sm focus:border-stone-900 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-stone-900 px-5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
        >
          <PackageCheck className="h-4 w-4" aria-hidden="true" />
          {loading ? "Đang tra cứu…" : "Tra cứu"}
        </button>
      </form>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {order ? (
        <section className="space-y-5 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs text-stone-500">Mã đơn hàng</p>
              <h2 className="font-mono text-lg font-bold text-stone-900">{order.order_code}</h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                isPaid
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {isPaid ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isPaid ? "Đã xác nhận thanh toán" : "Đang chờ xác nhận / COD"}
            </span>
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-stone-500">Tổng giá trị đơn</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-stone-900">
                {typeof order.total_vnd === "number" ? formatVnd(order.total_vnd) : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Thời điểm thanh toán</dt>
              <dd className="mt-0.5 text-stone-900">{formatDateTime(order.paid_at)}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Kênh / Kho xuất</dt>
              <dd className="mt-0.5 text-stone-900">
                {[order.channel, order.warehouse_code].filter(Boolean).join(" · ") || "—"}
              </dd>
            </div>
          </dl>

          <ol className="grid gap-3 text-xs sm:grid-cols-3">
            <li className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                1. Ghi nhận đơn
              </div>
              <p className="mt-1 text-stone-600">Đơn hàng đã được khởi tạo trên hệ thống KOMA.</p>
            </li>
            <li
              className={`rounded-xl border p-3 ${
                isPaid
                  ? "border-emerald-200 bg-emerald-50/50 text-emerald-900"
                  : "border-stone-200 bg-stone-50 text-stone-700"
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {isPaid ? (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                2. Thanh toán &amp; xử lý
              </div>
              <p className="mt-1 text-stone-600">
                {isPaid ? "Đã hoàn tất đối soát thanh toán." : "Đợi đối soát VietQR hoặc thu hộ COD."}
              </p>
            </li>
            <li className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-stone-700">
              <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                3. Giao hàng &amp; đổi trả
              </div>
              <p className="mt-1 text-stone-600">
                Giao dự kiến 1–4 ngày làm việc; hỗ trợ đổi trả miễn phí 14 ngày.
              </p>
            </li>
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3 text-xs text-stone-600">
            <Link
              href={`/verify?code=${encodeURIComponent(order.order_code)}`}
              className="font-medium text-stone-900 underline underline-offset-2 hover:text-stone-700"
            >
              Xác thực chữ ký biên lai điện tử →
            </Link>
            <a href="tel:1900636899" className="hover:text-stone-900">
              Hỗ trợ: 1900 636 899
            </a>
          </div>
        </section>
      ) : null}
    </div>
  );
}
