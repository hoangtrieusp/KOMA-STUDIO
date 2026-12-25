"use client";

import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Ticket,
  X,
} from "lucide-react";

const INPUT_CLASS =
  "min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 focus:border-stone-900 focus:outline-none";

type DiscountType = "PERCENT" | "FIXED";
type VoucherFilter = "ALL" | "ACTIVE" | "UPCOMING" | "EXPIRED" | "PAUSED";

interface AdminVoucherItem {
  id: string;
  code: string;
  discount_type: DiscountType;
  discount_value: number;
  min_order_vnd: number;
  max_discount_vnd: number | null;
  usage_limit: number | null;
  used_count: number;
  per_user_limit: number;
  start_at: string;
  end_at: string;
  is_active: boolean;
}

function toLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatVnd(amount: number): string {
  return `${amount.toLocaleString("vi-VN")} ₫`;
}

function formatDateTimeVi(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function getVoucherState(v: AdminVoucherItem, nowMs: number): Exclude<VoucherFilter, "ALL"> {
  if (!v.is_active) return "PAUSED";
  const start = new Date(v.start_at).getTime();
  const end = new Date(v.end_at).getTime();
  if (nowMs < start) return "UPCOMING";
  if (nowMs > end) return "EXPIRED";
  return "ACTIVE";
}

const STATE_BADGE: Record<Exclude<VoucherFilter, "ALL">, { label: string; cls: string }> = {
  ACTIVE: { label: "Đang diễn ra", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  UPCOMING: { label: "Sắp diễn ra", cls: "border-sky-200 bg-sky-50 text-sky-800" },
  EXPIRED: { label: "Đã hết hạn", cls: "border-stone-200 bg-stone-100 text-stone-600" },
  PAUSED: { label: "Tạm dừng", cls: "border-amber-200 bg-amber-50 text-amber-800" },
};

const FILTER_PILLS: Array<{ value: VoucherFilter; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "ACTIVE", label: "Đang diễn ra" },
  { value: "UPCOMING", label: "Sắp diễn ra" },
  { value: "EXPIRED", label: "Đã hết hạn" },
  { value: "PAUSED", label: "Tạm dừng" },
];

export function VoucherForm() {
  const [items, setItems] = useState<AdminVoucherItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<VoucherFilter>("ALL");
  const [query, setQuery] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create form state
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>("PERCENT");
  const [discountValue, setDiscountValue] = useState("10");
  const [minOrder, setMinOrder] = useState("300000");
  const [maxDiscount, setMaxDiscount] = useState("100000");
  const [usageLimit, setUsageLimit] = useState("100");
  const [startAt, setStartAt] = useState(() => toLocalDatetimeInput(new Date()));
  const [endAt, setEndAt] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return toLocalDatetimeInput(d);
  });
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadVouchers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/backend/api/v1/admin/vouchers", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setLoadError("Không thể tải danh sách mã giảm giá.");
        return;
      }
      const data = (await res.json()) as { items: AdminVoucherItem[] };
      setItems(data.items ?? []);
      setNowMs(Date.now());
    } catch {
      setLoadError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadVouchers(), 0);
    return () => window.clearTimeout(timer);
  }, [loadVouchers]);

  function applyDatePreset(preset: "7d" | "30d" | "month_end") {
    const start = new Date();
    const end = new Date(start);
    if (preset === "7d") {
      end.setDate(end.getDate() + 7);
    } else if (preset === "30d") {
      end.setDate(end.getDate() + 30);
    } else {
      end.setMonth(end.getMonth() + 1, 0);
      end.setHours(23, 59, 0, 0);
    }
    setStartAt(toLocalDatetimeInput(start));
    setEndAt(toLocalDatetimeInput(end));
  }

  function generateRandomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let suffix = "";
    for (let i = 0; i < 6; i += 1) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    setCode(`KOMA${suffix}`);
  }

  const rulePreview = useMemo(() => {
    const val = Number.parseInt(discountValue, 10) || 0;
    const min = Number.parseInt(minOrder, 10) || 0;
    const max = Number.parseInt(maxDiscount, 10) || 0;
    const limit = Number.parseInt(usageLimit, 10) || 0;
    if (val <= 0) return "Nhập giá trị giảm để xem trước điều kiện áp dụng.";
    const main =
      discountType === "PERCENT"
        ? `Giảm ${val}%${max > 0 ? ` (tối đa ${formatVnd(max)})` : ""}`
        : `Giảm trực tiếp ${formatVnd(val)}`;
    const minText = min > 0 ? ` cho đơn từ ${formatVnd(min)}` : " cho mọi đơn hàng";
    const limitText = limit > 0 ? ` · giới hạn ${limit.toLocaleString("vi-VN")} lượt dùng` : " · không giới hạn lượt";
    return `${code.trim() ? `Mã ${code.trim().toUpperCase()}: ` : ""}${main}${minText}${limitText}.`;
  }, [code, discountType, discountValue, minOrder, maxDiscount, usageLimit]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const value = Number.parseInt(discountValue, 10);
    if (!code.trim() || code.trim().length < 3 || !Number.isFinite(value) || value <= 0) {
      setMessage({ tone: "err", text: "Nhập mã (≥ 3 ký tự) và giá trị giảm hợp lệ." });
      return;
    }
    if (discountType === "PERCENT" && value > 100) {
      setMessage({ tone: "err", text: "Giảm theo phần trăm tối đa là 100%." });
      return;
    }
    if (!startAt || !endAt || new Date(endAt) <= new Date(startAt)) {
      setMessage({ tone: "err", text: "Thời gian kết thúc phải sau thời gian bắt đầu." });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/backend/api/v1/admin/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          discount_type: discountType,
          discount_value: value,
          min_order_vnd: Number.parseInt(minOrder, 10) || 0,
          max_discount_vnd:
            discountType === "PERCENT" && maxDiscount ? Number.parseInt(maxDiscount, 10) : null,
          usage_limit: usageLimit ? Number.parseInt(usageLimit, 10) : null,
          start_at: new Date(startAt).toISOString(),
          end_at: new Date(endAt).toISOString(),
        }),
      });
      if (res.status === 409) {
        setMessage({ tone: "err", text: "Mã giảm giá này đã tồn tại." });
        return;
      }
      if (!res.ok) {
        setMessage({ tone: "err", text: "Không thể tạo mã giảm giá. Vui lòng kiểm tra lại dữ liệu." });
        return;
      }
      const data = (await res.json()) as { code: string };
      setMessage({ tone: "ok", text: `Đã tạo mã giảm giá ${data.code} thành công.` });
      setCode("");
      void loadVouchers();
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(v: AdminVoucherItem) {
    setTogglingId(v.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/backend/api/v1/admin/vouchers/${encodeURIComponent(v.id)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ is_active: !v.is_active }),
      });
      if (!res.ok) {
        setMessage({ tone: "err", text: "Không thể cập nhật trạng thái mã giảm giá." });
        return;
      }
      setMessage({
        tone: "ok",
        text: !v.is_active ? `Đã kích hoạt lại mã ${v.code}.` : `Đã tạm dừng mã ${v.code}.`,
      });
      void loadVouchers();
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setTogglingId(null);
    }
  }

  function handleCopyCode(c: string) {
    void navigator.clipboard?.writeText(c);
    setCopiedCode(c);
    window.setTimeout(() => setCopiedCode((prev) => (prev === c ? null : prev)), 1800);
  }

  const kpis = useMemo(() => {
    let active = 0;
    let upcoming = 0;
    let totalUsed = 0;
    for (const v of items) {
      const st = getVoucherState(v, nowMs);
      if (st === "ACTIVE") active += 1;
      if (st === "UPCOMING") upcoming += 1;
      totalUsed += v.used_count;
    }
    return { total: items.length, active, upcoming, totalUsed };
  }, [items, nowMs]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((v) => {
      if (filter !== "ALL" && getVoucherState(v, nowMs) !== filter) return false;
      if (q && !v.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, query, nowMs]);

  function handleExportCsv() {
    if (filteredItems.length === 0) return;
    const headers = [
      "Mã giảm giá",
      "Loại giảm",
      "Giá trị",
      "Đơn tối thiểu (VND)",
      "Giảm tối đa (VND)",
      "Đã dùng",
      "Giới hạn lượt",
      "Bắt đầu",
      "Kết thúc",
      "Trạng thái",
    ];
    const rows = filteredItems.map((v) => {
      const st = STATE_BADGE[getVoucherState(v, nowMs)].label;
      return [
        escapeCsvCell(v.code),
        escapeCsvCell(v.discount_type === "PERCENT" ? "Phần trăm (%)" : "Số tiền (VND)"),
        escapeCsvCell(v.discount_value),
        escapeCsvCell(v.min_order_vnd),
        escapeCsvCell(v.max_discount_vnd ?? ""),
        escapeCsvCell(v.used_count),
        escapeCsvCell(v.usage_limit ?? "Không giới hạn"),
        escapeCsvCell(formatDateTimeVi(v.start_at)),
        escapeCsvCell(formatDateTimeVi(v.end_at)),
        escapeCsvCell(st),
      ].join(",");
    });
    const csv = `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ma-giam-gia-koma-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* KPI summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Tổng mã giảm giá" value={kpis.total.toLocaleString("vi-VN")} />
        <KpiCard label="Đang diễn ra" value={kpis.active.toLocaleString("vi-VN")} tone="emerald" />
        <KpiCard label="Sắp diễn ra" value={kpis.upcoming.toLocaleString("vi-VN")} />
        <KpiCard label="Tổng lượt sử dụng" value={kpis.totalUsed.toLocaleString("vi-VN")} />
      </div>

      {/* Action & filter bar */}
      <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_PILLS.map((pill) => (
              <button
                key={pill.value}
                type="button"
                onClick={() => setFilter(pill.value)}
                className={`min-h-[32px] rounded-full border px-3 text-xs font-medium transition-colors ${
                  filter === pill.value
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-800"
            >
              {showCreateForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {showCreateForm ? "Đóng biểu mẫu" : "Tạo mã giảm giá"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo mã giảm giá…"
              className="min-h-[34px] w-56 rounded-lg border border-stone-200 bg-stone-50/70 pl-8 pr-3 text-xs text-stone-900 focus:border-stone-400 focus:bg-white focus:outline-none"
            />
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={handleExportCsv}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất CSV
            </button>
            <button
              type="button"
              onClick={() => void loadVouchers()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Create Form */}
      {showCreateForm ? (
        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-stone-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
              <Ticket className="h-4 w-4" aria-hidden="true" />
              Tạo mã giảm giá mới
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-stone-500">Hiệu lực nhanh:</span>
              <button
                type="button"
                onClick={() => applyDatePreset("7d")}
                className="rounded-md border border-stone-200 px-2 py-1 font-medium text-stone-700 hover:bg-stone-100"
              >
                7 ngày
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset("30d")}
                className="rounded-md border border-stone-200 px-2 py-1 font-medium text-stone-700 hover:bg-stone-100"
              >
                30 ngày
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset("month_end")}
                className="rounded-md border border-stone-200 px-2 py-1 font-medium text-stone-700 hover:bg-stone-100"
              >
                Hết tháng này
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Mã giảm giá (VD: KOMA10)">
              <div className="flex gap-1.5">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
                  maxLength={64}
                  placeholder="KOMA10"
                  className={`${INPUT_CLASS} font-mono uppercase`}
                />
                <button
                  type="button"
                  onClick={generateRandomCode}
                  title="Tạo mã ngẫu nhiên"
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg border border-stone-300 bg-stone-50 px-2.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Tạo mã
                </button>
              </div>
            </Field>

            <Field label="Hình thức giảm">
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                className={INPUT_CLASS}
              >
                <option value="PERCENT">Theo phần trăm (%)</option>
                <option value="FIXED">Số tiền cố định (VND)</option>
              </select>
            </Field>

            <Field label={discountType === "PERCENT" ? "Mức giảm (%)" : "Mức giảm (VND)"}>
              <input
                inputMode="numeric"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value.replace(/\D/g, ""))}
                placeholder={discountType === "PERCENT" ? "10" : "50000"}
                className={`${INPUT_CLASS} font-mono`}
              />
            </Field>

            <Field label="Đơn tối thiểu (VND)">
              <input
                inputMode="numeric"
                value={minOrder}
                onChange={(e) => setMinOrder(e.target.value.replace(/\D/g, ""))}
                placeholder="300000"
                className={`${INPUT_CLASS} font-mono`}
              />
            </Field>

            {discountType === "PERCENT" ? (
              <Field label="Giảm tối đa (VND, tùy chọn)">
                <input
                  inputMode="numeric"
                  value={maxDiscount}
                  onChange={(e) => setMaxDiscount(e.target.value.replace(/\D/g, ""))}
                  placeholder="100000"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </Field>
            ) : null}

            <Field label="Giới hạn lượt dùng (để trống = không giới hạn)">
              <input
                inputMode="numeric"
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value.replace(/\D/g, ""))}
                placeholder="100"
                className={`${INPUT_CLASS} font-mono`}
              />
            </Field>

            <Field label="Bắt đầu áp dụng">
              <input
                type="datetime-local"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>

            <Field label="Kết thúc áp dụng">
              <input
                type="datetime-local"
                value={endAt}
                onChange={(e) => setEndAt(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
          </div>

          {/* Live preview */}
          <div className="rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-700">
            <span className="font-semibold text-stone-900">Xem trước điều kiện: </span>
            {rulePreview}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="min-h-[38px] rounded-lg border border-stone-300 px-4 text-xs font-medium text-stone-700 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[38px] rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
            >
              {submitting ? "Đang tạo…" : "Lưu & phát hành mã"}
            </button>
          </div>
        </form>
      ) : null}

      {message ? (
        <p
          role="status"
          className={
            message.tone === "ok"
              ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
              : "rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
          }
        >
          {message.text}
        </p>
      ) : null}

      {loadError ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {loadError}
        </p>
      ) : null}

      {/* Voucher Management Table */}
      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50/70 text-stone-500">
              <th className="px-4 py-2.5 font-medium">Mã giảm giá</th>
              <th className="px-4 py-2.5 font-medium">Ưu đãi &amp; Điều kiện</th>
              <th className="px-4 py-2.5 font-medium">Thời gian áp dụng</th>
              <th className="px-4 py-2.5 text-right font-medium">Lượt dùng</th>
              <th className="px-4 py-2.5 text-center font-medium">Trạng thái</th>
              <th className="px-4 py-2.5 text-right font-medium">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                  Đang tải danh sách mã giảm giá…
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                  Không có mã giảm giá nào khớp bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredItems.map((v) => {
                const st = getVoucherState(v, nowMs);
                const badge = STATE_BADGE[st];
                const isBusy = togglingId === v.id;
                return (
                  <tr key={v.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-stone-900">{v.code}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyCode(v.code)}
                          title="Sao chép mã"
                          className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                        >
                          {copiedCode === v.code ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-stone-700">
                      <div className="font-medium text-stone-900">
                        {v.discount_type === "PERCENT"
                          ? `Giảm ${v.discount_value}%${v.max_discount_vnd ? ` (tối đa ${formatVnd(v.max_discount_vnd)})` : ""}`
                          : `Giảm ${formatVnd(v.discount_value)}`}
                      </div>
                      <div className="mt-0.5 text-[11px] text-stone-500">
                        {v.min_order_vnd > 0
                          ? `Đơn tối thiểu ${formatVnd(v.min_order_vnd)}`
                          : "Áp dụng mọi đơn hàng"}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-stone-600 whitespace-nowrap">
                      <div>Từ: {formatDateTimeVi(v.start_at)}</div>
                      <div>Đến: {formatDateTimeVi(v.end_at)}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-stone-700 whitespace-nowrap">
                      {v.used_count.toLocaleString("vi-VN")} /{" "}
                      {v.usage_limit ? v.usage_limit.toLocaleString("vi-VN") : "∞"}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleActive(v)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
                      >
                        {v.is_active ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
                            Tạm dừng
                          </>
                        ) : (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-600" />
                            Kích hoạt
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "emerald";
}) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-3.5">
      <p className="text-[11px] font-medium text-stone-500">{label}</p>
      <p
        className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
          tone === "emerald" ? "text-emerald-700" : "text-stone-900"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-medium text-stone-600">
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}
