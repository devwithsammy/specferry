import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type Express } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Logger } from "pino";
import { Specferry } from "@specferry/core";
import type { Env } from "./config/env";
import { createLogger } from "./lib/logger";
import { errorHandler, notFound } from "./middleware/error-handler";
import { AnalysisCacheRepository } from "./repositories/analysis-cache.repository";
import { createDocsRouter } from "./docs";
import { createRouter } from "./routes";
import { ConversionService } from "./services/conversion.service";

export interface AppDependencies {
  env: Env;
  logger?: Logger;
  /** Inject a custom engine (tests use one with a mock fetcher). */
  specferry?: Specferry;
}

/** The hosted engine: SSRF-safe network policy and no local file access. */
export function createHostedEngine(env: Env): Specferry {
  return new Specferry({
    network: {
      allowPrivateNetworks: env.ALLOW_PRIVATE_NETWORKS,
      timeoutMs: env.FETCH_TIMEOUT_MS,
      maxResponseBytes: env.FETCH_MAX_BYTES,
    },
    allowFileSources: false,
  });
}

export function createApp({ env, logger = createLogger(env), specferry = createHostedEngine(env) }: AppDependencies): Express {
  const app = express();
  const cache = new AnalysisCacheRepository(env.CACHE_TTL_SECONDS * 1000, env.CACHE_MAX_ENTRIES);
  const service = new ConversionService(specferry, cache);

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers["x-request-id"];
        const id = typeof incoming === "string" && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      customLogLevel: (_req, res, error) => (error || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
      serializers: { req: (req) => ({ id: req.id, method: req.method, url: req.url }), res: (res) => ({ statusCode: res.statusCode }) },
    }),
  );
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || env.corsOrigins.includes("*") || env.corsOrigins.includes(origin)),
      methods: ["GET", "POST", "OPTIONS"],
      allowedHeaders: ["content-type", "accept", "x-request-id"],
      exposedHeaders: [
        "content-disposition",
        "x-request-id",
        "x-specferry-filename",
        "x-specferry-endpoints",
        "x-specferry-services",
        "x-specferry-artifacts",
        "x-specferry-warnings",
      ],
      maxAge: 600,
    }),
  );
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: env.RATE_LIMIT_GLOBAL,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down." } },
    }),
  );
  app.use(express.json({ limit: env.BODY_LIMIT, strict: true }));

  app.get("/", (_req, res) => {
    res.json({ name: "Specferry API", docs: "/api/docs/", health: "/api/v1/health" });
  });
  app.use("/api/docs", createDocsRouter());
  app.use("/api/v1", createRouter(service, env));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
