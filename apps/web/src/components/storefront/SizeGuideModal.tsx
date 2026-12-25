"use client";

import { useEffect, useState } from "react";
import { Ruler, X } from "lucide-react";

type SizeTab = "tops" | "bottoms" | "accessories";

function inferDefaultTab(categoryName?: string | null): SizeTab {
  const lower = (categoryName ?? "").toLowerCase();
  if (lower.includes("phụ kiện") || lower.includes("túi") || lower.includes("khăn")) {
    return "accessories";
  }
  if (lower.includes("quần") || lower.includes("váy") || lower.includes("chân váy")) {
    return "bottoms";
  }
  return "tops";
}

const TOPS_ROWS = [
  { size: "XS", height: "152 – 158", weight: "42 – 48", chest: "78 – 82", waist: "60 – 64" },
  { size: "S", height: "156 – 163", weight: "47 – 53", chest: "82 – 86", waist: "64 – 68" },
  { size: "M", height: "161 – 168", weight: "53 – 60", chest: "86 – 91", waist: "68 – 73" },
  { size: "L", height: "166 – 174", weight: "60 – 68", chest: "91 – 97", waist: "73 – 79" },
  { size: "XL", height: "172 – 180", weight: "68 – 76", chest: "97 – 103", waist: "79 – 85" },
  { size: "XXL", height: "176 – 185", weight: "76 – 85", chest: "103 – 109", waist: "85 – 92" },
];

const BOTTOMS_ROWS = [
  { size: "XS", waist: "60 – 64", hip: "84 – 88", length: "94 – 96" },
  { size: "S", waist: "64 – 68", hip: "88 – 92", length: "96 – 98" },
  { size: "M", waist: "68 – 73", hip: "92 – 97", length: "98 – 100" },
  { size: "L", waist: "73 – 79", hip: "97 – 103", length: "100 – 102" },
  { size: "XL", waist: "79 – 85", hip: "103 – 109", length: "102 – 104" },
  { size: "XXL", waist: "85 – 92", hip: "109 – 115", length: "104 – 106" },
];

export function SizeGuideModal({
  open,
  onClose,
  categoryName,
}: {
  open: boolean;
  onClose: () => void;
  categoryName?: string | null;
}) {
  const [tab, setTab] = useState<SizeTab>(() => inferDefaultTab(categoryName));

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="size-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6">
        <div className="flex items-center justify-between gap-4 border-b border-neutral-100 pb-3">
          <div className="flex items-center gap-2">
            <Ruler className="h-4 w-4 text-neutral-700" aria-hidden="true" />
            <h2 id="size-guide-title" className="text-base font-semibold">
              Bảng quy đổi kích cỡ KOMA STUDIO
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng kích cỡ"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Nhóm kích cỡ">
          {(
            [
              { id: "tops", label: "Áo & Áo khoác" },
              { id: "bottoms", label: "Quần & Chân váy" },
              { id: "accessories", label: "Phụ kiện (FREE)" },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`min-h-[40px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-neutral-900 text-white"
                    : "border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="mt-4 overflow-x-auto">
          {tab === "tops" ? (
            <table className="w-full min-w-[460px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                  <th className="px-3 py-2.5 font-semibold">Cỡ</th>
                  <th className="px-3 py-2.5 font-semibold">Chiều cao (cm)</th>
                  <th className="px-3 py-2.5 font-semibold">Cân nặng (kg)</th>
                  <th className="px-3 py-2.5 font-semibold">Vòng ngực (cm)</th>
                  <th className="px-3 py-2.5 font-semibold">Vòng eo (cm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {TOPS_ROWS.map((row) => (
                  <tr key={row.size} className="hover:bg-neutral-50/70">
                    <td className="px-3 py-2.5 font-semibold text-neutral-900">{row.size}</td>
                    <td className="px-3 py-2.5 text-neutral-700 tabular-nums">{row.height}</td>
                    <td className="px-3 py-2.5 text-neutral-700 tabular-nums">{row.weight}</td>
                    <td className="px-3 py-2.5 text-neutral-700 tabular-nums">{row.chest}</td>
                    <td className="px-3 py-2.5 text-neutral-700 tabular-nums">{row.waist}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : tab === "bottoms" ? (
            <table className="w-full min-w-[420px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                  <th className="px-3 py-2.5 font-semibold">Cỡ</th>
                  <th className="px-3 py-2.5 font-semibold">Vòng eo (cm)</th>
                  <th className="px-3 py-2.5 font-semibold">Vòng mông (cm)</th>
                  <th className="px-3 py-2.5 font-semibold">Dài quần (cm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {BOTTOMS_ROWS.map((row) => (
                  <tr key={row.size} className="hover:bg-neutral-50/70">
                    <td className="px-3 py-2.5 font-semibold text-neutral-900">{row.size}</td>
                    <td className="px-3 py-2.5 text-neutral-700 tabular-nums">{row.waist}</td>
                    <td className="px-3 py-2.5 text-neutral-700 tabular-nums">{row.hip}</td>
                    <td className="px-3 py-2.5 text-neutral-700 tabular-nums">{row.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-xs leading-relaxed text-neutral-700">
              <p className="font-semibold text-neutral-900">Phụ kiện chuẩn một kích cỡ (FREE)</p>
              <p className="mt-1.5">
                Khăn choàng, túi, mũ, băng đô và găng tay tại KOMA STUDIO được thiết kế theo thông
                số tiêu chuẩn, dễ phối nhiều vóc dáng. Chênh lệch đo thực tế ±1–2 cm tuỳ chất liệu.
              </p>
            </div>
          )}
        </div>

        <p className="mt-4 text-xs leading-relaxed text-neutral-500">
          Gợi ý chọn cỡ: Nếu số đo nằm giữa hai cỡ hoặc bạn thích phom rộng thoải mái, nên ưu tiên
          tăng 1 cỡ. Hỗ trợ đổi cỡ miễn phí trong vòng 14 ngày nếu còn nguyên tem mác.
        </p>
      </div>
    </div>
  );
}
