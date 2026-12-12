"use client";

import { prepareZXingModule } from "zxing-wasm/reader";

let preparePromise: Promise<void> | null = null;

/**
 * Configure zxing-wasm to load its binary strictly from local `/wasm/zxing_reader.wasm`
 * (synced by `scripts/dev-ops.mjs sync-wasm`) instead of fetching from jsDelivr CDN.
 */
export function preparePosBarcodeScanner(): Promise<void> {
  if (!preparePromise) {
    preparePromise = prepareZXingModule({
      overrides: {
        locateFile: (path: string) => (path.endsWith(".wasm") ? `/wasm/${path}` : path),
      },
      fireImmediately: true,
    })
      .then(() => undefined)
      .catch((err: unknown) => {
        preparePromise = null;
        throw err;
      });
  }
  return preparePromise;
}
