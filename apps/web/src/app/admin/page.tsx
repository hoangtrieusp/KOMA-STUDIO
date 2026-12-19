import Link from "next/link";

export default function AdminPage() {
  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-semibold tracking-wider text-indigo-600 uppercase dark:text-indigo-400">
            KOMA STUDIO · ECOM430984
          </p>
          <h1 className="text-2xl font-bold tracking-tight">
            KOMA Admin Portal
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Cổng quản trị vận hành đa kênh, phân tích dữ liệu tương tác và giám
            sát an toàn hệ thống.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Link
            href="/admin/analytics"
            className="group rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs transition hover:border-indigo-500 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900"
          >
            <h2 className="text-lg font-semibold group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
              Interactive Analytics &amp; BI Dashboard
            </h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              Doanh thu đa kênh, lọc chéo theo chi nhánh, phễu chuyển đổi 5
              bước, dự báo SKU 28 ngày và trung tâm cảnh báo gian lận M4.
            </p>
            <span className="mt-4 inline-flex items-center text-sm font-medium text-indigo-600 dark:text-indigo-400">
              Mở bảng điều khiển →
            </span>
          </Link>
        </div>
      </div>
    </main>
  );
}
