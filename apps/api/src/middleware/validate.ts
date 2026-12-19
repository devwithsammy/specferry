import type { NextFunction, Request, Response } from "express";
import type { ZodSchema } from "zod";
import { HttpError } from "../lib/http-error";

/** Validates `req.body` against a Zod schema and replaces it with the parsed value. */
export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
      const first = issues[0];
      return next(new HttpError(400, "VALIDATION_ERROR", first ? `${first.path ? `${first.path}: ` : ""}${first.message}` : "Invalid request body", { issues }));
    }
    req.body = parsed.data;
    next();
  };
}
