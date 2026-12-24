"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { Ticket } from "lucide-react";

const INPUT_CLASS =
  "min-h-[40px] w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-stone-900 focus:outline-none";

type DiscountType = "PERCENT" | "FIXED";

/** Creates a voucher via `POST /api/v1/admin/vouchers` (same-origin BFF). */
export function VoucherForm() {
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>("PERCENT");
  const [discountValue, setDiscountValue] = useState("");
  const [minOrder, setMinOrder] = useState("");
  const [maxDiscount, setMaxDiscount] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const value = Number.parseInt(discountValue, 10);
    if (!code.trim() || code.trim().length < 3 || !Number.isFinite(value) || value <= 0) {
      setMessage({ tone: "err", text: "Nhập mã (≥ 3 ký tự) và giá trị giảm hợp lệ." });
      return;
    }
    if (discountType === "PERCENT" && value > 100) {
      setMessage({ tone: "err", text: "Giảm theo phần trăm tối đa là 100." });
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
          max_discount_vnd: maxDiscount ? Number.parseInt(maxDiscount, 10) : null,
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
        setMessage({ tone: "err", text: "Không thể tạo mã giảm giá. Kiểm tra lại dữ liệu." });
        return;
      }
      const data = (await res.json()) as { code: string; id: string };
      setMessage({ tone: "ok", text: `Đã tạo mã ${data.code}.` });
      setCode("");
      setDiscountValue("");
      setMinOrder("");
      setMaxDiscount("");
      setUsageLimit("");
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Ticket className="h-4 w-4" aria-hidden="true" />
        Tạo mã giảm giá
      </h2>

      <Field label="Mã (VD: KOMA10)">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          maxLength={64}
          className={INPUT_CLASS}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Loại giảm">
          <select
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as DiscountType)}
            className={INPUT_CLASS}
          >
            <option value="PERCENT">Phần trăm (%)</option>
            <option value="FIXED">Số tiền (VND)</option>
          </select>
        </Field>
        <Field label={discountType === "PERCENT" ? "Giá trị (%)" : "Giá trị (VND)"}>
          <input
            inputMode="numeric"
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value.replace(/\D/g, ""))}
            className={INPUT_CLASS}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Đơn tối thiểu (VND)">
          <input
            inputMode="numeric"
            value={minOrder}
            onChange={(e) => setMinOrder(e.target.value.replace(/\D/g, ""))}
            className={INPUT_CLASS}
          />
        </Field>
        <Field label="Giảm tối đa (VND, tuỳ chọn)">
          <input
            inputMode="numeric"
            value={maxDiscount}
            onChange={(e) => setMaxDiscount(e.target.value.replace(/\D/g, ""))}
            className={INPUT_CLASS}
          />
        </Field>
      </div>

      <Field label="Số lượt dùng (tuỳ chọn)">
        <input
          inputMode="numeric"
          value={usageLimit}
          onChange={(e) => setUsageLimit(e.target.value.replace(/\D/g, ""))}
          className={INPUT_CLASS}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Bắt đầu">
          <input
            type="datetime-local"
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className={INPUT_CLASS}
          />
        </Field>
        <Field label="Kết thúc">
          <input
            type="datetime-local"
            value={endAt}
            onChange={(e) => setEndAt(e.target.value)}
            className={INPUT_CLASS}
          />
        </Field>
      </div>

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
        {submitting ? "Đang tạo…" : "Tạo mã giảm giá"}
      </button>
    </form>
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
