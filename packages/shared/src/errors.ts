export const ERROR_CODES = {
  INVALID_SOURCE: "INVALID_SOURCE",
  INVALID_URL: "INVALID_URL",
  UNSUPPORTED_PROTOCOL: "UNSUPPORTED_PROTOCOL",
  BLOCKED_ADDRESS: "BLOCKED_ADDRESS",
  DNS_LOOKUP_FAILED: "DNS_LOOKUP_FAILED",
  FETCH_FAILED: "FETCH_FAILED",
  FETCH_TIMEOUT: "FETCH_TIMEOUT",
  HTTP_ERROR: "HTTP_ERROR",
  RESPONSE_TOO_LARGE: "RESPONSE_TOO_LARGE",
  TOO_MANY_REDIRECTS: "TOO_MANY_REDIRECTS",
  FILE_NOT_FOUND: "FILE_NOT_FOUND",
  FILE_ACCESS_DENIED: "FILE_ACCESS_DENIED",
  DISCOVERY_FAILED: "DISCOVERY_FAILED",
  PARSE_ERROR: "PARSE_ERROR",
  INVALID_SPECIFICATION: "INVALID_SPECIFICATION",
  UNSUPPORTED_VERSION: "UNSUPPORTED_VERSION",
  REF_RESOLUTION_FAILED: "REF_RESOLUTION_FAILED",
  NO_ENDPOINTS: "NO_ENDPOINTS",
  INVALID_OPTIONS: "INVALID_OPTIONS",
  GENERATION_FAILED: "GENERATION_FAILED",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface SpecferryErrorJSON {
  code: ErrorCode;
  message: string;
  hint?: string;
  details?: Record<string, unknown>;
}

/**
 * The single error type thrown by Specferry packages. Every failure carries a
 * stable `code` so applications can map it to HTTP statuses, exit codes or
 * UI copy without string matching.
 */
export class SpecferryError extends Error {
  readonly code: ErrorCode;
  readonly hint?: string;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, options: { hint?: string; details?: Record<string, unknown>; cause?: unknown } = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "SpecferryError";
    this.code = code;
    this.hint = options.hint;
    this.details = options.details;
  }

  toJSON(): SpecferryErrorJSON {
    return {
      code: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export function isSpecferryError(error: unknown): error is SpecferryError {
  return error instanceof SpecferryError || (typeof error === "object" && error !== null && (error as { name?: string }).name === "SpecferryError" && "code" in error);
}
