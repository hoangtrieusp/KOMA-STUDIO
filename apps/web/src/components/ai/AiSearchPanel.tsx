"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Clock, Search, X } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { KomaImage } from "@/components/KomaImage";
import { formatVnd } from "@/lib/format";

type SearchResponse = components["schemas"]["SearchResponse"];

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB keeps multipart safely under Vercel 4.5 MB & Render 5 MB
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const RECOVERY_SUGGESTIONS = [
  "Áo khoác nam",
  "Áo blazer",
  "Áo hoodie",
  "Áo thun tối giản",
  "Quần dài",
  "Đầm nữ",
] as const;

type InferredGender = "male" | "female" | null;

function detectQueryGender(q: string): InferredGender {
  const hasMale = /\b(nam|cho nam|men|man|male|phái mạnh)\b/i.test(q);
  const hasFemale = /\b(nữ|cho nữ|women|woman|female|phái đẹp)\b/i.test(q);
  if (hasMale && !hasFemale) return "male";
  if (hasFemale && !hasMale) return "female";
  return null;
}

function stripGenderToken(q: string): string {
  return q
    .replace(/\b(cho nam|cho nữ|nam|nữ|men|man|male|women|woman|female)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface AiSearchPanelProps {
  categorySlug?: string;
  limit?: number;
}

/**
 * Reusable Storefront M1 Semantic + Visual Search widget.
 * Hides raw CLIP cosine % (uncalibrated due to modality gap), surfaces active
 * inferred gender filter chips, and provides Baymard Zero-Result Recovery.
 */
export function AiSearchPanel({ categorySlug, limit = 8 }: AiSearchPanelProps) {
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [lastKind, setLastKind] = useState<"semantic" | "visual" | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCountdown]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  async function executeSemanticSearch(rawQuery: string) {
    const cleaned = rawQuery.trim();
    if (!cleaned) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setQuery(cleaned);
    setLastQuery(cleaned);
    setLastKind("semantic");
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error, response } = await browserApi.POST("/api/v1/ai/semantic-search", {
        body: { query: cleaned, limit, category_slug: categorySlug ?? null },
        signal: controller.signal,
      });
      if (error || !data) {
        setErrorMsg(`Tìm kiếm ngữ nghĩa thất bại (${response.status}).`);
        return;
      }
      setResult(data);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setErrorMsg("Không thể kết nối dịch vụ tìm kiếm.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSemanticSearch(e: React.FormEvent) {
    e.preventDefault();
    await executeSemanticSearch(query);
  }

  async function handleVisualFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMsg("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg("Ảnh vượt quá giới hạn 4 MB. Vui lòng chọn ảnh nhẹ hơn.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLastKind("visual");
    setLastQuery(file.name);
    setLoading(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const bffBase = (process.env.NEXT_PUBLIC_BFF_BASE_URL || "/api/backend").replace(/\/+$/, "");
      const qs = new URLSearchParams({ limit: String(limit), allow_fallback: "false" });
      if (categorySlug) qs.set("category_slug", categorySlug);

      const resp = await fetch(`${bffBase}/api/v1/ai/visual-search?${qs.toString()}`, {
        method: "POST",
        body: formData,
        credentials: "include",
        signal: controller.signal,
      });

      if (resp.status === 413) {
        setErrorMsg("Ảnh vượt quá dung lượng tối đa cho phép.");
        return;
      }
      if (resp.status === 415) {
        setErrorMsg("Định dạng tệp ảnh không hợp lệ.");
        return;
      }
      if (resp.status === 503) {
        const retryHeader = Number(resp.headers.get("retry-after") || "30");
        const sec = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 30;
        setRetryCountdown(sec);
        setErrorMsg(`Dịch vụ tìm kiếm ảnh đang khởi động. Vui lòng thử lại sau ${sec}s.`);
        return;
      }
      if (!resp.ok) {
        setErrorMsg("Chưa thể tìm kiếm bằng hình ảnh lúc này.");
        return;
      }

      const payload = (await resp.json()) as SearchResponse;
      setResult(payload);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setErrorMsg("Lỗi kết nối khi tải ảnh tìm kiếm.");
    } finally {
      setLoading(false);
    }
  }

  const inferredGender: InferredGender =
    lastKind === "semantic" ? detectQueryGender(lastQuery) : null;

  return (
    <div className="space-y-4">
      <form onSubmit={handleSemanticSearch} className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo phong cách, chất liệu (VD: áo khoác denim form rộng)..."
            aria-label="Tìm kiếm sản phẩm theo mô tả"
            className="min-h-[44px] w-full rounded-xl border border-neutral-300 bg-white py-2.5 pr-3 pl-9 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="min-h-[44px] rounded-xl bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
        >
          {loading ? "Đang tìm..." : "Tìm kiếm"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleVisualFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={loading || retryCountdown > 0}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 disabled:opacity-50"
        >
          {retryCountdown > 0 ? (
            <>
              <Clock className="h-3.5 w-3.5" />
              Thử lại ({retryCountdown}s)
            </>
          ) : (
            <>
              <Camera className="h-3.5 w-3.5" />
              Tìm bằng ảnh
            </>
          )}
        </button>
      </form>

      {errorMsg && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {errorMsg}
        </p>
      )}

      {result && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                {result.items.length > 0
                  ? `Tìm thấy ${result.items.length} sản phẩm phù hợp`
                  : `Không tìm thấy sản phẩm khớp với "${lastQuery}"`}
              </span>
              {inferredGender && (
                <button
                  type="button"
                  onClick={() => {
                    const relaxed = stripGenderToken(lastQuery);
                    if (relaxed) void executeSemanticSearch(relaxed);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-neutral-300 bg-neutral-50 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
                  title="Bỏ lọc giới tính để xem toàn bộ danh mục"
                >
                  <span>
                    Giới tính: {inferredGender === "male" ? "Nam · Unisex" : "Nữ · Unisex"}
                  </span>
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            {result.degraded && (
              <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] text-neutral-600">
                {result.search_mode === "lexical_fallback"
                  ? "Chế độ tìm kiếm từ khóa dự phòng"
                  : "Gợi ý xu hướng dự phòng"}
              </span>
            )}
          </div>

          {result.items.length === 0 ? (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-5 text-center">
              <p className="text-sm font-medium text-neutral-900">
                Chưa có sản phẩm phù hợp cho &ldquo;{lastQuery}&rdquo;
              </p>
              <p className="mt-1 text-xs text-neutral-600">
                Thử nới rộng từ khóa hoặc chọn nhanh một nhóm sản phẩm nổi bật bên dưới:
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {RECOVERY_SUGGESTIONS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => void executeSemanticSearch(term)}
                    className="min-h-[36px] rounded-full border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800 hover:border-neutral-900 hover:bg-neutral-900 hover:text-white"
                  >
                    {term}
                  </button>
                ))}
              </div>
              <div className="mt-4">
                <Link
                  href="/products"
                  className="inline-flex min-h-[40px] items-center rounded-xl bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-700"
                >
                  Xem toàn bộ sản phẩm KOMA
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {result.items.map((hit, idx) => (
                <Link
                  key={hit.product_id}
                  href={`/products/${hit.slug}`}
                  className="group block overflow-hidden rounded-xl border border-neutral-200 bg-white transition hover:border-neutral-400"
                >
                  <KomaImage
                    src={hit.thumbnail_url ?? ""}
                    alt={hit.name}
                    containerClassName="rounded-t-xl"
                    className="transition duration-300 group-hover:scale-105"
                  />
                  <div className="p-2.5">
                    <p className="line-clamp-2 text-xs font-medium text-neutral-900">{hit.name}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold tabular-nums">
                        {formatVnd(hit.price_vnd)}
                      </span>
                      {lastKind === "visual" && idx < 4 && (
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                          {idx < 2 ? "Gợi ý sát nhất" : "Phù hợp"}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-neutral-500">
            Tiêu chí xếp hạng: Kết quả được sắp xếp theo mức độ tương đồng mô tả/hình ảnh kết hợp
            lọc giới tính phù hợp, không có vị trí quảng cáo trả phí.
          </p>
        </div>
      )}
    </div>
  );
}
