import type { Metadata } from "next";
import { AdminLoginForm } from "./AdminLoginForm";

export const metadata: Metadata = {
  title: "Đăng nhập quản trị | KOMA STUDIO",
  description: "Cổng đăng nhập dành cho quản trị viên và quản lý cửa hàng KOMA STUDIO.",
};

function sanitizeNextPath(raw: string | string[] | undefined): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (
    typeof candidate === "string" &&
    candidate.startsWith("/admin") &&
    !candidate.startsWith("//") &&
    !candidate.startsWith("/admin/login")
  ) {
    return candidate;
  }
  return "/admin/analytics";
}

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);

  return (
    <main className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-neutral-50 px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <div className="mb-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-500">
            KOMA STUDIO
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-neutral-900">
            Đăng nhập quản trị
          </h1>
          <p className="mt-1 text-xs text-neutral-500">
            Sử dụng tài khoản Quản trị viên hoặc Quản lý cửa hàng để truy cập báo cáo và vận hành.
          </p>
        </div>

        <AdminLoginForm nextPath={nextPath} />
      </div>
    </main>
  );
}
