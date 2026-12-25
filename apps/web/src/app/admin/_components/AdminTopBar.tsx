"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogIn, LogOut, ShieldCheck } from "lucide-react";

interface AuthUser {
  id?: string;
  email?: string;
  full_name?: string;
  role?: string;
  warehouse_code?: string | null;
}

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: "Quản trị viên",
  ADMIN: "Quản trị viên",
  STORE_MANAGER: "Quản lý cửa hàng",
  POS_STAFF: "Nhân viên bán hàng",
  STAFF: "Nhân viên",
};

const WAREHOUSE_SHORT_LABEL: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Quận 1",
  "HCM-TD": "Thủ Đức",
  "HN-CG": "Cầu Giấy",
};

const ADMIN_NAV_LINKS = [
  { href: "/admin", label: "Tổng quan", exact: true },
  { href: "/admin/analytics", label: "Báo cáo BI", exact: false },
  { href: "/admin/marketplace", label: "Sàn TMĐT", exact: false },
  { href: "/admin/orders", label: "Đơn hàng", exact: false },
  { href: "/admin/returns", label: "Đổi trả", exact: false },
  { href: "/admin/inventory", label: "Tồn kho", exact: false },
  { href: "/admin/marketing", label: "Hậu mãi", exact: false },
] as const;

export function AdminTopBar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (pathname?.startsWith("/admin/login")) return;
    const controller = new AbortController();

    fetch("/api/auth/me", {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = (await res.json().catch(() => null)) as
          | (AuthUser & { user?: AuthUser })
          | null;
        const resolved = data?.user ?? data;
        return resolved && (resolved.email || resolved.full_name) ? resolved : null;
      })
      .then((resolvedUser) => {
        if (!controller.signal.aborted) {
          setUser(resolvedUser);
          setChecked(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setUser(null);
          setChecked(true);
        }
      });

    return () => controller.abort();
  }, [pathname]);

  if (pathname?.startsWith("/admin/login")) {
    return null;
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
      });
      setUser(null);
      router.replace("/admin/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  const displayName = user?.full_name || user?.email || "Quản trị viên";
  const roleUpper = user?.role?.toUpperCase() ?? "";
  const baseRoleLabel = roleUpper ? ROLE_LABEL[roleUpper] ?? user?.role : null;
  const branchShort =
    roleUpper === "STORE_MANAGER" && user?.warehouse_code
      ? WAREHOUSE_SHORT_LABEL[user.warehouse_code] ?? user.warehouse_code
      : null;
  const roleLabel =
    baseRoleLabel && branchShort ? `${baseRoleLabel} · ${branchShort}` : baseRoleLabel;

  return (
    <div className="sticky top-0 z-30 border-b border-stone-200/90 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/admin"
            className="flex items-center gap-2.5 text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-xs font-bold tracking-wider text-stone-50">
              KM
            </span>
            <span className="truncate text-sm font-semibold tracking-tight">KOMA STUDIO</span>
          </Link>
          <span className="hidden h-4 w-px bg-stone-200 sm:inline-block" aria-hidden="true" />
          <nav aria-label="Điều hướng quản trị" className="hidden items-center gap-1 md:flex">
            {ADMIN_NAV_LINKS.map((item) => {
              const isActive = item.exact
                ? pathname === item.href
                : Boolean(pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? "bg-stone-900 text-stone-50"
                      : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {!checked ? (
            <div className="h-8 w-28 animate-pulse rounded-lg bg-stone-100" />
          ) : user ? (
            <>
              <div
                title={displayName}
                className="hidden items-center gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/80 px-3 py-1.5 text-xs font-medium text-emerald-800 sm:flex"
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{roleLabel || "Quản trị viên"}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-900 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {loggingOut ? "Đang thoát..." : "Đăng xuất"}
              </button>
            </>
          ) : (
            <>
              <span className="hidden rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-600 sm:inline-block">
                Chế độ xem nhanh
              </span>
              <Link
                href={`/admin/login?next=${encodeURIComponent(pathname || "/admin/analytics")}`}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 text-xs font-medium text-stone-50 transition-colors hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Đăng nhập
              </Link>
            </>
          )}
        </div>
      </div>

      <nav
        aria-label="Điều hướng quản trị di động"
        className="flex items-center gap-1.5 overflow-x-auto border-t border-stone-100 px-4 py-1.5 md:hidden"
      >
        {ADMIN_NAV_LINKS.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : Boolean(pathname?.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 ${
                isActive
                  ? "bg-stone-900 text-stone-50"
                  : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
