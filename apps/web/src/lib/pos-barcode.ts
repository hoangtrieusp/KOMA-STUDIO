"use client";

import { prepareZXingModule } from "zxing-wasm/reader";

let prepared = false;

/**
 * Configure zxing-wasm to load its binary strictly from local `/wasm/zxing_reader.wasm`
 * (synced by `scripts/dev-ops.mjs sync-wasm`) instead of fetching from jsDelivr CDN.
 */
export async function preparePosBarcodeScanner(): Promise<void> {
  if (prepared) {
    return;
  }
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string) => (path.endsWith(".wasm") ? `/wasm/${path}` : path),
    },
    fireImmediately: true,
  });
  prepared = true;
}
