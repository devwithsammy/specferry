import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  BODY_LIMIT: z.string().default("6mb"),
  RATE_LIMIT_GLOBAL: z.coerce.number().int().min(1).default(120),
  RATE_LIMIT_CONVERSION: z.coerce.number().int().min(1).default(30),
  CACHE_TTL_SECONDS: z.coerce.number().int().min(0).default(300),
  CACHE_MAX_ENTRIES: z.coerce.number().int().min(0).default(50),
  FETCH_TIMEOUT_MS: z.coerce.number().int().min(1000).default(15_000),
  FETCH_MAX_BYTES: z.coerce.number().int().min(1024).default(15 * 1024 * 1024),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  ALLOW_PRIVATE_NETWORKS: bool,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Env = z.infer<typeof envSchema> & { corsOrigins: string[] };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return {
    ...parsed.data,
    corsOrigins: parsed.data.CORS_ORIGINS.split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  };
}
