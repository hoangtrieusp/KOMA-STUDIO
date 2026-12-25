"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { LogIn, Menu, Search, ShoppingBag, UserRound, X } from "lucide-react";
import { getDisplayUserLabel, useAuthSession } from "@/lib/auth-session";
import {
  cartCount,
  getServerCartSnapshot,
  readCart,
  subscribeToCart,
} from "@/lib/cart";

const NAV_LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/products", label: "Bộ sưu tập" },
  { href: "/search", label: "Tìm kiếm" },
  { href: "/stores", label: "Cửa hàng" },
  { href: "/marketing", label: "Ưu đãi" },
] as const;

export function StorefrontHeader() {
  const pathname = usePathname();
  const lines = useSyncExternalStore(subscribeToCart, readCart, getServerCartSnapshot);
  const totalItems = cartCount(lines);
  const { checked, user } = useAuthSession();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isSignedIn = Boolean(checked && user);
  const userLabel = getDisplayUserLabel(user);

  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-900 text-xs font-bold text-white">
            KM
          </span>
          <span className="text-sm sm:text-base">KOMA STUDIO</span>
        </Link>

        <nav aria-label="Điều hướng chính" className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-neutral-900 text-white"
                    : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900"
                }`}
              >
                {link.href === "/search" ? <Search className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5">
          <Link
            href="/cart"
            aria-label={totalItems > 0 ? `Giỏ hàng (${totalItems} sản phẩm)` : "Giỏ hàng"}
            className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-100"
          >
            <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            <span className="hidden sm:inline">Giỏ hàng</span>
            {totalItems > 0 ? (
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-neutral-900 px-1.5 text-[11px] font-semibold text-white tabular-nums">
                {totalItems > 99 ? "99+" : totalItems}
              </span>
            ) : null}
          </Link>

          {isSignedIn ? (
            <Link
              href="/account"
              aria-label="Tài khoản của tôi"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-100"
            >
              <span className="relative flex items-center">
                <UserRound className="h-5 w-5" aria-hidden="true" />
                <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" />
              </span>
              <span className="hidden max-w-[110px] truncate sm:inline">{userLabel}</span>
            </Link>
          ) : (
            <Link
              href="/login"
              aria-label="Đăng nhập"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-neutral-900 transition-colors hover:bg-neutral-100"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Đăng nhập</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="storefront-mobile-nav"
            aria-label={mobileOpen ? "Đóng menu" : "Mở menu"}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-neutral-800 hover:bg-neutral-100 md:hidden"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <nav
          id="storefront-mobile-nav"
          aria-label="Điều hướng di động"
          className="border-t border-neutral-200 bg-white px-4 py-3 md:hidden"
        >
          <ul className="space-y-1">
            {NAV_LINKS.map((link) => {
              const active =
                link.href === "/"
                  ? pathname === "/"
                  : pathname === link.href || pathname.startsWith(`${link.href}/`);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium ${
                      active
                        ? "bg-neutral-900 text-white"
                        : "text-neutral-800 hover:bg-neutral-100"
                    }`}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
            <li className="border-t border-neutral-100 pt-2">
              {isSignedIn ? (
                <Link
                  href="/account"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-medium text-neutral-800 hover:bg-neutral-100"
                >
                  <UserRound className="h-4 w-4" aria-hidden="true" />
                  Tài khoản ({userLabel})
                </Link>
              ) : (
                <div className="flex gap-2">
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-neutral-900 px-3 text-sm font-medium text-white"
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-neutral-300 px-3 text-sm font-medium text-neutral-800"
                  >
                    Đăng ký
                  </Link>
                </div>
              )}
            </li>
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
