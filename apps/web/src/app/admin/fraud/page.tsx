import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { FraudQueue } from "./FraudQueue";

export const metadata: Metadata = {
  title: "Duyệt cảnh báo gian lận | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminFraudPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/fraud");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Duyệt cảnh báo gian lận (M4)</h1>
        <p className="mt-1 text-sm text-stone-600">
          Xem giải thích XAI (Saabas) và xác nhận hoặc đánh dấu báo động giả. Mọi thao tác đều được
          ghi vào audit hash-chain.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải cảnh báo…</p>}>
        <FraudQueue canTriage={session.claims.role === "SUPER_ADMIN" || session.claims.role === "STORE_MANAGER"} />
      </Suspense>
    </main>
  );
}
