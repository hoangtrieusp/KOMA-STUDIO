"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

const FALLBACK_SRC = "/images/placeholder-product.webp";

export interface KomaImageProps extends Omit<ImageProps, "src" | "alt"> {
  src: string;
  alt: string;
  containerClassName?: string;
}

/**
 * 3:4 aspect-ratio product image with CLS=0, CORS anonymous (for Visual Search Canvas),
 * and automatic fallback to `/images/placeholder-product.webp`.
 */
export function KomaImage({
  src,
  alt,
  containerClassName = "",
  className = "",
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
