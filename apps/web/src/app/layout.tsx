import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import Script from "next/script";
import type { ReactNode } from "react";
import { BackendWarmupBanner } from "@/components/shared/BackendWarmupBanner";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

const beVietnam = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "KOMA STUDIO — Thời trang tối giản & Phụ kiện đa kênh",
    template: "%s | KOMA STUDIO",
  },
  description:
    "Thời trang tối giản và phụ kiện KOMA STUDIO — miễn phí vận chuyển đơn từ 500.000đ, đổi trả miễn phí 14 ngày, nhận hàng nhanh tại cửa hàng và thanh toán VietQR/COD.",
  openGraph: {
    title: "KOMA STUDIO — Thời trang tối giản & Phụ kiện đa kênh",
    description:
      "Khám phá bộ sưu tập thời trang tối giản KOMA STUDIO: freeship từ 500.000đ, đổi trả 14 ngày, nhận tại cửa hàng TP.HCM & Hà Nội, thanh toán VietQR & COD.",
    url: SITE_URL,
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
  },
  twitter: {
    card: "summary_large_image",
    title: "KOMA STUDIO — Thời trang tối giản & Phụ kiện đa kênh",
    description:
      "Thời trang tối giản & phụ kiện KOMA STUDIO — freeship từ 500.000đ, đổi trả 14 ngày, nhận tại cửa hàng, thanh toán VietQR & COD.",
  },
  verification: {
    google:
      process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim() ||
      "uYNFUnEWCZv-jB-IZV60NX8TlubkyKEjnbdZgjvlnqU",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const gaMeasurementId =
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "G-GKD82M2EHJ";
  const safeGaId = gaMeasurementId && /^G-[A-Z0-9]+$/i.test(gaMeasurementId) ? gaMeasurementId : null;
  return (
    <html lang="vi" className={beVietnam.className}>
      <head>
        {supabaseUrl ? <link rel="preconnect" href={supabaseUrl} crossOrigin="anonymous" /> : null}
      </head>
      <body>
        <Script id="gtag-consent-default" strategy="beforeInteractive">
          {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('consent','default',{ad_storage:'denied',analytics_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',wait_for_update:500});gtag('set','ads_data_redaction',true);try{var r=window.localStorage.getItem('koma_cookie_consent_v1');if(r){var p=JSON.parse(r);if(typeof p.analytics==='boolean'){var m=typeof p.marketing==='boolean'?p.marketing:p.analytics;gtag('consent','update',{ad_storage:m?'granted':'denied',analytics_storage:p.analytics?'granted':'denied',ad_user_data:m?'granted':'denied',ad_personalization:m?'granted':'denied'});}}}catch(e){}`}
        </Script>
        {children}
        <BackendWarmupBanner />
        {safeGaId ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${safeGaId}`}
              strategy="afterInteractive"
            />
            <Script id="ga4-init" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','${safeGaId}',{send_page_view:false});`}
            </Script>
          </>
        ) : null}
      </body>
    </html>
  );
}
