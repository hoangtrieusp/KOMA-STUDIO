import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { QcAlertList } from "./QcAlertList";

export const metadata: Metadata = {
  title: "Kiểm soát chất lượng đánh giá | KOMA STUDIO",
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
        <h1 className="text-xl font-semibold tracking-tight">Cảnh báo chất lượng sản phẩm</h1>
        <p className="mt-1 text-sm text-stone-600">
          Tổng hợp các khía cạnh sản phẩm bị khách hàng phản hồi tiêu cực để kịp thời rà soát chất liệu, phom dáng và kích cỡ.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải dữ liệu QC…</p>}>
        <QcAlertList />
      </Suspense>
    </main>
  );
}
