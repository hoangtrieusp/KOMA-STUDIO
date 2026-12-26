"use client";

import { SITE_URL } from "@/lib/site-config";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Handshake,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";

const INPUT_CLASS =
  "min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 focus:border-stone-900 focus:outline-none";

type AffiliateStatus = "ACTIVE" | "PAUSED" | "SUSPENDED";
type StatusFilter = "ALL" | AffiliateStatus;

interface AdminAffiliateItem {
  id: string;
  code: string;
  display_name: string;
  commission_rate_bps: number;
  status: AffiliateStatus;
  orders_count: number;
  total_net_vnd: number;
  total_commission_vnd: number;
  created_at: string;
}

const STATUS_BADGE: Record<AffiliateStatus, { label: string; cls: string }> = {
  ACTIVE: { label: "Đang hoạt động", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  PAUSED: { label: "Tạm dừng", cls: "border-amber-200 bg-amber-50 text-amber-800" },
  SUSPENDED: { label: "Đã khóa", cls: "border-red-200 bg-red-50 text-red-700" },
};

const FILTER_PILLS: Array<{ value: StatusFilter; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "ACTIVE", label: "Đang hoạt động" },
  { value: "PAUSED", label: "Tạm dừng" },
  { value: "SUSPENDED", label: "Đã khóa" },
];

function formatVnd(amount: number): string {
  return `${amount.toLocaleString("vi-VN")} ₫`;
}

