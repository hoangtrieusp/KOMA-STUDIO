import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { ProductsManager } from "./ProductsManager";

export const metadata: Metadata = {
  title: "Danh mục sản phẩm | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminProductsPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/products");
  }
  const canEdit = session.claims.role === "SUPER_ADMIN";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6 border-b border-stone-200 pb-4">
        <p className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
          KOMA STUDIO · Danh mục hàng hóa
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-stone-900">
          Quản lý sản phẩm và biến thể
        </h1>
        <p className="mt-1 text-xs text-stone-600 sm:text-sm">
          {canEdit
            ? "Quản lý danh mục sản phẩm, biến thể màu/size, mã vạch EAN-13, giá bán, giá vốn và tồn kho thực tế."
            : "Chế độ chỉ xem dành cho Quản lý cửa hàng — theo dõi danh mục, giá bán và tồn kho toàn hệ thống."}
        </p>
      </header>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-white" />}>
        <ProductsManager canEdit={canEdit} />
      </Suspense>
    </main>
  );
}
