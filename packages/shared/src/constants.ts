export const SPECFERRY_VERSION = "0.1.0";

export const POSTMAN_SCHEMA_URL = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

export const DEFAULT_LIMITS = {
  /** Maximum size of a fetched document. */
  maxResponseBytes: 15 * 1024 * 1024,
  /** Per-request timeout. */
  timeoutMs: 15_000,
  maxRedirects: 5,
  /** Maximum number of external documents loaded while resolving `$ref`s. */
  maxExternalDocuments: 50,
} as const;

export const MIME_TYPES = {
  json: "application/json",
  zip: "application/zip",
} as const;

/** Paths probed (in order) when a URL is neither a spec nor a recognisable docs page. */
export const COMMON_SPEC_PATHS = [
  "openapi.json",
  "swagger.json",
  "openapi.yaml",
  "swagger.yaml",
  "v3/api-docs",
  "v2/api-docs",
  "api-docs",
  "swagger/v1/swagger.json",
  "docs/json",
  "documentation/json",
] as const;
