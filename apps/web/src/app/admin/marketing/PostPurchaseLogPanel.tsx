"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, MessageSquare, RefreshCw, Send } from "lucide-react";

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
  BOPIS_READY: "Báo sẵn sàng nhận tại cửa hàng (BOPIS)",
  POST_DELIVERY_CARE: "Chăm sóc sau mua & mời đánh giá",
  VOUCHER_FOLLOWUP: "Gửi voucher tri ân đa kênh",
};

const STATUS_BADGE: Record<NotificationItem["status"], { label: string; cls: string }> = {
  SENT_BREVO: { label: "Email Brevo Live", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  SIMULATED_SMS: { label: "SMS Đa kênh (Log)", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  SIMULATED_EMAIL: { label: "Email Giả lập (Log)", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  FAILED: { label: "Lỗi gửi", cls: "bg-red-50 text-red-700 ring-red-200" },
};

export function PostPurchaseLogPanel() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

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
    fetch("/api/backend/api/v1/admin/marketing/notifications?limit=25", {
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

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    setSendFeedback(null);
    try {
      const res = await fetch("/api/backend/api/v1/admin/marketing/notifications/send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_code: orderCode.trim(),
          channel,
          trigger,
          recipient: recipient.trim(),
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
          `HTTP ${res.status}`;
        throw new Error(msg);
      }
      const created = body as NotificationItem;
      setSendFeedback(
        `Đã ghi nhận gửi ${created.channel} (${STATUS_BADGE[created.status].label}) cho đơn ${created.order_code} (${created.recipient_masked}).`,
      );
      setMessage("");
      void loadLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể gửi thông báo hậu mãi.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            Nhật ký gửi SMS / Email hậu mãi đa kênh
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Gửi chăm sóc sau mua qua Brevo Email hoặc SMS Click &amp; Collect, tự động ẩn PII và lưu vào chuỗi audit hash-chain.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Làm mới ({total})
        </button>
      </div>

      <form onSubmit={(e) => void handleSend(e)} className="mt-4 space-y-3 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="font-medium text-stone-700">Mã đơn hàng</span>
            <input
              type="text"
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value)}
              placeholder="VD: KOMA-2026..."
              required
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
            />
          </label>

          <label className="block">
            <span className="font-medium text-stone-700">Kênh gửi</span>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as Channel)}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
            >
              <option value="SMS">SMS (Tin nhắn điện thoại)</option>
              <option value="EMAIL">Email (Brevo Transactional)</option>
            </select>
          </label>

          <label className="block">
            <span className="font-medium text-stone-700">Kịch bản hậu mãi</span>
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as Trigger)}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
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
              type={channel === "EMAIL" ? "email" : "text"}
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder={channel === "EMAIL" ? "khach@example.com" : "0909123456"}
              required
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
            />
          </label>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1">
            <span className="font-medium text-stone-700">Nội dung tùy chỉnh (để trống dùng mẫu sẵn)</span>
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Cảm ơn bạn đã mua sắm tại KOMA STUDIO…"
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
            />
          </label>
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? "Đang gửi…" : "Gửi & ghi nhật ký"}
          </button>
        </div>
      </form>

      {error ? (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      {sendFeedback ? (
        <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {sendFeedback}
        </p>
      ) : null}

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500">
              <th className="py-2 pr-3 font-medium">Thời gian</th>
              <th className="px-3 py-2 font-medium">Mã đơn</th>
              <th className="px-3 py-2 font-medium">Kênh</th>
              <th className="px-3 py-2 font-medium">Kịch bản</th>
              <th className="px-3 py-2 font-medium">Người nhận (ẩn PII)</th>
              <th className="py-2 pl-3 text-right font-medium">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {items.map((item) => {
              const badge = STATUS_BADGE[item.status];
              return (
                <tr key={item.id} className="hover:bg-stone-50">
                  <td className="py-2.5 pr-3 font-mono text-stone-600">
                    {new Date(item.created_at).toLocaleString("vi-VN")}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-medium text-stone-900">
                    {item.order_code}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-1 font-medium text-stone-700">
                      {item.channel === "EMAIL" ? (
                        <Mail className="h-3.5 w-3.5 text-stone-500" />
                      ) : (
                        <MessageSquare className="h-3.5 w-3.5 text-stone-500" />
                      )}
                      {item.channel}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-stone-700">
                    {TRIGGER_LABELS[item.trigger] ?? item.trigger}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-stone-600">{item.recipient_masked}</td>
                  <td className="py-2.5 pl-3 text-right">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </td>
                </tr>
              );
            })}
            {!loading && items.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-stone-500">
                  Chưa có nhật ký gửi SMS/Email hậu mãi nào. Hãy gửi thử một thông báo ở biểu mẫu trên.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
