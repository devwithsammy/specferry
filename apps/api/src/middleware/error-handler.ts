import type { ErrorRequestHandler, RequestHandler } from "express";
import { isSpecferryError } from "@specferry/core";
import { HttpError, STATUS_BY_CODE } from "../lib/http-error";

export interface ErrorBody {
  error: { code: string; message: string; hint?: string; details?: unknown; requestId?: string };
}

/** Converts any thrown value into a JSON error body and HTTP status. */
export function toErrorResponse(error: unknown, requestId?: string): { status: number; body: ErrorBody } {
  if (isSpecferryError(error)) {
    const details = error.code === "BLOCKED_ADDRESS" ? { reason: error.details?.reason } : error.details;
    return {
      status: STATUS_BY_CODE[error.code] ?? 500,
      body: { error: { code: error.code, message: error.message, hint: error.hint, details, requestId } },
    };
  }
  if (error instanceof HttpError) {
    return { status: error.status, body: { error: { code: error.code, message: error.message, details: error.details, requestId } } };
  }
  const status = (error as { status?: number; statusCode?: number })?.status ?? (error as { statusCode?: number })?.statusCode;
  if (status === 413) return { status, body: { error: { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large.", requestId } } };
  if (status === 400 && (error as { type?: string }).type === "entity.parse.failed") {
    return { status, body: { error: { code: "INVALID_JSON", message: "Request body is not valid JSON.", requestId } } };
  }
  return { status: 500, body: { error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again.", requestId } } };
}

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const { status, body } = toErrorResponse(error, String(req.id ?? ""));
  if (status >= 500) req.log?.error({ err: error }, "request failed");
  else req.log?.info({ code: body.error.code }, "request rejected");
  if (res.headersSent) return res.end();
  res.status(status).json(body);
};

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` } });
};
