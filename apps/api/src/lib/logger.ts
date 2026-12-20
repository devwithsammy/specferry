import pino, { type Logger } from "pino";
import type { Env } from "../config/env";

export function createLogger(env: Pick<Env, "LOG_LEVEL" | "NODE_ENV">): Logger {
  return pino({
    level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
    base: { service: "specferry-api" },
    // Never log request bodies: they may contain whole specifications or tokens.
    redact: { paths: ["req.headers.authorization", "req.headers.cookie"], remove: true },
    ...(env.NODE_ENV === "development"
      ? { transport: { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname,service" } } }
      : {}),
  });
}
