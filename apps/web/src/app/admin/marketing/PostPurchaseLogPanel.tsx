"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Mail, MessageSquare, RefreshCw, Send } from "lucide-react";

type Channel = "EMAIL" | "SMS";
type Trigger = "ORDER_CONFIRMED" | "BOPIS_READY" | "POST_DELIVERY_CARE" | "VOUCHER_FOLLOWUP";

interface NotificationItem {
  id: string;
  order_code: string;
  channel: Channel;
  trigger: Trigger;
  recipient_masked: string;
  status: "SENT_BREVO" | "SIMULATED_SMS" | "SIMULATED_EMAIL" | "FAILED";
  message_preview: string;
  created_at: string;
}

const TRIGGER_LABELS: Record<Trigger, string> = {
  ORDER_CONFIRMED: "Xác nhận đơn hàng",
  BOPIS_READY: "Báo sẵn sàng nhận tại cửa hàng",
  POST_DELIVERY_CARE: "Chăm sóc sau mua & mời đánh giá",
  VOUCHER_FOLLOWUP: "Gửi ưu đãi tri ân khách hàng",
};

const DEFAULT_TEMPLATES: Record<Trigger, (orderCode: string) => string> = {
  ORDER_CONFIRMED: (code) =>
    `KOMA STUDIO đã xác nhận đơn hàng ${code || "[Mã đơn]"}. Chúng tôi sẽ sớm đóng gói và thông báo khi giao cho đơn vị vận chuyển.`,
  BOPIS_READY: (code) =>
    `Đơn hàng ${code || "[Mã đơn]"} của bạn đã sẵn sàng nhận tại cửa hàng KOMA STUDIO. Vui lòng mang theo mã đơn khi đến nhận.`,
  POST_DELIVERY_CARE: (code) =>
    `Cảm ơn bạn đã mua sắm đơn ${code || "[Mã đơn]"} tại KOMA STUDIO. Chia sẻ cảm nhận của bạn để nhận ưu đãi cho lần mua tiếp theo nhé!`,
  VOUCHER_FOLLOWUP: (code) =>
    `KOMA STUDIO gửi tặng bạn mã ưu đãi tri ân cho đơn ${code || "[Mã đơn]"}. Chúc bạn có trải nghiệm mua sắm tuyệt vời!`,
};

