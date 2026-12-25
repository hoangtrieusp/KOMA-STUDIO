"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { formatVnd } from "@/lib/format";
import { KomaImage } from "@/components/KomaImage";

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
}

interface VariantItem {
  id: string;
  sku: string;
  ean13: string;
  color: string;
  size: string;
  list_price_vnd: number;
  sale_price_vnd: number;
  unit_cost_vnd: number;
  is_active: boolean;
  available_stock: number;
}

interface ProductItem {
  id: string;
  spu_code: string;
  slug: string;
  name: string;
  description: string;
  category_id: string;
  category_name?: string | null;
  image_key?: string | null;
  is_active: boolean;
  variant_count: number;
  min_sale_price_vnd: number;
  max_sale_price_vnd: number;
  total_available_stock: number;
  variants: VariantItem[];
}

interface ProductListPayload {
  items: ProductItem[];
  total: number;
  total_pages: number;
  active_total: number;
  hidden_total: number;
  total_variants: number;
}

type StatusFilter = "ALL" | "ACTIVE" | "HIDDEN";

const STATUS_PILLS: Array<{ value: StatusFilter; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "ACTIVE", label: "Đang bán" },
  { value: "HIDDEN", label: "Đang ẩn" },
];

const INPUT_CLS =
  "min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 focus:border-stone-900 focus:outline-none";