function formatPercentFromBps(bps: number): string {
  const pct = bps / 100;
  return `${pct.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function AffiliateForm() {
  const [items, setItems] = useState<AdminAffiliateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create form state (human-friendly percentage, converted to bps on submit)
  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [commissionPct, setCommissionPct] = useState("5");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const loadAffiliates = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/backend/api/v1/admin/affiliates", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setLoadError("Không thể tải danh sách đối tác tiếp thị.");
        return;
      }
      const data = (await res.json()) as { items: AdminAffiliateItem[] };
      setItems(data.items ?? []);
    } catch {
      setLoadError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAffiliates(), 0);
    return () => window.clearTimeout(timer);
  }, [loadAffiliates]);

  function getReferralUrl(refCode: string): string {
    const origin =
      typeof window !== "undefined" ? window.location.origin : SITE_URL;
    return `${origin}/?ref=${encodeURIComponent(refCode)}`;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const parsedPct = Number.parseFloat(commissionPct.replace(",", "."));
    if (!code.trim() || code.trim().length < 3 || !displayName.trim()) {
      setMessage({ tone: "err", text: "Nhập mã đối tác (≥ 3 ký tự) và tên hiển thị." });
      return;
    }
    if (!Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 30) {
      setMessage({ tone: "err", text: "Tỷ lệ hoa hồng phải nằm trong khoảng 0% đến 30%." });
      return;
    }

    const bps = Math.round(parsedPct * 100);
    setSubmitting(true);
    try {
      const res = await fetch("/api/backend/api/v1/admin/affiliates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          display_name: displayName.trim(),
          commission_rate_bps: bps,
        }),
      });
      if (res.status === 409) {
        setMessage({ tone: "err", text: "Mã đối tác này đã tồn tại." });
        return;
      }
      if (!res.ok) {
        setMessage({ tone: "err", text: "Không thể tạo đối tác. Vui lòng kiểm tra lại dữ liệu." });
        return;
      }
      const data = (await res.json()) as { code: string; display_name: string };
      setMessage({ tone: "ok", text: `Đã thêm đối tác ${data.display_name} (${data.code}).` });
      setCode("");
      setDisplayName("");
      setCommissionPct("5");
      void loadAffiliates();
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(partner: AdminAffiliateItem) {
    const nextStatus: AffiliateStatus = partner.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    setTogglingId(partner.id);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/admin/affiliates/${encodeURIComponent(partner.id)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      if (!res.ok) {
        setMessage({ tone: "err", text: "Không thể cập nhật trạng thái đối tác." });
        return;
      }
      setMessage({
        tone: "ok",
        text:
          nextStatus === "ACTIVE"
            ? `Đã kích hoạt lại đối tác ${partner.display_name}.`
            : `Đã tạm dừng đối tác ${partner.display_name}.`,
      });
      void loadAffiliates();
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setTogglingId(null);
    }
  }

  function handleCopyLink(partner: AdminAffiliateItem) {
    void navigator.clipboard?.writeText(getReferralUrl(partner.code));
    setCopiedId(partner.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === partner.id ? null : prev)), 1800);
  }

  const kpis = useMemo(() => {
    let active = 0;
    let totalOrders = 0;
    let totalCommission = 0;
    for (const p of items) {
      if (p.status === "ACTIVE") active += 1;
      totalOrders += p.orders_count;
      totalCommission += p.total_commission_vnd;
    }
    return { total: items.length, active, totalOrders, totalCommission };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((p) => {
      if (filter !== "ALL" && p.status !== filter) return false;
      if (q && !p.code.toLowerCase().includes(q) && !p.display_name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, filter, query]);

  function handleExportCsv() {
    if (filteredItems.length === 0) return;
    const headers = [
      "Mã đối tác",
      "Tên hiển thị",
      "Hoa hồng (%)",
      "Số đơn ghi nhận",
      "Doanh số thuần (VND)",
      "Tổng hoa hồng (VND)",
      "Trạng thái",
      "Link giới thiệu",
    ];
    const rows = filteredItems.map((p) =>
      [
        escapeCsvCell(p.code),
        escapeCsvCell(p.display_name),
        escapeCsvCell(formatPercentFromBps(p.commission_rate_bps)),
        escapeCsvCell(p.orders_count),
        escapeCsvCell(p.total_net_vnd),
        escapeCsvCell(p.total_commission_vnd),
        escapeCsvCell(STATUS_BADGE[p.status]?.label ?? p.status),
        escapeCsvCell(getReferralUrl(p.code)),
      ].join(","),
    );
    const csv = `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `doi-tac-tiep-thi-koma-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* KPI summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Tổng đối tác" value={kpis.total.toLocaleString("vi-VN")} />
        <KpiCard label="Đang hoạt động" value={kpis.active.toLocaleString("vi-VN")} tone="emerald" />
        <KpiCard label="Đơn hàng ghi nhận" value={kpis.totalOrders.toLocaleString("vi-VN")} />
        <KpiCard label="Tổng hoa hồng" value={formatVnd(kpis.totalCommission)} />
      </div>

      {/* Filter & actions */}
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

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-800"
          >
            {showCreateForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {showCreateForm ? "Đóng biểu mẫu" : "Thêm đối tác mới"}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm mã hoặc tên đối tác…"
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
              onClick={() => void loadAffiliates()}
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
          <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <Handshake className="h-4 w-4" aria-hidden="true" />
            Thêm đối tác tiếp thị / Cộng tác viên
          </h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium text-stone-600">
              Mã đối tác (VD: KOLMINH)
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
                maxLength={32}
                placeholder="AFF001"
                className={`${INPUT_CLASS} mt-1 font-mono uppercase`}
              />
            </label>

            <label className="block text-xs font-medium text-stone-600">
              Tên hiển thị
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={120}
                placeholder="Nguyễn Minh Anh"
                className={`${INPUT_CLASS} mt-1`}
              />
            </label>

            <label className="block text-xs font-medium text-stone-600">
              Tỷ lệ hoa hồng (% giá trị đơn, tối đa 30%)
              <div className="relative mt-1">
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={0.5}
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(e.target.value)}
                  className={`${INPUT_CLASS} pr-8 font-mono`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-stone-500">
                  %
                </span>
              </div>
            </label>
          </div>

          {code.trim().length >= 3 ? (
            <div className="rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs text-stone-600">
              Link giới thiệu tự động:{" "}
              <span className="font-mono font-medium text-stone-900">
                {getReferralUrl(code.trim().toUpperCase())}
              </span>
            </div>
          ) : null}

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
              {submitting ? "Đang tạo…" : "Lưu đối tác"}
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

      {/* Affiliate Management Table */}
      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50/70 text-stone-500">
              <th className="px-4 py-2.5 font-medium">Đối tác / Mã giới thiệu</th>
              <th className="px-4 py-2.5 text-right font-medium">Hoa hồng</th>
              <th className="px-4 py-2.5 text-right font-medium">Đơn ghi nhận</th>
              <th className="px-4 py-2.5 text-right font-medium">Doanh số / Hoa hồng</th>
              <th className="px-4 py-2.5 text-center font-medium">Trạng thái</th>
              <th className="px-4 py-2.5 text-right font-medium">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                  Đang tải danh sách đối tác…
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                  Chưa có đối tác tiếp thị nào khớp bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredItems.map((p) => {
                const badge = STATUS_BADGE[p.status] ?? STATUS_BADGE.PAUSED;
                const isBusy = togglingId === p.id;
                return (
                  <tr key={p.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-3">
                      <div className="font-medium text-stone-900">{p.display_name}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-stone-500">{p.code}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-stone-900">
                      {formatPercentFromBps(p.commission_rate_bps)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-stone-700">
                      {p.orders_count.toLocaleString("vi-VN")}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <div className="text-stone-700">{formatVnd(p.total_net_vnd)}</div>
                      <div className="text-[11px] font-medium text-emerald-700">
                        HH: {formatVnd(p.total_commission_vnd)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(p)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
                        >
                          {copiedId === p.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              Đã chép link
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Chép link
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(p)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
                        >
                          {p.status === "ACTIVE" ? (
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
                      </div>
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
