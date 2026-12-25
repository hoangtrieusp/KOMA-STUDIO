"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, FileCheck2, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { formatVnd } from "@/lib/format";

interface PublicVerifyResponse {
  order_code: string;
  valid: boolean;
  signature_version?: string | null;
  signature_fingerprint?: string | null;
  total_vnd?: number | null;
  paid_at?: string | null;
  channel?: string | null;
  warehouse_code?: string | null;
  document_notice?: string;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
}

export function ReceiptVerifyClient() {
  const params = useSearchParams();
  const initialCode = (params.get("code") || params.get("order_code") || "").trim();

  const [codeInput, setCodeInput] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicVerifyResponse | null>(null);

  const runVerify = useCallback(async (rawCode: string) => {
    const cleaned = rawCode.trim();
    if (cleaned.length < 4) {
      setError("Vui lòng nhập mã đơn hàng hợp lệ (tối thiểu 4 ký tự).");
      setResult(null);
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
        setResult(null);
        setError("Không tìm thấy chứng từ nào khớp với mã đơn hàng này.");
        return;
      }
      if (!res.ok) {
        setResult(null);
        setError("Không thể xác thực chứng từ lúc này. Vui lòng thử lại sau.");
        return;
      }
      const data = (await res.json()) as PublicVerifyResponse;
      setResult(data);
    } catch {
      setResult(null);
      setError("Không thể kết nối máy chủ xác thực.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode.length >= 4) {
      const timer = window.setTimeout(() => void runVerify(initialCode), 0);
      return () => window.clearTimeout(timer);
    }
  }, [initialCode, runVerify]);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runVerify(codeInput);
  }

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
            aria-label="Mã đơn hàng cần xác thực"
            className="min-h-[44px] w-full rounded-lg border border-stone-300 pr-3 pl-9 font-mono text-sm focus:border-stone-900 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-stone-900 px-5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          {loading ? "Đang kiểm tra…" : "Xác thực"}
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

      {result ? (
        <section
          className={`rounded-2xl border p-6 shadow-sm ${
            result.valid
              ? "border-emerald-200 bg-emerald-50/60"
              : "border-amber-200 bg-amber-50/70"
          }`}
        >
          <div className="flex items-start gap-3">
            {result.valid ? (
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-amber-700" aria-hidden="true" />
            )}
            <div>
              <h2
                className={`text-base font-semibold ${
                  result.valid ? "text-emerald-950" : "text-amber-950"
                }`}
              >
                {result.valid
                  ? "Chứng từ hợp lệ — Chữ ký điện tử nguyên vẹn"
                  : "Chứng từ chưa được ký điện tử hoặc không khớp chữ ký"}
              </h2>
              <p className="mt-0.5 text-xs text-stone-600">
                Đối chiếu trực tiếp bằng khóa xác thực phía máy chủ cho đơn hàng{" "}
                <span className="font-mono font-semibold text-stone-900">{result.order_code}</span>.
              </p>
            </div>
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-white p-4 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-stone-500">Mã đơn hàng</dt>
              <dd className="mt-0.5 font-mono font-semibold text-stone-900">{result.order_code}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Tổng giá trị thanh toán</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-stone-900">
                {typeof result.total_vnd === "number" ? formatVnd(result.total_vnd) : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Thời điểm thanh toán</dt>
              <dd className="mt-0.5 text-stone-900">{formatDateTime(result.paid_at)}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Kênh / Chi nhánh</dt>
              <dd className="mt-0.5 text-stone-900">
                {[result.channel, result.warehouse_code].filter(Boolean).join(" · ") || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Phiên bản chữ ký</dt>
              <dd className="mt-0.5 font-mono text-stone-900">
                {result.signature_version || "Chưa phát hành"}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Dấu vân tay chữ ký (Fingerprint)</dt>
              <dd className="mt-0.5 font-mono text-stone-900">
                {result.signature_fingerprint ? `${result.signature_fingerprint}…` : "—"}
              </dd>
            </div>
          </dl>

          <p className="mt-3 flex items-start gap-1.5 text-[11px] text-stone-600">
            <FileCheck2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-500" aria-hidden="true" />
            <span>
              {result.document_notice ||
                "Chứng từ điện tử nội bộ có chữ ký số HMAC-SHA256 (không thay thế hóa đơn GTGT có mã CQT)."}
            </span>
          </p>
        </section>
      ) : null}
    </div>
  );
}
