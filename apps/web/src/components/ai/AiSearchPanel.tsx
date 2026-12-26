"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Clock, RefreshCw, Search, X } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { KomaImage } from "@/components/KomaImage";
import { formatVnd } from "@/lib/format";

type SearchResponse = components["schemas"]["SearchResponse"];

const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 3.8 * 1024 * 1024; // Safest margin under Vercel Hobby 4.5 MB body cap
const TARGET_COMPRESSED_BYTES = 250 * 1024;
const MAX_IMAGE_DIM = 1024;
const WARMUP_COOLDOWN_MS = 60_000;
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
type VisualStatus = "idle" | "compressing" | "searching" | "warming_up" | "success" | "error";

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

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mime, quality));
}

async function compressImageForVisualSearch(file: File): Promise<File> {
  if (file.size <= TARGET_COMPRESSED_BYTES && file.type === "image/webp") {
    return file;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const qualities = [0.82, 0.72, 0.62];
    for (const quality of qualities) {
      const webpBlob = await canvasToBlob(canvas, "image/webp", quality);
      if (webpBlob && webpBlob.type === "image/webp") {
        if (webpBlob.size <= TARGET_COMPRESSED_BYTES || quality === qualities[qualities.length - 1]) {
          const baseName = file.name.replace(/\.[^.]+$/, "") || "query";
          return new File([webpBlob], `${baseName}.webp`, { type: "image/webp" });
        }
      } else {
        const jpegBlob = await canvasToBlob(canvas, "image/jpeg", quality);
        if (jpegBlob && (jpegBlob.size <= TARGET_COMPRESSED_BYTES || quality === qualities[qualities.length - 1])) {
          const baseName = file.name.replace(/\.[^.]+$/, "") || "query";
          return new File([jpegBlob], `${baseName}.jpg`, { type: "image/jpeg" });
        }
      }
    }
    return file;
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

export interface AiSearchPanelProps {
  categorySlug?: string;
  limit?: number;
}

/**
 * Reusable Storefront M1 Semantic + Visual Search widget.
 * Uses a single wall-clock countdown (retryAtMs) for visual warm-up 503s,
 * dims/labels stale results instead of mixing them with warnings, compresses
 * images client-side (< 250 KB target), and supports 1-click retry.
 */
export function AiSearchPanel({ categorySlug, limit = 8 }: AiSearchPanelProps) {
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [lastKind, setLastKind] = useState<"semantic" | "visual" | null>(null);
  const [loading, setLoading] = useState(false);
  const [visualStatus, setVisualStatus] = useState<VisualStatus>("idle");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [isResultStale, setIsResultStale] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string | null>(null);
  const [retryAtMs, setRetryAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingVisualFileRef = useRef<File | null>(null);
  const lastWarmupAtRef = useRef<number>(0);

  const remainingSec = retryAtMs === null ? 0 : Math.max(0, Math.ceil((retryAtMs - nowMs) / 1000));

  useEffect(() => {
    if (retryAtMs === null) return;
    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= retryAtMs) {
        setRetryAtMs(null);
      }
    };
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [retryAtMs]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  function triggerVisualWarmup() {
    const now = Date.now();
    if (now - lastWarmupAtRef.current < WARMUP_COOLDOWN_MS) return;
    lastWarmupAtRef.current = now;
    const bffBase = (process.env.NEXT_PUBLIC_BFF_BASE_URL || "/api/backend").replace(/\/+$/, "");
    void fetch(`${bffBase}/health/visual`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    }).catch(() => {
      // Best-effort background warm-up; ignore network errors silently
    });
  }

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
    setVisualStatus("idle");
    setErrorMsg(null);
    setRetryAtMs(null);
    setIsResultStale(false);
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

  async function runVisualSearchWithFile(uploadFile: File) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLastKind("visual");
    setLastQuery(uploadFile.name);
    setPendingFileName(uploadFile.name);
    pendingVisualFileRef.current = uploadFile;
    setLoading(true);
    setVisualStatus("searching");
    setErrorMsg(null);
    setRetryAtMs(null);
    setIsResultStale((prev) => prev || result !== null);

    try {
      const formData = new FormData();
      formData.append("file", uploadFile);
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
        setVisualStatus("error");
        setErrorMsg("Ảnh vượt quá dung lượng tối đa cho phép.");
        return;
      }
      if (resp.status === 415) {
        setVisualStatus("error");
        setErrorMsg("Định dạng tệp ảnh không hợp lệ.");
        return;
      }
      if (resp.status === 503) {
        const retryHeader = Number(resp.headers.get("retry-after") || "30");
        const sec = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 30;
        const now = Date.now();
        setNowMs(now);
        setRetryAtMs(now + sec * 1000);
        setVisualStatus("warming_up");
        setIsResultStale(result !== null);
        return;
      }
      if (!resp.ok) {
        setVisualStatus("error");
        setErrorMsg("Chưa thể tìm kiếm bằng hình ảnh lúc này.");
        return;
      }

      const payload = (await resp.json()) as SearchResponse;
      setResult(payload);
      setIsResultStale(false);
      setVisualStatus("success");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setVisualStatus("error");
      setErrorMsg("Lỗi kết nối khi tải ảnh tìm kiếm.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVisualFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setVisualStatus("error");
      setErrorMsg("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.");
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setVisualStatus("error");
      setErrorMsg("Ảnh gốc quá lớn (tối đa 12 MB). Vui lòng chọn ảnh nhẹ hơn.");
      return;
    }

    setVisualStatus("compressing");
    setErrorMsg(null);
    const compressed = await compressImageForVisualSearch(file);
    if (compressed.size > MAX_UPLOAD_BYTES) {
      setVisualStatus("error");
      setErrorMsg("Ảnh sau nén vẫn vượt quá 3.8 MB. Vui lòng chọn ảnh nhẹ hơn.");
      return;
    }

    await runVisualSearchWithFile(compressed);
  }

  async function handleRetryPendingVisual() {
    const file = pendingVisualFileRef.current;
    if (!file || remainingSec > 0 || loading) return;
    await runVisualSearchWithFile(file);
  }

  const inferredGender: InferredGender =
    lastKind === "semantic" ? detectQueryGender(lastQuery) : null;

  const isVisualBusy = loading && (visualStatus === "compressing" || visualStatus === "searching");
  const showWarmupBanner = visualStatus === "warming_up";

  return (
    <div className="space-y-3">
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
          {loading && !isVisualBusy ? "Đang tìm..." : "Tìm kiếm"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleVisualFileChange}
          className="hidden"
        />
        {showWarmupBanner && pendingFileName ? (
          <button
            type="button"
            disabled={loading || remainingSec > 0}
            onClick={() => void handleRetryPendingVisual()}
            onMouseEnter={triggerVisualWarmup}
            onFocus={triggerVisualWarmup}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 disabled:opacity-50"
          >
            {remainingSec > 0 ? (
              <>
                <Clock className="h-3.5 w-3.5" />
                Thử lại ({remainingSec}s)
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                Thử lại ảnh vừa chọn
              </>
            )}
          </button>
        ) : (
          <button
            type="button"
            disabled={loading || remainingSec > 0}
            onMouseEnter={triggerVisualWarmup}
            onFocus={triggerVisualWarmup}
            onClick={() => {
              triggerVisualWarmup();
              fileInputRef.current?.click();
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 disabled:opacity-50"
          >
            {visualStatus === "compressing" ? (
              <>
                <Clock className="h-3.5 w-3.5" />
                Đang tối ưu ảnh...
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5" />
                Tìm bằng ảnh
              </>
            )}
          </button>
        )}
      </form>

      <p className="text-[11px] leading-relaxed text-neutral-500">
        Ảnh tải lên chỉ dùng tạm để tìm sản phẩm tương đồng (xử lý tự động qua AI theo NĐ
        356/2025/NĐ-CP), không lưu trữ hồ sơ cá nhân.
      </p>

      {showWarmupBanner && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          <span>
            {remainingSec > 0
              ? `Dịch vụ tìm kiếm ảnh đang khởi động. Vui lòng thử lại sau ${remainingSec}s.`
              : "Dịch vụ đã sẵn sàng thử lại. Bấm để chạy lại ảnh vừa chọn."}
          </span>
          <button
            type="button"
            onClick={() => {
              triggerVisualWarmup();
              fileInputRef.current?.click();
            }}
            className="text-[11px] font-medium text-amber-900 underline underline-offset-2 hover:text-amber-700"
          >
            Chọn ảnh khác
          </button>
        </div>
      )}

      {errorMsg && !showWarmupBanner && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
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
                  : lastKind === "visual"
                    ? "Không tìm thấy sản phẩm thời trang phù hợp với ảnh vừa tải lên"
                    : `Không tìm thấy sản phẩm khớp với "${lastQuery}"`}
              </span>
              {isResultStale && (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                  Kết quả từ lần tìm trước
                </span>
              )}
              {inferredGender && !isResultStale && (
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
            {result.degraded && !isResultStale && (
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
                {lastKind === "visual"
                  ? "Ảnh này chưa khớp với sản phẩm nào trong bộ sưu tập KOMA"
                  : `Chưa có sản phẩm phù hợp cho "${lastQuery}"`}
              </p>
              <p className="mt-1 text-xs text-neutral-600">
                {lastKind === "visual"
                  ? "Hãy tải ảnh chụp rõ trang phục hoặc phụ kiện thời trang, hoặc chọn nhanh một nhóm sản phẩm nổi bật bên dưới:"
                  : "Thử nới rộng từ khóa hoặc chọn nhanh một nhóm sản phẩm nổi bật bên dưới:"}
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
            <div
              className={`grid grid-cols-2 gap-4 transition-opacity sm:grid-cols-4 ${
                isResultStale ? "opacity-50" : "opacity-100"
              }`}
            >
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
                      {lastKind === "visual" && !isResultStale && idx < 4 && (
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
