"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Clock, Search } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { KomaImage } from "@/components/KomaImage";
import { formatVnd } from "@/lib/format";

type SearchResponse = components["schemas"]["SearchResponse"];

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB keeps multipart safely under Vercel 4.5 MB & Render 5 MB
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface AiSearchPanelProps {
  categorySlug?: string;
  limit?: number;
}

/**
 * Reusable Storefront M1 Semantic + Visual Search widget (SV1 drop-in for SV2/SV3).
 */
export function AiSearchPanel({ categorySlug, limit = 8 }: AiSearchPanelProps) {
  const [query, setQuery] = useState("");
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

  async function handleSemanticSearch(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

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
      setErrorMsg("Không thể kết nối dịch vụ tìm kiếm AI.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVisualFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMsg("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP (415).");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg("Ảnh vượt quá giới hạn 4 MB (413). Vui lòng chọn ảnh nhẹ hơn.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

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
        setErrorMsg("Ảnh vượt quá dung lượng tối đa cho phép (413).");
        return;
      }
      if (resp.status === 415) {
        setErrorMsg("Định dạng file không hợp lệ sau khi kiểm tra magic bytes (415).");
        return;
      }
      if (resp.status === 503) {
        const retryHeader = Number(resp.headers.get("retry-after") || "30");
        const sec = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 30;
        setRetryCountdown(sec);
        setErrorMsg(`Dịch vụ tìm kiếm ảnh đang khởi động (503). Vui lòng thử lại sau ${sec}s.`);
        return;
      }
      if (!resp.ok) {
        setErrorMsg(`Tìm kiếm bằng hình ảnh thất bại (${resp.status}).`);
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

  return (
    <div className="space-y-4">
      <form onSubmit={handleSemanticSearch} className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo phong cách, chất liệu (VD: áo khoác denim form rộng)..."
            className="w-full rounded-xl border border-zinc-300 bg-white py-2.5 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-900"
        >
          {loading ? "Đang tìm..." : "Tìm AI"}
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
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 px-3.5 py-2.5 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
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
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {errorMsg}
        </p>
      )}

      {result && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Tìm thấy {result.items.length} sản phẩm phù hợp</span>
            {result.degraded && (
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {result.search_mode === "lexical_fallback"
                  ? "Chế độ tìm kiếm từ khóa dự phòng"
                  : "Gợi ý xu hướng dự phòng"}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {result.items.map((hit) => (
              <Link
                key={hit.product_id}
                href={`/products/${hit.slug}`}
                className="group block overflow-hidden rounded-xl border border-zinc-200 bg-white transition hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <KomaImage
                  src={hit.thumbnail_url ?? ""}
                  alt={hit.name}
                  containerClassName="rounded-t-xl"
                  className="transition duration-300 group-hover:scale-105"
                />
                <div className="p-2.5">
                  <p className="line-clamp-2 text-xs font-medium">{hit.name}</p>
                  <div className="mt-1.5 flex items-center justify-between text-xs">
                    <span className="font-semibold">{formatVnd(hit.price_vnd)}</span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {(hit.similarity * 100).toFixed(0)}%
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
