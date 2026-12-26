import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

const PUBLIC_ALLOW = [
  "/",
  "/products",
  "/cam-nang",
  "/stores",
  "/marketing",
  "/llms.txt",
  "/feeds/",
];
const PRIVATE_DISALLOW = [
  "/admin",
  "/pos",
  "/api/",
  "/cart",
  "/checkout",
  "/account",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify",
  "/search",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      },
      // AI Search & answer-engine crawlers (GEO 2026): allow public catalog + /llms.txt
      {
        userAgent: [
          "OAI-SearchBot",
          "ChatGPT-User",
          "PerplexityBot",
          "Claude-SearchBot",
          "Applebot",
        ],
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      },
      // Disallow bulk training-only scrapers from harvesting catalog/private routes
      {
        userAgent: ["CCBot", "Bytespider"],
        disallow: ["/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
