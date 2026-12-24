"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Menu, ShoppingBag, UserRound, X } from "lucide-react";
import {
  cartCount,
  getServerCartSnapshot,
  readCart,
  subscribeToCart,
} from "@/lib/cart";

const NAV_LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/products", label: "Bộ sưu tập" },
  { href: "/search", label: "Khám phá AI" },
  { href: "/stores", label: "Cửa hàng" },
  { href: "/marketing", label: "Ưu đãi" },
] as const;

export function StorefrontHeader() {
  const pathname = usePathname();
  const lines = useSyncExternalStore(subscribeToCart, readCart, getServerCartSnapshot);
  const totalItems = cartCount(lines);
  const [mobileOpen, setMobileOpen] = useState(false);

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
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-neutral-900 text-white"
                    : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900"
                }`}
              >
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

          <Link
            href="/account"
            aria-label="Tài khoản của tôi"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-100"
          >
            <UserRound className="h-5 w-5" aria-hidden="true" />
            <span className="hidden sm:inline">Tài khoản</span>
          </Link>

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
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
