import { ERROR_CODES, type ErrorCode } from "@specferry/core";

/** Process exit codes, stable for CI pipelines. */
export const EXIT = {
  OK: 0,
  UNEXPECTED: 1,
  USAGE: 2,
  SOURCE: 3,
  SPECIFICATION: 4,
  GENERATION: 5,
  OUTPUT: 6,
} as const;

export function exitCodeFor(code: ErrorCode | undefined): number {
  switch (code) {
    case ERROR_CODES.INVALID_OPTIONS:
    case ERROR_CODES.INVALID_SOURCE:
    case ERROR_CODES.INVALID_URL:
    case ERROR_CODES.UNSUPPORTED_PROTOCOL:
      return EXIT.USAGE;
    case ERROR_CODES.BLOCKED_ADDRESS:
    case ERROR_CODES.DNS_LOOKUP_FAILED:
    case ERROR_CODES.FETCH_FAILED:
    case ERROR_CODES.FETCH_TIMEOUT:
    case ERROR_CODES.HTTP_ERROR:
    case ERROR_CODES.RESPONSE_TOO_LARGE:
    case ERROR_CODES.TOO_MANY_REDIRECTS:
    case ERROR_CODES.FILE_NOT_FOUND:
    case ERROR_CODES.FILE_ACCESS_DENIED:
    case ERROR_CODES.DISCOVERY_FAILED:
      return EXIT.SOURCE;
    case ERROR_CODES.PARSE_ERROR:
    case ERROR_CODES.INVALID_SPECIFICATION:
    case ERROR_CODES.UNSUPPORTED_VERSION:
    case ERROR_CODES.REF_RESOLUTION_FAILED:
      return EXIT.SPECIFICATION;
    case ERROR_CODES.NO_ENDPOINTS:
    case ERROR_CODES.GENERATION_FAILED:
      return EXIT.GENERATION;
    default:
      return EXIT.UNEXPECTED;
  }
}

/** Error for problems in the CLI layer itself (bad flags, unwritable output). */
export class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode: number,
    readonly hint?: string,
  ) {
    super(message);
    this.name = "CliError";
  }
}
