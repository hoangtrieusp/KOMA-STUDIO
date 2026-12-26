import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EDITORIAL_GUIDES, getGuideBySlug } from "@/lib/guides";
import { buildBreadcrumbJsonLd, SITE_URL } from "@/lib/seo";

interface GuidePageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams(): Array<{ slug: string }> {
  return EDITORIAL_GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) {
    return { title: "Không tìm thấy bài viết" };
  }
  return {
    title: guide.metaTitle,
    description: guide.description,
    alternates: { canonical: `/cam-nang/${guide.slug}` },
    openGraph: {
      title: `${guide.metaTitle} | KOMA STUDIO`,
      description: guide.description,
      url: `/cam-nang/${guide.slug}`,
      type: "article",
      locale: "vi_VN",
      siteName: "KOMA STUDIO",
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: guide.title }],
    },
  };
}

export default async function GuideDetailPage({ params }: GuidePageProps) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Cẩm nang", path: "/cam-nang" },
    { name: guide.category, path: `/cam-nang/${guide.slug}` },
  ]);

  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    inLanguage: "vi-VN",
    datePublished: guide.updatedAt,
    dateModified: guide.updatedAt,
    mainEntityOfPage: `${SITE_URL}/cam-nang/${guide.slug}`,
    author: {
      "@type": "Organization",
      name: "KOMA STUDIO",
      url: SITE_URL,
    },
    publisher: {
      "@type": "Organization",
      name: "KOMA STUDIO",
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/opengraph-image`,
      },
    },
  };

  const faqSchema =
    guide.faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: guide.faqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: f.answer,
            },
          })),
        }
      : null;

  const related = EDITORIAL_GUIDES.filter((g) => g.slug !== guide.slug).slice(0, 3);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(articleSchema) }}
      />
      {faqSchema ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(faqSchema) }}
        />
      ) : null}

      <nav aria-label="Breadcrumb" className="mb-4 text-xs text-neutral-500">
        <Link href="/" className="hover:text-neutral-900 hover:underline">
          Trang chủ
        </Link>{" "}
        /{" "}
        <Link href="/cam-nang" className="hover:text-neutral-900 hover:underline">
          Cẩm nang
        </Link>{" "}
        / <span className="text-neutral-800">{guide.category}</span>
      </nav>

      <article className="rounded-xl border border-neutral-200 bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
          <span className="font-semibold text-neutral-800">{guide.category}</span>
          <span>·</span>
          <span>{guide.readTimeMinutes} phút đọc</span>
          <span>·</span>
          <span>Cập nhật {guide.updatedAt}</span>
        </div>

        <h1 className="mt-3 text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">
          {guide.title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600">{guide.summary}</p>

        <div className="mt-6 space-y-6">
          {guide.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-lg font-semibold text-neutral-900">{section.heading}</h2>
              {section.paragraphs.map((p) => (
                <p key={p} className="mt-2 text-sm leading-relaxed text-neutral-700">
                  {p}
                </p>
              ))}
              {section.bullets ? (
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-neutral-700">
                  {section.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>

        {guide.faqs.length > 0 ? (
          <section className="mt-8 border-t border-neutral-200 pt-6">
            <h2 className="text-lg font-semibold text-neutral-900">Câu hỏi thường gặp</h2>
            <dl className="mt-3 space-y-4">
              {guide.faqs.map((faq) => (
                <div key={faq.question}>
                  <dt className="text-sm font-semibold text-neutral-900">{faq.question}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-neutral-600">{faq.answer}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <div className="mt-8 flex flex-wrap gap-2.5 border-t border-neutral-200 pt-6">
          {guide.ctaLinks.map((cta) => (
            <Link
              key={cta.href}
              href={cta.href}
              className="rounded-lg border border-neutral-300 bg-neutral-50 px-3.5 py-2 text-xs font-semibold text-neutral-900 hover:bg-neutral-100"
            >
              {cta.label}
            </Link>
          ))}
        </div>
      </article>

      <section className="mt-8">
        <h2 className="text-sm font-semibold tracking-wide text-neutral-600 uppercase">
          Bài viết liên quan trong Cẩm nang
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {related.map((item) => (
            <Link
              key={item.slug}
              href={`/cam-nang/${item.slug}`}
              className="rounded-lg border border-neutral-200 bg-white p-4 text-sm hover:border-neutral-400"
            >
              <p className="text-xs text-neutral-500">{item.category}</p>
              <p className="mt-1 font-medium text-neutral-900">{item.title}</p>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
