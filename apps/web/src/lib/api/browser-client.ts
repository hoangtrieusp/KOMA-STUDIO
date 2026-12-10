"use client";

import createClient from "openapi-fetch";
import type { paths } from "@koma/contracts/api-types";

export class KomaApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
  ) {
    super(message);
  }
}

export const browserApi = createClient<paths>({
  baseUrl: process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000",
  credentials: "include",
});
