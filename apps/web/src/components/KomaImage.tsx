"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

const FALLBACK_SRC = "/images/placeholder-product.webp";

export interface KomaImageProps extends Omit<ImageProps, "src" | "alt" | "width" | "height" | "fill" | "priority"> {
  src: string;
  alt: string;
  containerClassName?: string;
  /** Marks above-the-fold LCP image (Next.js 16 preload + fetchPriority="high"). */
  lcp?: boolean;
}

/**
 * 3:4 aspect-ratio product image with CLS=0, CORS anonymous (for Visual Search Canvas),
 * Next.js 16 LCP preload support, and automatic fallback to `/images/placeholder-product.webp`.
 */
export function KomaImage({
  src,
  alt,
  containerClassName = "",
  className = "",
  sizes = "(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw",
  lcp = false,
  ...rest
}: KomaImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc = !src || failedSrc === src ? FALLBACK_SRC : src;

  return (
    <div
      className={`relative aspect-[3/4] w-full overflow-hidden bg-neutral-100 ${containerClassName}`.trim()}
    >
      <Image
        {...rest}
        src={resolvedSrc}
        alt={alt}
        fill
        sizes={sizes}
        preload={lcp}
        loading={lcp ? "eager" : "lazy"}
        fetchPriority={lcp ? "high" : "auto"}
        decoding={lcp ? "sync" : "async"}
        crossOrigin="anonymous"
        className={`object-cover ${className}`.trim()}
        onError={() => {
          if (src && failedSrc !== src) {
            setFailedSrc(src);
          }
        }}
      />
    </div>
  );
}
