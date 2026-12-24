"use client";

import { useState } from "react";
import { Ticket, Timer } from "lucide-react";
import { formatVnd } from "@/lib/format";

export interface AppliedVoucher {
  code: string;
  discount_vnd: number;
}

export interface PromoCodeSuggestion {
  code: string;
  label: string;
  ends_at?: string;
}

/**
 * Voucher entry shared by /cart and /checkout.
 * The public promo list is intentionally empty until the backend exposes a
 * public voucher endpoint; suggestions render only when provided.
 */
export function VoucherBox({
  subtotalVnd,
  applied,
  onApplied,
  onCleared,
  suggestions = [],
}: {
  subtotalVnd: number;
  applied: AppliedVoucher | null;
  onApplied: (voucher: AppliedVoucher) => void;
  onCleared: () => void;
  suggestions?: PromoCodeSuggestion[];
}) {
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function apply(rawCode: string) {
    const cleaned = rawCode.trim().toUpperCase();
    if (!cleaned || checking) return;
    setChecking(true);
    setMessage(null);
    try {
      const res = await fetch("/api/backend/api/v1/orders/vouchers/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code: cleaned, subtotal_vnd: subtotalVnd }),
      });
      if (!res.ok) {
        setMessage("Không kiểm tra được mã giảm giá lúc này.");
        return;
      }
      const data = (await res.json()) as {
        valid: boolean;
        discount_vnd?: number;
        message?: string;
      };
      if (!data.valid) {
        setMessage(data.message || "Mã giảm giá không hợp lệ hoặc đã hết hạn.");
        return;
      }
      onApplied({ code: cleaned, discount_vnd: data.discount_vnd ?? 0 });
      setCode("");
      setMessage(`Đã áp dụng mã ${cleaned}: giảm ${formatVnd(data.discount_vnd ?? 0)}.`);
    } catch {
      setMessage("Không thể kết nối máy chủ.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        <Ticket className="h-4 w-4" aria-hidden="true" />
        Mã giảm giá
      </h2>

      {applied ? (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          <span>
            Mã <span className="font-mono font-semibold">{applied.code}</span> · giảm{" "}
            {formatVnd(applied.discount_vnd)}
          </span>
          <button
            type="button"
            onClick={() => {
              onCleared();
              setMessage(null);
            }}
            className="font-medium underline hover:no-underline"
          >
            Bỏ
          </button>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Nhập mã (VD: KOMA10)"
            className="min-h-[40px] flex-1 rounded-lg border border-neutral-300 px-3 text-sm uppercase focus:border-neutral-900 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void apply(code)}
            disabled={checking}
            className="min-h-[40px] rounded-lg border border-neutral-300 px-3 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50"
          >
            {checking ? "Đang kiểm tra…" : "Áp dụng"}
          </button>
        </div>
      )}

      {suggestions.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {suggestions.map((promo) => (
            <li key={promo.code}>
              <button
                type="button"
                onClick={() => void apply(promo.code)}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-dashed border-amber-300 bg-amber-50/60 px-3 py-2 text-left text-xs text-amber-900 hover:bg-amber-100"
              >
                <span>
                  <span className="font-mono font-semibold">{promo.code}</span> · {promo.label}
                </span>
                {promo.ends_at ? (
                  <span className="flex items-center gap-1 text-[11px] text-amber-700">
                    <Timer className="h-3 w-3" aria-hidden="true" />
                    {promo.ends_at}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {message ? <p className="mt-2 text-[11px] text-neutral-600">{message}</p> : null}
    </div>
  );
}
