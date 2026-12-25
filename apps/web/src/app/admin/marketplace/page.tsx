import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { MarketplaceHub } from "./MarketplaceHub";

export const metadata: Metadata = {
  title: "Sàn thương mại điện tử | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminMarketplacePage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/marketplace");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <p className="text-xs font-medium uppercase tracking-widest text-stone-500">
          KOMA STUDIO · SÀN THƯƠNG MẠI ĐIỆN TỬ
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900">
          Sàn thương mại điện tử (Shopee, TikTok Shop)
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Đối soát dòng tiền quyết toán theo ngày, xuất danh mục đăng sản phẩm hàng loạt và nhập đơn
          từ kênh người bán kèm trừ tồn kho tự động.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải dữ liệu sàn…</p>}>
        <MarketplaceHub />
      </Suspense>
    </main>
  );
}
