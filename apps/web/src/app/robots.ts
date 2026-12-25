import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/products", "/stores", "/marketing"],
        disallow: [
          "/admin",
          "/pos",
          "/api/",
          "/cart",
          "/checkout",
          "/account",
          "/login",
          "/register",
          "/search",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
