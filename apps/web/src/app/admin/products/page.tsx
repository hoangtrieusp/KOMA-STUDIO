import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { ProductsManager } from "./ProductsManager";

export const metadata: Metadata = {
  title: "Quản lý sản phẩm và biến thể | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminProductsPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/products");
  }
  const canEdit = session.claims.role === "SUPER_ADMIN";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Quản lý sản phẩm và biến thể</h1>
        <p className="mt-1 text-sm text-stone-600">
          {canEdit
            ? "Thêm/ẩn sản phẩm và quản lý SKU, mã vạch EAN-13, giá bán."
            : "Chế độ chỉ xem dành cho Quản lý cửa hàng."}
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải sản phẩm…</p>}>
        <ProductsManager canEdit={canEdit} />
      </Suspense>
    </main>
  );
}
