import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AttributionCapture } from "@/components/storefront/AttributionCapture";
import { buildOrganizationJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: "KOMA STUDIO — Thời trang & Phụ kiện Omnichannel AI",
  description:
    "Mua sắm thời trang đa kênh KOMA STUDIO: bộ sưu tập mới, nhận hàng tại cửa hàng (BOPIS), thanh toán QR/COD.",
};

const NAV_LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/search", label: "Khám phá AI" },
  { href: "/stores", label: "Cửa hàng" },
  { href: "/account", label: "Tài khoản" },
] as const;

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  const organization = buildOrganizationJsonLd();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-koma-paper)] text-[var(--color-koma-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organization) }}
      />
      <Suspense fallback={null}>
        <AttributionCapture />
      </Suspense>

      <header className="sticky top-0 z-20 border-b border-neutral-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-900 text-xs font-bold text-white">
              KM
            </span>
            KOMA STUDIO
          </Link>
          <nav aria-label="Điều hướng chính" className="flex items-center gap-1 sm:gap-4">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-md px-2 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-900 sm:text-sm"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="border-t border-neutral-200 bg-white">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 text-sm sm:grid-cols-3">
          <div>
            <p className="font-semibold">KOMA STUDIO</p>
            <p className="mt-1 text-xs text-neutral-500">
              Thời trang & phụ kiện đa kênh — TP. Hồ Chí Minh và Hà Nội.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              Mua sắm
            </p>
            <ul className="mt-2 space-y-1 text-xs text-neutral-600">
              <li>
                <Link href="/search" className="hover:text-neutral-900 hover:underline">
                  Tìm kiếm bằng AI
                </Link>
              </li>
              <li>
                <Link href="/stores" className="hover:text-neutral-900 hover:underline">
                  Hệ thống cửa hàng & BOPIS
                </Link>
              </li>
              <li>
                <Link href="/account" className="hover:text-neutral-900 hover:underline">
                  Tài khoản của tôi
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              Quyền riêng tư
            </p>
            <p className="mt-2 text-xs text-neutral-600">
              Dữ liệu cá nhân được xử lý theo Luật Bảo vệ dữ liệu cá nhân 91/2025. Bạn có thể yêu
              cầu ẩn danh hoá tài khoản bất cứ lúc nào trong mục Tài khoản.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
