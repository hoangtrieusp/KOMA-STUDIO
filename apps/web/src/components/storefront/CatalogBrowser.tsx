"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { KomaImage } from "@/components/KomaImage";
import { formatVnd } from "@/lib/format";
import { trackGa4RecommendedEvent } from "@/lib/tracking";

interface CategoryItem {
  id: string;
  slug: string;
  name: string;
  product_count: number;
}

interface ProductItem {
  id: string;
  slug: string;
  name: string;
  category_slug?: string | null;
  category_name?: string | null;
  image_key?: string | null;
  list_price_from_vnd: number;
  price_from_vnd: number;
  colors: string[];
  sizes: string[];
}

interface ProductListPayload {
  items: ProductItem[];
  total: number;
  page: number;
  page_size: number;
}

const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
const COLORS = ["Đen", "Trắng", "Xám", "Be", "Xanh Navy", "Nâu"] as const;
const SORT_OPTIONS = [
  { value: "newest", label: "Mới nhất" },
  { value: "best_selling", label: "Bán chạy nhất" },
  { value: "rating_desc", label: "Đánh giá cao" },
  { value: "price_asc", label: "Giá thấp đến cao" },
  { value: "price_desc", label: "Giá cao đến thấp" },
] as const;

const PRICE_PRESETS = [
  { id: "under300", label: "Dưới 300k", min: "", max: "300000" },
  { id: "300to500", label: "300k – 500k", min: "300000", max: "500000" },
  { id: "over500", label: "Trên 500k", min: "500000", max: "" },
] as const;

function parsePositiveInt(raw: string | null): string {
  if (!raw) return "";
  const cleaned = raw.replace(/[^0-9]/g, "");
  return cleaned ? String(Number(cleaned)) : "";
}

function parseCsvParam(raw: string | null): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

