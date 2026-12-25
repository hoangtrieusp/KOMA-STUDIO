import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { QcAlertList } from "./QcAlertList";

export const metadata: Metadata = {
  title: "Kiểm soát chất lượng sản phẩm | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminQcPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/qc");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <p className="text-xs font-medium uppercase tracking-widest text-stone-400">
          KOMA STUDIO · CHẤT LƯỢNG SẢN PHẨM
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950">
          Kiểm soát chất lượng sản phẩm
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Theo dõi tỷ lệ phản hồi tiêu cực theo từng khía cạnh sản phẩm (chất liệu, phom dáng, kích cỡ, giá cả, dịch vụ) để kịp thời điều chỉnh bảng size và lô hàng.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải dữ liệu chất lượng…</p>}>
        <QcAlertList />
      </Suspense>
    </main>
  );
}
