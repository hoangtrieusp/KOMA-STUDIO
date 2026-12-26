"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ruler, Sparkles, X } from "lucide-react";

type SizeTab = "tops" | "bottoms" | "accessories";
type FitPreference = "slim" | "regular" | "relaxed";

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL"] as const;

function recommendSize(heightCm: number, weightKg: number, fit: FitPreference): string {
  // Base index from weight (primary determinant for Vietnamese apparel) + height adjustment
  let idx = 0;
  if (weightKg < 47) idx = 0;
  else if (weightKg < 53) idx = 1;
  else if (weightKg < 60) idx = 2;
  else if (weightKg < 68) idx = 3;
  else if (weightKg < 76) idx = 4;
  else idx = 5;

  if (heightCm >= 176 && idx < 4) idx += 1;
  else if (heightCm >= 169 && idx < 2) idx += 1;
  else if (heightCm <= 156 && idx > 0) idx -= 1;

  if (fit === "relaxed" && idx < SIZE_ORDER.length - 1) idx += 1;
  if (fit === "slim" && idx > 0) idx -= 1;

  return SIZE_ORDER[idx];
}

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
  availableSizes,
  onSelectSize,
}: {
  open: boolean;
  onClose: () => void;
  categoryName?: string | null;
  availableSizes?: string[];
  onSelectSize?: (size: string) => void;
}) {
  const [tab, setTab] = useState<SizeTab>(() => inferDefaultTab(categoryName));
  const [heightCm, setHeightCm] = useState(168);
  const [weightKg, setWeightKg] = useState(60);
  const [fit, setFit] = useState<FitPreference>("regular");

  const suggestedSize = useMemo(
    () => recommendSize(heightCm, weightKg, fit),
    [heightCm, weightKg, fit],
  );
  const canApplySuggested =
    Boolean(onSelectSize) &&
    (!availableSizes || availableSizes.length === 0 || availableSizes.includes(suggestedSize));

  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const container = dialogRef.current;

    const getFocusable = (): HTMLElement[] => {
      if (!container) return [];
      return Array.from(
        container.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
    };

    const initialFocusable = getFocusable()[0];
    initialFocusable?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const items = getFocusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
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
      <div
        ref={dialogRef}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6"
      >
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

        {tab !== "accessories" ? (
          <section
            aria-label="Gợi ý kích cỡ theo chiều cao và cân nặng"
            className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50/80 p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 font-semibold text-neutral-900">
                <Sparkles className="h-3.5 w-3.5 text-neutral-700" aria-hidden="true" />
                Gợi ý kích cỡ nhanh
              </p>
              <span className="text-[11px] text-neutral-500">
                Ước tính theo số đo người Việt · Đổi cỡ miễn phí 14 ngày
              </span>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block text-[11px] font-medium text-neutral-700">
                Chiều cao: <strong className="tabular-nums text-neutral-900">{heightCm} cm</strong>
                <input
                  type="range"
                  min={145}
                  max={190}
                  value={heightCm}
                  onChange={(e) => setHeightCm(Number(e.target.value))}
                  className="mt-1.5 w-full accent-neutral-900"
                />
              </label>

              <label className="block text-[11px] font-medium text-neutral-700">
                Cân nặng: <strong className="tabular-nums text-neutral-900">{weightKg} kg</strong>
                <input
                  type="range"
                  min={38}
                  max={95}
                  value={weightKg}
                  onChange={(e) => setWeightKg(Number(e.target.value))}
                  className="mt-1.5 w-full accent-neutral-900"
                />
              </label>

              <div className="text-[11px] font-medium text-neutral-700">
                <span>Kiểu mặc mong muốn</span>
                <div className="mt-1.5 flex gap-1.5">
                  {(
                    [
                      { id: "slim", label: "Ôm gọn" },
                      { id: "regular", label: "Vừa vặn" },
                      { id: "relaxed", label: "Thoải mái" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFit(opt.id)}
                      className={`min-h-[32px] flex-1 rounded-md border px-2 text-[11px] font-medium transition ${
                        fit === opt.id
                          ? "border-neutral-900 bg-neutral-900 text-white"
                          : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-2.5">
              <p className="text-neutral-700">
                Kích cỡ phù hợp nhất:{" "}
                <strong className="rounded bg-neutral-900 px-2 py-0.5 text-white">
                  {suggestedSize}
                </strong>
              </p>
              {canApplySuggested && onSelectSize ? (
                <button
                  type="button"
                  onClick={() => {
                    onSelectSize(suggestedSize);
                    onClose();
                  }}
                  className="min-h-[34px] rounded-lg bg-neutral-900 px-3 text-xs font-medium text-white hover:bg-neutral-700"
                >
                  Chọn ngay cỡ {suggestedSize}
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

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
