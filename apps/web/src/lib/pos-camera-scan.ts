"use client";

import { readBarcodes } from "zxing-wasm/reader";

/**
 * Decodes a single video frame of an EAN-13 barcode using the locally hosted
 * zxing WASM. Returns the raw text or null when no symbol is found.
 *
 * The caller owns the <video> element and the decode loop cadence.
 */
export async function decodeEan13FromVideo(video: HTMLVideoElement): Promise<string | null> {
  if (!video.videoWidth || !video.videoHeight) return null;

  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const results = await readBarcodes(imageData, {
    formats: ["EAN-13"],
    tryHarder: true,
    maxNumberOfSymbols: 1,
  });
  const hit = results.find((r) => r.isValid && r.text);
  return hit?.text ?? null;
}
