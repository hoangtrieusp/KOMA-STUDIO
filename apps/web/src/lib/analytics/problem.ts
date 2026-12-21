/**
 * RFC 9457 (application/problem+json) error contract and parser.
 */

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  code: string;
  request_id: string;
}

export class AnalyticsApiError extends Error {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(`${problem.title}: ${problem.detail} [${problem.code}]`);
    this.name = "AnalyticsApiError";
    this.problem = problem;
  }

  get isValidationError(): boolean {
    return this.problem.status === 400 || this.problem.status === 422;
  }

  get isAuthError(): boolean {
    return this.problem.status === 401 || this.problem.status === 403;
  }

  get isRetryable(): boolean {
    return this.problem.status >= 500 || this.problem.status === 429 || this.problem.status === 408;
  }
}

export async function parseProblemResponse(res: Response): Promise<AnalyticsApiError> {
  const ct = res.headers.get("content-type") ?? "";
  const headerReqId = res.headers.get("x-request-id") ?? "n/a";

  if (ct.includes("application/problem+json") || ct.includes("application/json")) {
    try {
      const body = (await res.json()) as Partial<ProblemDetails> & { message?: string };
      return new AnalyticsApiError({
        type: body.type ?? "about:blank",
        title: body.title ?? `HTTP ${res.status}`,
        status: typeof body.status === "number" ? body.status : res.status,
        detail: body.detail ?? body.message ?? res.statusText ?? "Lỗi từ máy chủ phân tích",
        instance: body.instance ?? "",
        code: body.code ?? "UNKNOWN_ERROR",
        request_id: body.request_id ?? headerReqId,
      });
    } catch {
      // Fall through to generic non-JSON error
    }
  }

  return new AnalyticsApiError({
    type: "about:blank",
    title: `HTTP ${res.status}`,
    status: res.status,
    detail: res.statusText || "Phản hồi không hợp lệ từ API phân tích",
    instance: "",
    code: "NON_JSON_ERROR",
    request_id: headerReqId,
  });
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}