function slugifyVi(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

function generateValidVnEan13(): string {
  // VN GS1 prefix 893 + 9 random digits + valid EAN-13 check digit
  let base = "893";
  for (let i = 0; i < 9; i++) {
    base += Math.floor(Math.random() * 10).toString();
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(base[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${base}${check}`;
}

function suggestSku(spu: string, color: string, size: string): string {
  const c = slugifyVi(color).replace(/-/g, "").toUpperCase().slice(0, 4) || "CLR";
  const s = size.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "M";
  return `${spu.trim().toUpperCase()}-${c}-${s}`;
}

function computeMarginPct(sale: number, cost: number): number | null {
  if (sale <= 0) return null;
  return Math.round(((sale - cost) / sale) * 1000) / 10;
}

function MarginBadge({ sale, cost }: { sale: number; cost: number }) {
  const pct = computeMarginPct(sale, cost);
  if (pct === null) return <span className="text-stone-400">—</span>;
  const cls =
    pct <= 0
      ? "border-rose-200 bg-rose-50 text-rose-800"
      : pct < 20
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-emerald-200 bg-emerald-50 text-emerald-800";
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${cls}`}
    >
      {pct <= 0 && <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />}
      {pct}%
    </span>
  );
}

function ProductThumb({ imageKey, alt }: { imageKey?: string | null; alt: string }) {
  if (!imageKey) {
    return (
      <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-100 text-stone-400">
        <Package className="h-5 w-5" aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className="w-12 shrink-0 overflow-hidden rounded-xl border border-stone-200">
      <KomaImage src={imageKey} alt={alt} sizes="64px" />
    </div>
  );
}

export function ProductsManager({ canEdit }: { canEdit: boolean }) {
  const searchParams = useSearchParams();
  const initialQ = (searchParams.get("q") ?? "").trim();

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [activeTotal, setActiveTotal] = useState(0);
  const [hiddenTotal, setHiddenTotal] = useState(0);
  const [totalVariants, setTotalVariants] = useState(0);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [searchInput, setSearchInput] = useState(initialQ);
  const [appliedQuery, setAppliedQuery] = useState(initialQ);
  const [reloadKey, setReloadKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showCreate, setShowCreate] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [addingVariantFor, setAddingVariantFor] = useState<string | null>(null);
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create product form
  const [spuCode, setSpuCode] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [imageKey, setImageKey] = useState("");

  // Edit product form
  const [editName, setEditName] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editImageKey, setEditImageKey] = useState("");

  // Create variant form
  const [sku, setSku] = useState("");
  const [ean13, setEan13] = useState("");
  const [color, setColor] = useState("Đen");
  const [size, setSize] = useState("M");
  const [listPrice, setListPrice] = useState("390000");
  const [salePrice, setSalePrice] = useState("350000");
  const [unitCost, setUnitCost] = useState("180000");

  // Edit variant inline state
  const [vCost, setVCost] = useState("");
  const [vSale, setVSale] = useState("");
  const [vList, setVList] = useState("");
  const [vActive, setVActive] = useState(true);
  const [savingVariant, setSavingVariant] = useState(false);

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
          setCategoryId((prev) => prev || list[0]?.id || "");
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ page: String(page), page_size: "10" });
    if (appliedQuery) qs.set("q", appliedQuery);
    if (statusFilter === "ACTIVE") qs.set("is_active", "true");
    if (statusFilter === "HIDDEN") qs.set("is_active", "false");
    if (categoryFilter) qs.set("category_id", categoryFilter);

    fetch(`/api/backend/api/v1/admin/products?${qs.toString()}`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Không thể tải danh sách sản phẩm.");
        return (await res.json()) as ProductListPayload;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          const items = data.items ?? [];
          setProducts(items);
          setTotal(data.total ?? items.length);
          setTotalPages(Math.max(1, data.total_pages ?? 1));
          setActiveTotal(data.active_total ?? 0);
          setHiddenTotal(data.hidden_total ?? 0);
          setTotalVariants(data.total_variants ?? 0);
          setError(null);
          // Expand first 2 products by default (or all when searching)
          setExpandedIds((prev) => {
            if (Object.keys(prev).length > 0 && !appliedQuery) return prev;
            const next: Record<string, boolean> = {};
            items.forEach((p, idx) => {
              next[p.id] = Boolean(appliedQuery) || idx < 2;
            });
            return next;
          });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error && err.message ? err.message : "Không thể kết nối máy chủ.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [page, appliedQuery, statusFilter, categoryFilter, reloadKey]);

  const triggerReload = useCallback(() => {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
  }, []);

  function handleExportCsv() {
    const headers = [
      "SPU",
      "Tên sản phẩm",
      "Danh mục",
      "Trạng thái SP",
      "SKU",
      "EAN-13",
      "Màu sắc",
      "Kích cỡ",
      "Tồn khả dụng",
      "Giá vốn (VND)",
      "Giá bán (VND)",
      "Giá niêm yết (VND)",
      "Biên lợi nhuận (%)",
      "Trạng thái SKU",
    ];
    const rows: string[][] = [];
    for (const p of products) {
      if (p.variants.length === 0) {
        rows.push([
          p.spu_code,
          p.name,
          p.category_name ?? "",
          p.is_active ? "Đang bán" : "Đang ẩn",
          "",
          "",
          "",
          "",
          String(p.total_available_stock),
          "",
          "",
          "",
          "",
          "",
        ]);
      } else {
        for (const v of p.variants) {
          const margin = computeMarginPct(v.sale_price_vnd, v.unit_cost_vnd);
          rows.push([
            p.spu_code,
            p.name,
            p.category_name ?? "",
            p.is_active ? "Đang bán" : "Đang ẩn",
            v.sku,
            v.ean13,
            v.color,
            v.size,
            String(v.available_stock),
            String(v.unit_cost_vnd),
            String(v.sale_price_vnd),
            String(v.list_price_vnd),
            margin !== null ? String(margin) : "",
            v.is_active ? "Đang bán" : "Đang ẩn",
          ]);
        }
      }
    }
    const escapeCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const csv =
      "\uFEFF" +
      [headers, ...rows].map((line) => line.map(escapeCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `koma-danh-muc-san-pham-trang-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/backend/api/v1/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          category_id: categoryId,
          spu_code: spuCode.trim().toUpperCase(),
          slug: slug.trim().toLowerCase(),
          name: name.trim(),
          description: description.trim(),
          image_key: imageKey.trim() || null,
          is_active: true,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? "Không thể tạo sản phẩm mới.");
        return;
      }
      setMessage("Đã tạo sản phẩm mới thành công.");
      setShowCreate(false);
      setSpuCode("");
      setSlug("");
      setSlugTouched(false);
      setName("");
      setDescription("");
      setImageKey("");
      triggerReload();
    } catch {
      setError("Lỗi kết nối khi tạo sản phẩm.");
    }
  }

  function startEditProduct(p: ProductItem) {
    setEditingProductId(p.id);
    setEditName(p.name);
    setEditCategoryId(p.category_id);
    setEditDescription(p.description);
    setEditImageKey(p.image_key ?? "");
  }

  async function handleUpdateProduct(e: FormEvent, productId: string) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/backend/api/v1/admin/products/${productId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: editName.trim(),
        category_id: editCategoryId,
        description: editDescription.trim(),
        image_key: editImageKey.trim() || null,
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      setError(body?.message ?? "Không thể cập nhật thông tin sản phẩm.");
      return;
    }
    setMessage("Đã cập nhật thông tin sản phẩm.");
    setEditingProductId(null);
    triggerReload();
  }

  async function handleToggleProduct(product: ProductItem) {
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/backend/api/v1/admin/products/${product.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ is_active: !product.is_active }),
    });
    if (!res.ok) {
      setError("Không thể cập nhật trạng thái sản phẩm.");
      return;
    }
    setMessage(`Đã ${product.is_active ? "ẩn" : "mở bán"} sản phẩm ${product.spu_code}.`);
    triggerReload();
  }

  function openAddVariant(product: ProductItem) {
    if (addingVariantFor === product.id) {
      setAddingVariantFor(null);
      return;
    }
    setAddingVariantFor(product.id);
    setExpandedIds((prev) => ({ ...prev, [product.id]: true }));
    setSku(suggestSku(product.spu_code, "Đen", "M"));
    setEan13(generateValidVnEan13());
    setColor("Đen");
    setSize("M");
  }

  async function handleCreateVariant(e: FormEvent, productId: string) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    const listNum = Number.parseInt(listPrice, 10);
    const saleNum = Number.parseInt(salePrice, 10);
    const costNum = Number.parseInt(unitCost, 10);
    if (saleNum > listNum) {
      setError("Giá bán không được cao hơn giá niêm yết.");
      return;
    }
    const res = await fetch(`/api/backend/api/v1/admin/products/${productId}/variants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        sku: sku.trim().toUpperCase(),
        ean13: ean13.trim(),
        color: color.trim(),
        size: size.trim().toUpperCase(),
        list_price_vnd: listNum,
        sale_price_vnd: saleNum,
        unit_cost_vnd: costNum,
        is_active: true,
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      setError(body?.message ?? "Không thể thêm biến thể. Kiểm tra SKU/EAN-13 và ràng buộc giá.");
      return;
    }
    setMessage("Đã thêm biến thể sản phẩm mới.");
    setAddingVariantFor(null);
    setSku("");
    setEan13("");
    triggerReload();
  }

  function startEditVariant(v: VariantItem) {
    setEditingVariantId(v.id);
    setVCost(String(v.unit_cost_vnd));
    setVSale(String(v.sale_price_vnd));
    setVList(String(v.list_price_vnd));
    setVActive(v.is_active);
  }

  async function handleSaveVariant(variantId: string) {
    const costNum = Number.parseInt(vCost, 10);
    const saleNum = Number.parseInt(vSale, 10);
    const listNum = Number.parseInt(vList, 10);
    if (
      !Number.isFinite(costNum) ||
      !Number.isFinite(saleNum) ||
      !Number.isFinite(listNum) ||
      costNum <= 0 ||
      saleNum <= 0 ||
      listNum <= 0
    ) {
      setError("Giá vốn, giá bán và giá niêm yết phải lớn hơn 0.");
      return;
    }
    if (saleNum > listNum) {
      setError("Giá bán không được cao hơn giá niêm yết.");
      return;
    }
    setSavingVariant(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/backend/api/v1/admin/variants/${variantId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          unit_cost_vnd: costNum,
          sale_price_vnd: saleNum,
          list_price_vnd: listNum,
          is_active: vActive,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? "Không thể cập nhật biến thể.");
        return;
      }
      setMessage("Đã cập nhật giá và trạng thái biến thể.");
      setEditingVariantId(null);
      triggerReload();
    } finally {
      setSavingVariant(false);
    }
  }

  const draftSaleNum = Number.parseInt(salePrice, 10) || 0;
  const draftCostNum = Number.parseInt(unitCost, 10) || 0;
  const draftListNum = Number.parseInt(listPrice, 10) || 0;

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Tổng sản phẩm</p>
          <p className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
            {(activeTotal + hiddenTotal).toLocaleString("vi-VN")}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Đang mở bán</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
            {activeTotal.toLocaleString("vi-VN")}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Đang ẩn</p>
          <p className="mt-1 text-2xl font-bold text-stone-600 tabular-nums">
            {hiddenTotal.toLocaleString("vi-VN")}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Tổng biến thể SKU</p>
          <p className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
            {totalVariants.toLocaleString("vi-VN")}
          </p>
        </div>
      </div>

      {/* Filter & Action Toolbar */}
      <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex flex-wrap rounded-xl border border-stone-200 bg-stone-50 p-1">
            {STATUS_PILLS.map((pill) => (
              <button
                key={pill.value}
                type="button"
                onClick={() => {
                  setStatusFilter(pill.value);
                  setPage(1);
                }}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-medium transition-colors ${
                  statusFilter === pill.value
                    ? "bg-stone-900 text-white"
                    : "text-stone-700 hover:bg-stone-200/70"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={products.length === 0}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Xuất CSV
            </button>
            <button
              type="button"
              onClick={triggerReload}
              disabled={refreshing}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Làm mới
            </button>
            {canEdit ? (
              <button
                type="button"
                onClick={() => setShowCreate((prev) => !prev)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Thêm sản phẩm
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm tên sản phẩm, mã SPU, SKU hoặc mã vạch EAN-13…"
                className="min-h-[38px] w-full rounded-xl border border-stone-200 bg-white pr-3 pl-9 text-xs focus:border-stone-900 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="min-h-[38px] rounded-xl bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700"
            >
              Tìm
            </button>
          </form>

          <select
            aria-label="Lọc theo danh mục"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[38px] rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-800 focus:border-stone-900 focus:outline-none"
          >
            <option value="">Tất cả danh mục</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <span className="text-xs text-stone-500 tabular-nums">
            {total.toLocaleString("vi-VN")} kết quả
          </span>
        </div>
      </div>

      {/* Create Product Form */}
      {showCreate && canEdit ? (
        <form
          onSubmit={handleCreateProduct}
          className="grid gap-3 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-2"
        >
          <div className="flex items-center justify-between sm:col-span-2">
            <h2 className="text-sm font-semibold text-stone-900">Tạo sản phẩm mới</h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg p-1 text-stone-500 hover:bg-stone-100"
              aria-label="Đóng biểu mẫu"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-stone-700">Tên sản phẩm *</span>
            <input
              required
              value={name}
              onChange={(e) => {
                const val = e.target.value;
                setName(val);
                if (!slugTouched) setSlug(slugifyVi(val));
              }}
              placeholder="VD: Áo thun Cotton Compact KOMA"
              className={INPUT_CLS}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-stone-700">Danh mục *</span>
            <select
              required
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={INPUT_CLS}
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="flex items-center justify-between font-medium text-stone-700">
              <span>Mã SPU *</span>
              <button
                type="button"
                onClick={() =>
                  setSpuCode(`KOMA-${Math.floor(1000 + Math.random() * 9000)}`)
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-600 hover:text-stone-900"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Tạo mã nhanh
              </button>
            </span>
            <input
              required
              value={spuCode}
              onChange={(e) => setSpuCode(e.target.value)}
              placeholder="VD: KOMA-TS-099"
              className={INPUT_CLS}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-stone-700">Đường dẫn (Slug) *</span>
            <input
              required
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              placeholder="tu-dong-tao-tu-ten-san-pham"
              className={INPUT_CLS}
            />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="font-medium text-stone-700">Đường dẫn ảnh chính (tuỳ chọn)</span>
            <input
              value={imageKey}
              onChange={(e) => setImageKey(e.target.value)}
              placeholder="VD: products/ao-thun-den hoặc https://..."
              className={INPUT_CLS}
            />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="font-medium text-stone-700">Mô tả sản phẩm</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Chất liệu, phom dáng, hướng dẫn bảo quản…"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs focus:border-stone-900 focus:outline-none"
            />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button
              type="submit"
              className="min-h-[38px] rounded-xl bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-700"
            >
              Lưu sản phẩm
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="min-h-[38px] rounded-xl border border-stone-300 px-4 text-xs font-medium hover:bg-stone-100"
            >
              Huỷ
            </button>
          </div>
        </form>
      ) : null}

      {message ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
        >
          {message}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          {error}
        </p>
      ) : null}

      {/* Products List */}
      {loading && products.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-stone-800">Không tìm thấy sản phẩm phù hợp.</p>
          <p className="mt-1 text-xs text-stone-500">
            Thử đổi từ khóa tìm kiếm, danh mục hoặc trạng thái hiển thị.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {products.map((product) => {
            const isExpanded = Boolean(expandedIds[product.id]);
            const priceLabel =
              product.min_sale_price_vnd > 0
                ? product.max_sale_price_vnd > product.min_sale_price_vnd
                  ? `${formatVnd(product.min_sale_price_vnd)} – ${formatVnd(product.max_sale_price_vnd)}`
                  : formatVnd(product.min_sale_price_vnd)
                : "Chưa có giá";
            const stockBadgeCls =
              product.total_available_stock <= 0
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : product.total_available_stock < 5
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800";

            return (
              <div
                key={product.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3.5">
                    <ProductThumb imageKey={product.image_key} alt={product.name} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-stone-600">
                          {product.spu_code}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                            product.is_active
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border-stone-200 bg-stone-100 text-stone-600"
                          }`}
                        >
                          {product.is_active ? "Đang bán" : "Đang ẩn"}
                        </span>
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600">
                          {product.category_name ?? "Chưa phân loại"}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${stockBadgeCls}`}
                        >
                          {product.total_available_stock <= 0
                            ? "Hết hàng"
                            : `Tồn: ${product.total_available_stock.toLocaleString("vi-VN")}`}
                        </span>
                      </div>
                      <h3 className="mt-1 truncate text-sm font-semibold text-stone-900">
                        {product.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
                        {product.variant_count} biến thể · Giá bán: {priceLabel}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({ ...prev, [product.id]: !prev[product.id] }))
                      }
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                    >
                      Biến thể ({product.variants.length})
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>

                    {canEdit ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            editingProductId === product.id
                              ? setEditingProductId(null)
                              : startEditProduct(product)
                          }
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Sửa SP
                        </button>
                        <button
                          type="button"
                          onClick={() => openAddVariant(product)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-300 px-2.5 text-xs font-medium text-stone-900 hover:bg-stone-100"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Biến thể
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleProduct(product)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                        >
                          {product.is_active ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                              Ẩn
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Mở bán
                            </>
                          )}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {/* Inline Edit Product Form */}
                {editingProductId === product.id && canEdit ? (
                  <form
                    onSubmit={(e) => void handleUpdateProduct(e, product.id)}
                    className="mt-3 grid gap-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 sm:grid-cols-2"
                  >
                    <label className="space-y-1 text-xs">
                      <span className="font-medium text-stone-700">Tên sản phẩm</span>
                      <input
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className={INPUT_CLS}
                      />
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="font-medium text-stone-700">Danh mục</span>
                      <select
                        required
                        value={editCategoryId}
                        onChange={(e) => setEditCategoryId(e.target.value)}
                        className={INPUT_CLS}
                      >
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs sm:col-span-2">
                      <span className="font-medium text-stone-700">Đường dẫn ảnh chính</span>
                      <input
                        value={editImageKey}
                        onChange={(e) => setEditImageKey(e.target.value)}
                        className={INPUT_CLS}
                      />
                    </label>
                    <label className="space-y-1 text-xs sm:col-span-2">
                      <span className="font-medium text-stone-700">Mô tả</span>
                      <textarea
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        rows={2}
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                      />
                    </label>
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        type="submit"
                        className="min-h-[34px] rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700"
                      >
                        Lưu thay đổi
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingProductId(null)}
                        className="min-h-[34px] rounded-lg border border-stone-300 bg-white px-3.5 text-xs font-medium hover:bg-stone-100"
                      >
                        Huỷ
                      </button>
                    </div>
                  </form>
                ) : null}

                {/* Add Variant Form */}
                {addingVariantFor === product.id && canEdit ? (
                  <form
                    onSubmit={(e) => void handleCreateVariant(e, product.id)}
                    className="mt-3 space-y-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-stone-800">
                        Thêm biến thể mới cho {product.spu_code}
                      </p>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="text-stone-500">Biên lợi nhuận dự kiến:</span>
                        <MarginBadge sale={draftSaleNum} cost={draftCostNum} />
                      </div>
                    </div>

                    {draftSaleNum > 0 && draftCostNum > 0 && draftSaleNum <= draftCostNum ? (
                      <p className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-800">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Cảnh báo: Giá bán đang thấp hơn hoặc bằng giá vốn.
                      </p>
                    ) : null}
                    {draftListNum > 0 && draftSaleNum > draftListNum ? (
                      <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Giá bán không được cao hơn giá niêm yết.
                      </p>
                    ) : null}

                    <div className="grid gap-2 sm:grid-cols-4">
                      <input
                        required
                        value={color}
                        onChange={(e) => {
                          const c = e.target.value;
                          setColor(c);
                          setSku(suggestSku(product.spu_code, c, size));
                        }}
                        placeholder="Màu sắc (VD: Đen)"
                        className={INPUT_CLS}
                      />
                      <input
                        required
                        value={size}
                        onChange={(e) => {
                          const s = e.target.value;
                          setSize(s);
                          setSku(suggestSku(product.spu_code, color, s));
                        }}
                        placeholder="Kích cỡ (VD: S, M, L)"
                        className={INPUT_CLS}
                      />
                      <input
                        required
                        value={sku}
                        onChange={(e) => setSku(e.target.value)}
                        placeholder="Mã SKU"
                        className={`${INPUT_CLS} font-mono`}
                      />
                      <div className="flex gap-1">
                        <input
                          required
                          pattern="[0-9]{13}"
                          value={ean13}
                          onChange={(e) => setEan13(e.target.value)}
                          placeholder="Mã vạch EAN-13"
                          className={`${INPUT_CLS} font-mono`}
                        />
                        <button
                          type="button"
                          title="Sinh mã vạch EAN-13 hợp lệ"
                          onClick={() => setEan13(generateValidVnEan13())}
                          className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-lg border border-stone-300 bg-white px-2.5 text-stone-700 hover:bg-stone-100"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <input
                        required
                        type="number"
                        min={1}
                        value={unitCost}
                        onChange={(e) => setUnitCost(e.target.value)}
                        placeholder="Giá vốn (VND)"
                        className={INPUT_CLS}
                      />
                      <input
                        required
                        type="number"
                        min={1}
                        value={salePrice}
                        onChange={(e) => setSalePrice(e.target.value)}
                        placeholder="Giá bán (VND)"
                        className={INPUT_CLS}
                      />
                      <input
                        required
                        type="number"
                        min={1}
                        value={listPrice}
                        onChange={(e) => setListPrice(e.target.value)}
                        placeholder="Giá niêm yết (VND)"
                        className={INPUT_CLS}
                      />
                      <button
                        type="submit"
                        className="min-h-[38px] rounded-lg bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-700"
                      >
                        Thêm SKU
                      </button>
                    </div>
                  </form>
                ) : null}

                {/* Collapsible Variants Table */}
                {isExpanded && product.variants.length > 0 ? (
                  <div className="mt-3 overflow-x-auto border-t border-stone-100 pt-3">
                    <table className="w-full min-w-[740px] text-left text-xs">
                      <thead className="border-b border-stone-200 text-[11px] text-stone-500">
                        <tr>
                          <th className="py-1.5 pr-3 font-medium">SKU</th>
                          <th className="py-1.5 pr-3 font-medium">EAN-13</th>
                          <th className="py-1.5 pr-3 font-medium">Màu / Size</th>
                          <th className="py-1.5 pr-3 text-right font-medium">Tồn kho</th>
                          <th className="py-1.5 pr-3 text-right font-medium">Giá vốn</th>
                          <th className="py-1.5 pr-3 text-right font-medium">Giá bán</th>
                          <th className="py-1.5 pr-3 text-right font-medium">Niêm yết</th>
                          <th className="py-1.5 pr-3 font-medium">Biên LN</th>
                          <th className="py-1.5 pr-3 font-medium">Trạng thái</th>
                          {canEdit ? <th className="py-1.5 text-right font-medium">Thao tác</th> : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {product.variants.map((v) => {
                          const isEditingV = editingVariantId === v.id;
                          return (
                            <tr key={v.id} className={v.is_active ? "" : "bg-stone-50/70 text-stone-400"}>
                              <td className="py-2 pr-3 font-mono text-[11px] font-medium text-stone-900">
                                {v.sku}
                              </td>
                              <td className="py-2 pr-3 font-mono text-[11px] text-stone-500">
                                {v.ean13}
                              </td>
                              <td className="py-2 pr-3 text-stone-700">
                                {v.color} / {v.size}
                              </td>
                              <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                                <span
                                  className={
                                    v.available_stock <= 0
                                      ? "text-rose-700"
                                      : v.available_stock < 5
                                        ? "text-amber-700"
                                        : "text-stone-800"
                                  }
                                >
                                  {v.available_stock}
                                </span>
                              </td>
                              <td className="py-2 pr-3 text-right tabular-nums">
                                {isEditingV ? (
                                  <input
                                    type="number"
                                    min={1}
                                    value={vCost}
                                    onChange={(e) => setVCost(e.target.value)}
                                    className="w-24 rounded border border-stone-300 bg-white px-1.5 py-1 text-right text-xs text-stone-900"
                                  />
                                ) : (
                                  formatVnd(v.unit_cost_vnd)
                                )}
                              </td>
                              <td className="py-2 pr-3 text-right font-semibold text-stone-900 tabular-nums">
                                {isEditingV ? (
                                  <input
                                    type="number"
                                    min={1}
                                    value={vSale}
                                    onChange={(e) => setVSale(e.target.value)}
                                    className="w-24 rounded border border-stone-300 bg-white px-1.5 py-1 text-right text-xs text-stone-900"
                                  />
                                ) : (
                                  formatVnd(v.sale_price_vnd)
                                )}
                              </td>
                              <td className="py-2 pr-3 text-right text-stone-500 tabular-nums">
                                {isEditingV ? (
                                  <input
                                    type="number"
                                    min={1}
                                    value={vList}
                                    onChange={(e) => setVList(e.target.value)}
                                    className="w-24 rounded border border-stone-300 bg-white px-1.5 py-1 text-right text-xs text-stone-900"
                                  />
                                ) : (
                                  formatVnd(v.list_price_vnd)
                                )}
                              </td>
                              <td className="py-2 pr-3">
                                <MarginBadge
                                  sale={isEditingV ? Number(vSale) || 0 : v.sale_price_vnd}
                                  cost={isEditingV ? Number(vCost) || 0 : v.unit_cost_vnd}
                                />
                              </td>
                              <td className="py-2 pr-3">
                                {isEditingV ? (
                                  <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-700">
                                    <input
                                      type="checkbox"
                                      checked={vActive}
                                      onChange={(e) => setVActive(e.target.checked)}
                                    />
                                    Đang bán
                                  </label>
                                ) : (
                                  <span
                                    className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                      v.is_active
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-stone-100 text-stone-500"
                                    }`}
                                  >
                                    {v.is_active ? "Đang bán" : "Đang ẩn"}
                                  </span>
                                )}
                              </td>
                              {canEdit ? (
                                <td className="py-2 text-right">
                                  {isEditingV ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={savingVariant}
                                        onClick={() => void handleSaveVariant(v.id)}
                                        className="inline-flex items-center gap-1 rounded-md bg-stone-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                                      >
                                        <Check className="h-3 w-3" aria-hidden="true" />
                                        Lưu
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingVariantId(null)}
                                        className="rounded-md border border-stone-200 px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-100"
                                      >
                                        Huỷ
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => startEditVariant(v)}
                                      className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                                    >
                                      <Pencil className="h-3 w-3" aria-hidden="true" />
                                      Sửa
                                    </button>
                                  )}
                                </td>
                              ) : null}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 ? (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Trước
          </button>
          <span className="text-xs text-stone-600 tabular-nums">
            Trang {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
          >
            Sau
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
