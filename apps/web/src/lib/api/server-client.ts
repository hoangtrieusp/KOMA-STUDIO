import "server-only";

import { cookies } from "next/headers";
import createClient from "openapi-fetch";
import type { paths } from "@koma/contracts/api-types";

const SERVER_TIMEOUT_MS = 15_000;

export async function createServerApiClient(options?: { forwardCookies?: boolean }) {
  const headers: Record<string, string> = {};
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    headers["X-Request-ID"] = crypto.randomUUID();
  }
  if (options?.forwardCookies) {
    const cookieStore = await cookies();
    const serialized = cookieStore
      .getAll()
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    if (serialized) {
      headers["Cookie"] = serialized;
    }
  }

  return createClient<paths>({
    baseUrl: (
      process.env.INTERNAL_API_BASE_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://127.0.0.1:8000"
    ).replace(/\/+$/, ""),
    headers,
    fetch: (request: Request) =>
      fetch(request, {
        cache: "no-store",
        signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
      }),
  });
}
