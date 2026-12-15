import "server-only";

/** Stable machine-readable error codes of the public API. */
export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "insufficient_scope"
  | "not_found"
  | "validation_failed"
  | "invalid_json"
  | "method_not_allowed"
  | "rate_limited"
  | "conflict"
  | "internal_error";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ApiErrorCode,
    message: string,
    public headers?: Record<string, string>,
  ) {
    super(message);
  }
}

/** No CORS headers on purpose: the API is for server-to-server use, browsers on other origins are refused by default. */
export const BASE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function errorResponse(status: number, code: ApiErrorCode, message: string, headers?: Record<string, string>) {
  return Response.json({ error: { code, message } }, { status, headers: { ...BASE_HEADERS, ...headers } });
}

export const notFound = (what = "Resource") => new ApiError(404, "not_found", `${what} not found.`);
export const badRequest = (message: string) => new ApiError(400, "validation_failed", message);

/**
 * Maps the `{ ok: false, error }` message of a shared server function to an API error.
 * The messages are the same ones the UI shows.
 */
export function fromActionError(message: string): ApiError {
  if (/not found|no longer exists/i.test(message)) return new ApiError(404, "not_found", message);
  if (/don't have access|only the project owner|you can only|belong to others/i.test(message)) {
    return new ApiError(403, "forbidden", message);
  }
  return new ApiError(400, "validation_failed", message);
}