function toggleListValue(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function CatalogBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() =>
    parseCsvParam(searchParams.get("category")),
  );
  const [selectedSizes, setSelectedSizes] = useState<string[]>(() =>
    parseCsvParam(searchParams.get("size")),
  );
  const [selectedColors, setSelectedColors] = useState<string[]>(() =>
    parseCsvParam(searchParams.get("color")),
  );
  const [sort, setSort] = useState<string>(() => {
    const raw = searchParams.get("sort");
    return raw === "price_asc" ||
      raw === "price_desc" ||
      raw === "best_selling" ||
      raw === "rating_desc"
      ? raw
      : "newest";
  });
  const [searchInput, setSearchInput] = useState<string>(() => searchParams.get("q") ?? "");
  const [appliedQuery, setAppliedQuery] = useState<string>(() => searchParams.get("q") ?? "");
  const [minPriceInput, setMinPriceInput] = useState<string>(() =>
    parsePositiveInt(searchParams.get("min_price_vnd")),
  );
  const [maxPriceInput, setMaxPriceInput] = useState<string>(() =>
    parsePositiveInt(searchParams.get("max_price_vnd")),
  );
  const [appliedMinPrice, setAppliedMinPrice] = useState<string>(() =>
    parsePositiveInt(searchParams.get("min_price_vnd")),
  );
  const [appliedMaxPrice, setAppliedMaxPrice] = useState<string>(() =>
    parsePositiveInt(searchParams.get("max_price_vnd")),
  );
  const [page, setPage] = useState<number>(() => {
    const raw = Number(searchParams.get("page") ?? "1");
    return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
  });

  const [data, setData] = useState<ProductListPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/backend/api/v1/catalog/categories", {
      credentials: "include",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((list: CategoryItem[]) => {
        if (!controller.signal.aborted && Array.isArray(list)) {
          setCategories(list);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (appliedQuery) qs.set("q", appliedQuery);
    if (selectedCategories.length > 0) qs.set("category", selectedCategories.join(","));
    if (selectedSizes.length > 0) qs.set("size", selectedSizes.join(","));
    if (selectedColors.length > 0) qs.set("color", selectedColors.join(","));
    if (appliedMinPrice) qs.set("min_price_vnd", appliedMinPrice);
    if (appliedMaxPrice) qs.set("max_price_vnd", appliedMaxPrice);
    if (sort !== "newest") qs.set("sort", sort);
    if (page > 1) qs.set("page", String(page));
    const nextSearch = qs.toString();
    const nextUrl = nextSearch ? `${pathname}?${nextSearch}` : pathname;
    router.replace(nextUrl, { scroll: false });
  }, [
    appliedQuery,
    selectedCategories,
    selectedSizes,
    selectedColors,
    appliedMinPrice,
    appliedMaxPrice,
    sort,
    page,
    pathname,
    router,
  ]);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({
      sort,
      page: String(page),
      page_size: "12",
    });
    if (appliedQuery) qs.set("q", appliedQuery);
    if (selectedCategories.length > 0) qs.set("category", selectedCategories.join(","));
    if (selectedSizes.length > 0) qs.set("size", selectedSizes.join(","));
    if (selectedColors.length > 0) qs.set("color", selectedColors.join(","));
    if (appliedMinPrice) qs.set("min_price_vnd", appliedMinPrice);
    if (appliedMaxPrice) qs.set("max_price_vnd", appliedMaxPrice);

    try {
      const res = await fetch(`/api/backend/api/v1/catalog/products?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Không thể tải danh sách sản phẩm lúc này.");
        return;
      }
      const payload = (await res.json()) as ProductListPayload;
      setData(payload);
      if (appliedQuery.trim()) {
        trackGa4RecommendedEvent({
          event_name: "search",
          search_term: appliedQuery.trim(),
        });
      }
      if (Array.isArray(payload.items) && payload.items.length > 0) {
        trackGa4RecommendedEvent({
          event_name: "view_item_list",
          item_list_id: selectedCategories.length > 0 ? selectedCategories.join(",") : "catalog_all",
          item_list_name:
            selectedCategories.length > 0
              ? `Danh mục: ${selectedCategories.join(", ")}`
              : "Bộ sưu tập KOMA STUDIO",
          items: payload.items.map((item) => ({
            item_id: item.id,
            item_name: item.name,
            ...(item.category_name ? { item_category: item.category_name } : {}),
            price: item.price_from_vnd,
            quantity: 1,
          })),
        });
      }
    } catch {
      setError("Không thể kết nối máy chủ danh mục.");
    } finally {
      setLoading(false);
    }
  }, [
    appliedQuery,
    selectedCategories,
    selectedSizes,
    selectedColors,
    appliedMinPrice,
    appliedMaxPrice,
    sort,
    page,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadProducts(), 0);
    return () => window.clearTimeout(timer);
  }, [loadProducts]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const activeFilterCount =
    selectedCategories.length +
    selectedSizes.length +
    selectedColors.length +
    (appliedQuery ? 1 : 0) +
    (appliedMinPrice || appliedMaxPrice ? 1 : 0);

  function clearAllFilters() {
    setSelectedCategories([]);
    setSelectedSizes([]);
    setSelectedColors([]);
    setSearchInput("");
    setAppliedQuery("");
    setMinPriceInput("");
    setMaxPriceInput("");
    setAppliedMinPrice("");
    setAppliedMaxPrice("");
    setPage(1);
  }

  return (
    <section aria-label="Danh sách sản phẩm" className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setSelectedCategories([]);
            setPage(1);
          }}
          aria-pressed={selectedCategories.length === 0}
          className={`min-h-[38px] rounded-full border px-3.5 text-xs font-medium transition-colors ${
            selectedCategories.length === 0
              ? "border-neutral-900 bg-neutral-900 text-white"
              : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
          }`}
        >
          Tất cả
        </button>
        {categories.map((cat) => {
          const active = selectedCategories.includes(cat.slug);
          return (
            <button
              key={cat.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setSelectedCategories((prev) => toggleListValue(prev, cat.slug));
                setPage(1);
              }}
              className={`min-h-[38px] rounded-full border px-3.5 text-xs font-medium transition-colors ${
                active
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
              }`}
            >
              {cat.name}
              {cat.product_count > 0 ? (
                <span className="ml-1 opacity-70 tabular-nums">({cat.product_count})</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(searchInput.trim());
            setPage(1);
          }}
          className="flex min-w-[220px] flex-1 items-center gap-2"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm tên sản phẩm, mã SPU…"
              className="min-h-[40px] w-full rounded-lg border border-neutral-200 bg-neutral-50/50 pr-3 pl-9 text-sm focus:border-neutral-900 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-neutral-900 px-3.5 text-xs font-medium text-white hover:bg-neutral-700"
          >
            Lọc
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <SlidersHorizontal className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
            {SIZES.map((sz) => {
              const active = selectedSizes.includes(sz);
              return (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    setSelectedSizes((prev) => toggleListValue(prev, sz));
                    setPage(1);
                  }}
                  aria-pressed={active}
                  className={`h-8 min-w-[34px] rounded-md border px-2 text-xs font-medium transition-colors ${
                    active
                      ? "border-neutral-900 bg-neutral-900 text-white"
                      : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
                  }`}
                >
                  {sz}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Sắp xếp sản phẩm"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-800"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-neutral-500">Màu sắc:</span>
            {COLORS.map((color) => {
              const active = selectedColors.includes(color);
              return (
                <button
                  key={color}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedColors((prev) => toggleListValue(prev, color));
                    setPage(1);
                  }}
                  className={`min-h-[32px] rounded-full border px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-neutral-900 bg-neutral-900 text-white"
                      : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
                  }`}
                >
                  {color}
                </button>
              );
            })}
          </div>
          {activeFilterCount > 0 ? (
            <button
              type="button"
              onClick={clearAllFilters}
              className="min-h-[32px] rounded-lg px-2.5 text-xs font-medium text-neutral-600 underline hover:text-neutral-950"
            >
              Xoá bộ lọc ({activeFilterCount})
            </button>
          ) : null}
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-neutral-500">Khoảng giá:</span>
            {PRICE_PRESETS.map((preset) => {
              const active = appliedMinPrice === preset.min && appliedMaxPrice === preset.max;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (active) {
                      setMinPriceInput("");
                      setMaxPriceInput("");
                      setAppliedMinPrice("");
                      setAppliedMaxPrice("");
                    } else {
                      setMinPriceInput(preset.min);
                      setMaxPriceInput(preset.max);
                      setAppliedMinPrice(preset.min);
                      setAppliedMaxPrice(preset.max);
                    }
                    setPage(1);
                  }}
                  className={`min-h-[34px] rounded-full border px-3 text-xs font-medium transition-colors ${
                    active
                      ? "border-neutral-900 bg-neutral-900 text-white"
                      : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanMin = parsePositiveInt(minPriceInput);
              const cleanMax = parsePositiveInt(maxPriceInput);
              setMinPriceInput(cleanMin);
              setMaxPriceInput(cleanMax);
              setAppliedMinPrice(cleanMin);
              setAppliedMaxPrice(cleanMax);
              setPage(1);
            }}
            className="flex flex-wrap items-center gap-1.5"
          >
            <input
              type="number"
              min={0}
              step={10000}
              inputMode="numeric"
              aria-label="Giá tối thiểu (VND)"
              value={minPriceInput}
              onChange={(e) => setMinPriceInput(e.target.value)}
              placeholder="Từ (₫)"
              className="min-h-[34px] w-28 rounded-lg border border-neutral-200 bg-neutral-50/50 px-2.5 text-xs tabular-nums focus:border-neutral-900 focus:bg-white focus:outline-none"
            />
            <span className="text-xs text-neutral-400">–</span>
            <input
              type="number"
              min={0}
              step={10000}
              inputMode="numeric"
              aria-label="Giá tối đa (VND)"
              value={maxPriceInput}
              onChange={(e) => setMaxPriceInput(e.target.value)}
              placeholder="Đến (₫)"
              className="min-h-[34px] w-28 rounded-lg border border-neutral-200 bg-neutral-50/50 px-2.5 text-xs tabular-nums focus:border-neutral-900 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[34px] rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-100"
            >
              Áp dụng giá
            </button>
            {appliedMinPrice || appliedMaxPrice ? (
              <button
                type="button"
                onClick={() => {
                  setMinPriceInput("");
                  setMaxPriceInput("");
                  setAppliedMinPrice("");
                  setAppliedMaxPrice("");
                  setPage(1);
                }}
                className="min-h-[34px] rounded-lg px-2 text-xs text-neutral-500 underline hover:text-neutral-900"
              >
                Xoá giá
              </button>
            ) : null}
          </form>
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void loadProducts()}
            className="mt-2 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-600"
          >
            Thử lại
          </button>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="aspect-[3/4] animate-pulse rounded-xl bg-neutral-100" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-neutral-100" />
              <div className="h-4 w-1/3 animate-pulse rounded bg-neutral-100" />
            </div>
          ))}
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center">
          <p className="text-sm text-neutral-600">Không tìm thấy sản phẩm khớp bộ lọc hiện tại.</p>
          <button
            type="button"
            onClick={clearAllFilters}
            className="mt-3 min-h-[40px] rounded-lg border border-neutral-300 px-4 text-xs font-medium hover:bg-neutral-100"
          >
            Xoá bộ lọc
          </button>
        </div>
      ) : (
        <>
          <p className="text-xs text-neutral-500">
            Hiển thị <span className="font-medium text-neutral-800 tabular-nums">{data.items.length}</span>{" "}
            / <span className="tabular-nums">{data.total}</span> sản phẩm
          </p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {data.items.map((item) => {
              const hasDiscount = item.list_price_from_vnd > item.price_from_vnd;
              return (
                <Link
                  key={item.id}
                  href={`/products/${item.slug}`}
                  className="group flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white transition hover:border-neutral-400"
                >
                  <KomaImage
                    src={item.image_key ?? ""}
                    alt={item.name}
                    containerClassName="rounded-t-xl"
                    className="transition duration-300 group-hover:scale-105"
                  />
                  <div className="flex flex-1 flex-col p-3">
                    <p className="text-[11px] text-neutral-500">
                      {item.category_name ?? "KOMA STUDIO"}
                    </p>
                    <h2 className="mt-0.5 line-clamp-2 text-sm font-medium text-neutral-900">
                      {item.name}
                    </h2>
                    <div className="mt-auto flex items-baseline gap-2 pt-2">
                      <span className="text-sm font-semibold text-neutral-900 tabular-nums">
                        {formatVnd(item.price_from_vnd)}
                      </span>
                      {hasDiscount ? (
                        <span className="text-xs text-neutral-400 line-through tabular-nums">
                          {formatVnd(item.list_price_from_vnd)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-center gap-2 pt-4">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium hover:bg-neutral-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Trước
              </button>
              <span className="px-2 text-xs text-neutral-600 tabular-nums">
                Trang {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium hover:bg-neutral-100 disabled:opacity-40"
              >
                Sau
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </>
      )}

      <p className="border-t border-neutral-100 pt-3 text-[11px] leading-relaxed text-neutral-500">
        Tiêu chí xếp hạng (Luật TMĐT 122/2025/QH15): Danh sách sắp xếp trực tiếp theo lựa chọn của
        bạn (mới nhất, bán chạy, đánh giá cao hoặc giá) và không ưu tiên vị trí trả phí.
      </p>
    </section>
  );
}
