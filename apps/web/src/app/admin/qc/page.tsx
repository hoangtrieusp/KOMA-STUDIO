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
        <h1 className="text-xl font-semibold tracking-tight">Kiểm soát chất lượng (M5)</h1>
        <p className="mt-1 text-sm text-stone-600">
          Các khía cạnh bị đánh giá tiêu cực bất thường theo mô hình Empirical Bayes. Ưu tiên sản
          phẩm có mức cảnh báo cao.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải dữ liệu QC…</p>}>
        <QcAlertList />
      </Suspense>
    </main>
  );
}