const STATUS_BADGE: Record<NotificationItem["status"], { label: string; cls: string }> = {
  SENT_BREVO: { label: "Đã gửi Email", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  SIMULATED_SMS: { label: "Đã ghi nhận SMS", cls: "border-sky-200 bg-sky-50 text-sky-800" },
  SIMULATED_EMAIL: { label: "Email (chế độ thử)", cls: "border-amber-200 bg-amber-50 text-amber-800" },
  FAILED: { label: "Gửi thất bại", cls: "border-red-200 bg-red-50 text-red-700" },
};

function formatDateTimeVi(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function PostPurchaseLogPanel() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [channelFilter, setChannelFilter] = useState<"ALL" | Channel>("ALL");

  const [orderCode, setOrderCode] = useState("");
  const [channel, setChannel] = useState<Channel>("SMS");
  const [trigger, setTrigger] = useState<Trigger>("BOPIS_READY");
  const [recipient, setRecipient] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<string | null>(null);

  const loadLogs = useCallback(() => {
    setReloadToken((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/backend/api/v1/admin/marketing/notifications?limit=50", {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { items: NotificationItem[]; total: number };
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Không tải được nhật ký hậu mãi.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reloadToken]);

  const previewText = useMemo(() => {
    if (message.trim()) return message.trim();
    return DEFAULT_TEMPLATES[trigger](orderCode.trim());
  }, [message, trigger, orderCode]);

  const filteredItems = useMemo(() => {
    if (channelFilter === "ALL") return items;
    return items.filter((it) => it.channel === channelFilter);
  }, [items, channelFilter]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSendFeedback(null);

    const trimmedRecipient = recipient.trim();
    if (channel === "SMS" && !/^(0|\+84)\d{8,10}$/.test(trimmedRecipient.replace(/\s+/g, ""))) {
      setError("Vui lòng nhập số điện thoại Việt Nam hợp lệ (VD: 0909123456).");
      return;
    }
    if (channel === "EMAIL" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedRecipient)) {
      setError("Vui lòng nhập địa chỉ email khách hàng hợp lệ.");
      return;
    }

    setSending(true);
    try {
      const res = await fetch("/api/backend/api/v1/admin/marketing/notifications/send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_code: orderCode.trim(),
          channel,
          trigger,
          recipient: trimmedRecipient,
          message: message.trim() || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | NotificationItem
        | { message?: string; detail?: string }
        | null;
      if (!res.ok) {
        const msg =
          (body && "message" in body && body.message) ||
          (body && "detail" in body && body.detail) ||
          "Không thể gửi thông báo chăm sóc khách hàng.";
        throw new Error(String(msg));
      }
      const created = body as NotificationItem;
      setSendFeedback(
        `Đã ghi nhận gửi ${created.channel === "EMAIL" ? "Email" : "SMS"} (${STATUS_BADGE[created.status].label}) cho đơn ${created.order_code} (${created.recipient_masked}).`,
      );
      setMessage("");
      void loadLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể gửi thông báo hậu mãi.");
    } finally {
      setSending(false);
    }
  }

  function handleExportCsv() {
    if (filteredItems.length === 0) return;
    const headers = [
      "Thời gian",
      "Mã đơn hàng",
      "Kênh gửi",
      "Kịch bản hậu mãi",
      "Người nhận (đã che)",
      "Trạng thái",
      "Nội dung tóm tắt",
    ];
    const rows = filteredItems.map((it) =>
      [
        escapeCsvCell(formatDateTimeVi(it.created_at)),
        escapeCsvCell(it.order_code),
        escapeCsvCell(it.channel),
        escapeCsvCell(TRIGGER_LABELS[it.trigger] ?? it.trigger),
        escapeCsvCell(it.recipient_masked),
        escapeCsvCell(STATUS_BADGE[it.status]?.label ?? it.status),
        escapeCsvCell(it.message_preview),
      ].join(","),
    );
    const csv = `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nhat-ky-hau-mai-koma-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            Chăm sóc sau mua &amp; Nhật ký gửi thông báo
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Gửi tin nhắn SMS hoặc Email chăm sóc khách hàng theo đơn hàng. Số điện thoại và email được tự động che một phần để bảo mật.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={filteredItems.length === 0}
            onClick={handleExportCsv}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất nhật ký (.csv)
          </button>
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Làm mới ({total.toLocaleString("vi-VN")})
          </button>
        </div>
      </div>

      <form onSubmit={(e) => void handleSend(e)} className="space-y-3 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="font-medium text-stone-700">Mã đơn hàng</span>
            <input
              type="text"
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
              placeholder="VD: KOMA-261225-..."
              required
              className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 font-mono text-xs"
            />
          </label>

          <label className="block">
            <span className="font-medium text-stone-700">Kênh gửi</span>
            <select
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value as Channel);
                setRecipient("");
              }}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
            >
              <option value="SMS">SMS (Tin nhắn điện thoại)</option>
              <option value="EMAIL">Email chăm sóc khách hàng</option>
            </select>
          </label>

          <label className="block">
            <span className="font-medium text-stone-700">Kịch bản hậu mãi</span>
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as Trigger)}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
            >
              {Object.entries(TRIGGER_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="font-medium text-stone-700">
              {channel === "EMAIL" ? "Email khách hàng" : "Số điện thoại khách"}
            </span>
            <input
              type={channel === "EMAIL" ? "email" : "tel"}
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder={channel === "EMAIL" ? "khach@example.com" : "0909123456"}
              required
              className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
            />
          </label>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1">
            <span className="font-medium text-stone-700">Nội dung tùy chỉnh (để trống để dùng mẫu sẵn bên dưới)</span>
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Nhập nội dung riêng nếu muốn thay đổi mẫu mặc định…"
              className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
            />
          </label>
          <button
            type="submit"
            disabled={sending}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? "Đang gửi…" : "Gửi thông báo"}
          </button>
        </div>

        {/* Live message preview */}
        <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-700">
          <span className="font-semibold text-stone-900">Xem trước nội dung sẽ gửi: </span>
          {previewText}
        </div>
      </form>

      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      {sendFeedback ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {sendFeedback}
        </p>
      ) : null}

      {/* Channel filter pills */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {(
          [
            { value: "ALL", label: "Tất cả kênh" },
            { value: "SMS", label: "SMS" },
            { value: "EMAIL", label: "Email" },
          ] as const
        ).map((pill) => (
          <button
            key={pill.value}
            type="button"
            onClick={() => setChannelFilter(pill.value)}
            className={`min-h-[30px] rounded-full border px-3 text-xs font-medium transition-colors ${
              channelFilter === pill.value
                ? "border-stone-900 bg-stone-900 text-white"
                : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
            }`}
          >
            {pill.label}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500">
              <th className="py-2 pr-3 font-medium">Thời gian</th>
              <th className="px-3 py-2 font-medium">Mã đơn</th>
              <th className="px-3 py-2 font-medium">Kênh</th>
              <th className="px-3 py-2 font-medium">Kịch bản</th>
              <th className="px-3 py-2 font-medium">Người nhận (đã che)</th>
              <th className="py-2 pl-3 text-right font-medium">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {filteredItems.map((item) => {
              const badge = STATUS_BADGE[item.status];
              return (
                <tr key={item.id} className="hover:bg-stone-50">
                  <td className="py-2.5 pr-3 font-mono text-stone-600 whitespace-nowrap">
                    {formatDateTimeVi(item.created_at)}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-medium text-stone-900 whitespace-nowrap">
                    {item.order_code}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 font-medium text-stone-700">
                      {item.channel === "EMAIL" ? (
                        <Mail className="h-3.5 w-3.5 text-stone-500" />
                      ) : (
                        <MessageSquare className="h-3.5 w-3.5 text-stone-500" />
                      )}
                      {item.channel === "EMAIL" ? "Email" : "SMS"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-stone-700">
                    {TRIGGER_LABELS[item.trigger] ?? item.trigger}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-stone-600">{item.recipient_masked}</td>
                  <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </td>
                </tr>
              );
            })}
            {!loading && filteredItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-stone-500">
                  Chưa có nhật ký gửi thông báo hậu mãi nào.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
