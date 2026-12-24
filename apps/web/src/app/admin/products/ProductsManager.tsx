"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { formatVnd } from "@/lib/format";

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
  variants: VariantItem[];
}

export function ProductsManager({ canEdit }: { canEdit: boolean }) {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [addingVariantFor, setAddingVariantFor] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create product form
  const [spuCode, setSpuCode] = useState("");
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [imageKey, setImageKey] = useState("");

  // Create variant form
  const [sku, setSku] = useState("");
  const [ean13, setEan13] = useState("");
  const [color, setColor] = useState("Đen");
  const [size, setSize] = useState("M");
  const [listPrice, setListPrice] = useState("390000");
  const [salePrice, setSalePrice] = useState("350000");
  const [unitCost, setUnitCost] = useState("180000");

  useEffect(() => {
    fetch("/api/backend/api/v1/catalog/categories", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : []))
      .then((list: CategoryItem[]) => {
        if (Array.isArray(list)) {
          setCategories(list);
          setCategoryId((prev) => prev || list[0]?.id || "");
        }
      })
      .catch(() => undefined);
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ page: String(page), page_size: "10" });
    if (appliedQuery) qs.set("q", appliedQuery);
    try {
      const res = await fetch(`/api/backend/api/v1/admin/products?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Không thể tải danh sách sản phẩm.");
        return;
      }
      const data = (await res.json()) as {
        items: ProductItem[];
        total_pages: number;
      };
      setProducts(data.items ?? []);
      setTotalPages(Math.max(1, data.total_pages ?? 1));
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, [page, appliedQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadProducts(), 0);
    return () => window.clearTimeout(timer);
  }, [loadProducts]);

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
      setName("");
      setDescription("");
      setImageKey("");
      await loadProducts();
    } catch {
      setError("Lỗi kết nối khi tạo sản phẩm.");
    }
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
    setMessage(`Đã ${product.is_active ? "ẩn" : "hiển thị"} sản phẩm ${product.spu_code}.`);
    await loadProducts();
  }

  async function handleCreateVariant(e: FormEvent, productId: string) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/backend/api/v1/admin/products/${productId}/variants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        sku: sku.trim().toUpperCase(),
        ean13: ean13.trim(),
        color: color.trim(),
        size: size.trim().toUpperCase(),
        list_price_vnd: Number.parseInt(listPrice, 10),
        sale_price_vnd: Number.parseInt(salePrice, 10),
        unit_cost_vnd: Number.parseInt(unitCost, 10),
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
    await loadProducts();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(searchInput.trim());
            setPage(1);
          }}
          className="flex min-w-[240px] flex-1 items-center gap-2"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
              aria-hidden="true"
            />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm tên sản phẩm, mã SPU hoặc slug…"
              className="min-h-[40px] w-full rounded-lg border border-stone-200 bg-white pr-3 pl-9 text-xs focus:border-stone-900 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700"
          >
            Tìm
          </button>
        </form>

        {canEdit ? (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Thêm sản phẩm
          </button>
        ) : null}
      </div>

      {showCreate && canEdit ? (
        <form
          onSubmit={handleCreateProduct}
          className="grid gap-3 rounded-xl border border-stone-200 bg-white p-5 sm:grid-cols-2"
        >
          <h2 className="text-sm font-semibold sm:col-span-2">Tạo sản phẩm mới</h2>
          <input
            required
            value={spuCode}
            onChange={(e) => setSpuCode(e.target.value)}
            placeholder="Mã SPU (VD: KOMA-TS-099)"
            className="min-h-[40px] rounded-lg border border-stone-300 px-3 text-xs"
          />
          <input
            required
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="Slug (VD: ao-thun-koma-099)"
            className="min-h-[40px] rounded-lg border border-stone-300 px-3 text-xs"
          />
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên sản phẩm"
            className="min-h-[40px] rounded-lg border border-stone-300 px-3 text-xs"
          />
          <select
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="min-h-[40px] rounded-lg border border-stone-300 bg-white px-3 text-xs"
          >
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
          <input
            value={imageKey}
            onChange={(e) => setImageKey(e.target.value)}
            placeholder="Image key / URL ảnh chính (tuỳ chọn)"
            className="min-h-[40px] rounded-lg border border-stone-300 px-3 text-xs sm:col-span-2"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="Mô tả sản phẩm"
            className="rounded-lg border border-stone-300 px-3 py-2 text-xs sm:col-span-2"
          />
          <div className="flex gap-2 sm:col-span-2">
            <button
              type="submit"
              className="min-h-[38px] rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-700"
            >
              Lưu sản phẩm
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="min-h-[38px] rounded-lg border border-stone-300 px-4 text-xs font-medium hover:bg-stone-100"
            >
              Huỷ
            </button>
          </div>
        </form>
      ) : null}

      {message ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-stone-200 bg-white" />
      ) : (
        <div className="space-y-4">
          {products.map((product) => (
            <div key={product.id} className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-stone-500">
                      {product.spu_code}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        product.is_active
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-stone-100 text-stone-500"
                      }`}
                    >
                      {product.is_active ? "Đang bán" : "Đang ẩn"}
                    </span>
                  </div>
                  <h3 className="mt-1 text-sm font-semibold text-stone-900">{product.name}</h3>
                  <p className="text-xs text-stone-500">
                    {product.category_name ?? "Chưa phân loại"} · {product.variant_count} biến thể ·
                    Giá từ {formatVnd(product.min_sale_price_vnd)}
                  </p>
                </div>

                {canEdit ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setAddingVariantFor((prev) => (prev === product.id ? null : product.id))
                      }
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium hover:bg-stone-100"
                    >
                      + Biến thể
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleProduct(product)}
                      className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                    >
                      {product.is_active ? "Ẩn SP" : "Hiện SP"}
                    </button>
                  </div>
                ) : null}
              </div>

              {addingVariantFor === product.id && canEdit ? (
                <form
                  onSubmit={(e) => void handleCreateVariant(e, product.id)}
                  className="mt-3 grid gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3 sm:grid-cols-4"
                >
                  <input
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="SKU"
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    pattern="[0-9]{13}"
                    value={ean13}
                    onChange={(e) => setEan13(e.target.value)}
                    placeholder="EAN-13 (13 số)"
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder="Màu"
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    value={size}
                    onChange={(e) => setSize(e.target.value)}
                    placeholder="Size"
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    type="number"
                    min={1}
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    placeholder="Giá vốn (VND)"
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    type="number"
                    min={1}
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    placeholder="Giá bán (VND)"
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    type="number"
                    min={1}
                    value={listPrice}
                    onChange={(e) => setListPrice(e.target.value)}
                    placeholder="Giá niêm yết (VND)"
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-700"
                  >
                    Thêm SKU
                  </button>
                </form>
              ) : null}

              {product.variants.length > 0 ? (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-[11px]">
                    <thead className="border-b border-stone-200 text-stone-500">
                      <tr>
                        <th className="py-1.5 pr-3">SKU</th>
                        <th className="py-1.5 pr-3">EAN-13</th>
                        <th className="py-1.5 pr-3">Màu / Size</th>
                        <th className="py-1.5 pr-3">Giá vốn</th>
                        <th className="py-1.5 pr-3">Giá bán</th>
                        <th className="py-1.5">Niêm yết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {product.variants.map((v) => (
                        <tr key={v.id}>
                          <td className="py-1.5 pr-3 font-mono font-medium">{v.sku}</td>
                          <td className="py-1.5 pr-3 font-mono text-stone-500">{v.ean13}</td>
                          <td className="py-1.5 pr-3">
                            {v.color} / {v.size}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums">{formatVnd(v.unit_cost_vnd)}</td>
                          <td className="py-1.5 pr-3 font-semibold tabular-nums">
                            {formatVnd(v.sale_price_vnd)}
                          </td>
                          <td className="py-1.5 tabular-nums text-stone-500">
                            {formatVnd(v.list_price_vnd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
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
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
          >
            Sau
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
