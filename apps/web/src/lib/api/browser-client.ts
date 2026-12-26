"use client";

import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "@koma/contracts/api-types";
import { refreshAuthSessionCoordinated } from "@/lib/auth-session";

type ErrorEnvelope = components["schemas"]["ErrorEnvelope"];

export class KomaApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
    public readonly retryAfterSec?: number | null,
  ) {
    super(message);
    this.name = "KomaApiError";
  }
}

export function toKomaApiError(response: Response, errorBody: unknown): KomaApiError {
  const body = (errorBody ?? {}) as Partial<ErrorEnvelope>;
  return new KomaApiError(
    response.status,
    typeof body.code === "string" ? body.code : "INTERNAL_ERROR",
    typeof body.message === "string" ? body.message : `Request failed (${response.status})`,
    typeof body.request_id === "string" ? body.request_id : undefined,
    typeof body.retry_after_sec === "number" ? body.retry_after_sec : null,
  );
}

const DEFAULT_TIMEOUT_MS = 15_000;
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const NO_AUTO_REFRESH_RE = /\/auth\/(login|register|refresh|logout|forgot-password|reset-password)(\?|$)/i;

async function fetchWithRetryAndTimeout(input: Request): Promise<Response> {
  const isGet = input.method.toUpperCase() === "GET";
  const maxAttempts = isGet ? 2 : 1;
  const canAutoRefresh = !NO_AUTO_REFRESH_RE.test(input.url);
  let refreshedOnce = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const req = attempt === 1 && !refreshedOnce ? input.clone() : input.clone();
    const signal = req.signal
      ? AbortSignal.any([req.signal, AbortSignal.timeout(DEFAULT_TIMEOUT_MS)])
      : AbortSignal.timeout(DEFAULT_TIMEOUT_MS);

    try {
      const response = await fetch(req, { signal, credentials: "include" });
      if (response.status === 401 && canAutoRefresh && !refreshedOnce) {
        refreshedOnce = true;
        const refreshed = await refreshAuthSessionCoordinated();
        if (refreshed) {
          const retryReq = input.clone();
          const retrySignal = retryReq.signal
            ? AbortSignal.any([retryReq.signal, AbortSignal.timeout(DEFAULT_TIMEOUT_MS)])
            : AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
          return await fetch(retryReq, { signal: retrySignal, credentials: "include" });
        }
      }
      if (!isGet || !RETRYABLE_STATUSES.has(response.status) || attempt === maxAttempts) {
        return response;
      }
    } catch (err) {
      if (req.signal?.aborted || attempt === maxAttempts) {
        throw err;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
  }

  throw new Error("Unreachable fetch retry state");
}

const requestIdMiddleware: Middleware = {
  async onRequest({ request }) {
    if (!request.headers.has("X-Request-ID") && typeof crypto !== "undefined" && crypto.randomUUID) {
      request.headers.set("X-Request-ID", crypto.randomUUID());
    }
    return request;
  },
};

export const browserApi = createClient<paths>({
  baseUrl: process.env.NEXT_PUBLIC_BFF_BASE_URL || "/api/backend",
  credentials: "include",
  fetch: fetchWithRetryAndTimeout,
});

browserApi.use(requestIdMiddleware);
