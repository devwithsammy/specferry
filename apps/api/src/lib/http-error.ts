import { ERROR_CODES, type ErrorCode } from "@specferry/core";

/** Maps engine error codes to HTTP statuses. */
export const STATUS_BY_CODE: Record<ErrorCode, number> = {
  [ERROR_CODES.INVALID_SOURCE]: 400,
  [ERROR_CODES.INVALID_URL]: 400,
  [ERROR_CODES.UNSUPPORTED_PROTOCOL]: 400,
  [ERROR_CODES.INVALID_OPTIONS]: 400,
  [ERROR_CODES.BLOCKED_ADDRESS]: 422,
  [ERROR_CODES.FILE_ACCESS_DENIED]: 400,
  [ERROR_CODES.FILE_NOT_FOUND]: 400,
  [ERROR_CODES.DNS_LOOKUP_FAILED]: 422,
  [ERROR_CODES.DISCOVERY_FAILED]: 422,
  [ERROR_CODES.PARSE_ERROR]: 422,
  [ERROR_CODES.INVALID_SPECIFICATION]: 422,
  [ERROR_CODES.UNSUPPORTED_VERSION]: 422,
  [ERROR_CODES.REF_RESOLUTION_FAILED]: 422,
  [ERROR_CODES.NO_ENDPOINTS]: 422,
  [ERROR_CODES.HTTP_ERROR]: 502,
  [ERROR_CODES.FETCH_FAILED]: 502,
  [ERROR_CODES.TOO_MANY_REDIRECTS]: 502,
  [ERROR_CODES.FETCH_TIMEOUT]: 504,
  [ERROR_CODES.RESPONSE_TOO_LARGE]: 413,
  [ERROR_CODES.GENERATION_FAILED]: 500,
};

/** Errors raised by the HTTP layer itself (validation, routing). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
