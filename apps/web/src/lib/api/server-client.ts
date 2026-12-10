import "server-only";
import createClient from "openapi-fetch";
import type { paths } from "@koma/contracts/api-types";

export function createServerApiClient() {
  return createClient<paths>({
    baseUrl: process.env.INTERNAL_API_BASE_URL || "http://127.0.0.1:8000",
    fetch: (request: Request) => fetch(request, { cache: "no-store" }),
  });
}
