import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";

export default async function AdminPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin");
  }

  return (
    <main className="min-h-screen bg-stone-50 px-6 py-10 text-stone-900">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
            KOMA STUDIO · Cổng quản trị
          </p>
          <h1 className="text-2xl font-bold tracking-tight">
            Quản trị kinh doanh đa kênh
          </h1>
          <p className="text-sm text-stone-600">
            Theo dõi doanh thu, tồn kho, đánh giá khách hàng và cảnh báo vận hành theo thời gian thực.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Link
            href="/admin/analytics"
            className="group rounded-2xl border border-stone-200 bg-white p-6 shadow-xs transition hover:border-stone-900 hover:shadow-md"
          >
            <h2 className="text-lg font-semibold text-stone-900">
              Báo cáo kinh doanh đa kênh
            </h2>
            <p className="mt-2 text-sm text-stone-600">
              Doanh thu theo kênh và chi nhánh, dự báo nhập hàng 28 ngày, hàng tồn chậm và cảnh báo đơn bất thường.
            </p>
            <span className="mt-4 inline-flex items-center text-sm font-medium text-stone-900">
              Mở báo cáo →
            </span>
          </Link>
        </div>
      </div>
    </main>
  );
}
