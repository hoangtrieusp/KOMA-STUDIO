"use client";

import { type FormEvent, useState } from "react";
import { Handshake } from "lucide-react";

const INPUT_CLASS =
  "min-h-[40px] w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-stone-900 focus:outline-none";

/** Creates an affiliate partner via `POST /api/v1/admin/affiliates` (same-origin BFF). */
export function AffiliateForm() {
  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [commissionBps, setCommissionBps] = useState("500");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const bps = Number.parseInt(commissionBps, 10);
    if (!code.trim() || code.trim().length < 3 || !displayName.trim()) {
      setMessage({ tone: "err", text: "Nhập mã đối tác (≥ 3 ký tự) và tên hiển thị." });
      return;
    }
    if (!Number.isFinite(bps) || bps < 0 || bps > 3000) {
      setMessage({ tone: "err", text: "Tỷ lệ hoa hồng phải trong khoảng 0–3000 bps (0–30%)." });
      return;
    }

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
        setMessage({ tone: "err", text: "Không thể tạo đối tác. Kiểm tra lại dữ liệu." });
        return;
      }
      const data = (await res.json()) as { code: string; display_name: string };
      setMessage({ tone: "ok", text: `Đã tạo đối tác ${data.display_name} (${data.code}).` });
      setCode("");
      setDisplayName("");
      setCommissionBps("500");
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-xl border border-stone-200 bg-white p-5"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Handshake className="h-4 w-4" aria-hidden="true" />
        Thêm đối tác affiliate
      </h2>

      <label className="block text-xs font-medium text-stone-600">
        Mã đối tác (VD: AFF001)
        <div className="mt-1">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={32}
            className={INPUT_CLASS}
          />
        </div>
      </label>

      <label className="block text-xs font-medium text-stone-600">
        Tên hiển thị
        <div className="mt-1">
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={120}
            className={INPUT_CLASS}
          />
        </div>
      </label>

      <label className="block text-xs font-medium text-stone-600">
        Tỷ lệ hoa hồng (bps · 500 = 5%)
        <div className="mt-1">
          <input
            inputMode="numeric"
            value={commissionBps}
            onChange={(e) => setCommissionBps(e.target.value.replace(/\D/g, ""))}
            className={INPUT_CLASS}
          />
        </div>
      </label>

      {message ? (
        <p
          role="status"
          className={
            message.tone === "ok"
              ? "rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
              : "rounded-md bg-red-50 px-3 py-2 text-xs text-red-800"
          }
        >
          {message.text}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="min-h-[44px] w-full rounded-lg bg-stone-900 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
      >
        {submitting ? "Đang tạo…" : "Tạo đối tác"}
      </button>
    </form>
  );
}
