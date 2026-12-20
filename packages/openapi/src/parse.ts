import { parse as parseYaml } from "yaml";
import { ERROR_CODES, SpecferryError } from "@specferry/shared";

export type RawDocument = Record<string, unknown>;

export interface ParsedText {
  value: unknown;
  format: "json" | "yaml";
}

/** Parses JSON or YAML text. YAML alias expansion is bounded to prevent "billion laughs" payloads. */
export function parseText(text: string, hint?: string): ParsedText {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) throw new SpecferryError(ERROR_CODES.PARSE_ERROR, "The specification is empty.");

  const looksJson = trimmed.startsWith("{") || trimmed.startsWith("[") || /json/i.test(hint ?? "");
  if (looksJson) {
    try {
      return { value: JSON.parse(trimmed), format: "json" };
    } catch (jsonError) {
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        // JSON is valid YAML, but a broken JSON document should report the JSON error.
        try {
          return { value: parseYaml(trimmed, { maxAliasCount: 100, uniqueKeys: false }), format: "yaml" };
        } catch {
          throw new SpecferryError(ERROR_CODES.PARSE_ERROR, `Invalid JSON: ${(jsonError as Error).message}`);
        }
      }
    }
  }
  try {
    return { value: parseYaml(trimmed, { maxAliasCount: 100, uniqueKeys: false }), format: "yaml" };
  } catch (error) {
    throw new SpecferryError(ERROR_CODES.PARSE_ERROR, `Invalid YAML: ${(error as Error).message.split("\n")[0]}`);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when the value is a Swagger 2.0 or OpenAPI 3.x root document. */
export function isSpecDocument(value: unknown): value is RawDocument {
  if (!isRecord(value)) return false;
  if (typeof value.swagger === "string" || typeof value.swagger === "number") return true;
  return typeof value.openapi === "string";
}

export function detectSpecVersion(doc: RawDocument): { specVersion: "swagger-2.0" | "openapi-3.0" | "openapi-3.1"; raw: string } {
  if (doc.swagger !== undefined) {
    const raw = String(doc.swagger);
    if (!raw.startsWith("2")) {
      throw new SpecferryError(ERROR_CODES.UNSUPPORTED_VERSION, `Swagger version ${raw} is not supported. Specferry supports Swagger 2.0 and OpenAPI 3.x.`);
    }
    return { specVersion: "swagger-2.0", raw };
  }
  const raw = String(doc.openapi);
  if (raw.startsWith("3.0")) return { specVersion: "openapi-3.0", raw };
  if (raw.startsWith("3.")) return { specVersion: "openapi-3.1", raw };
  throw new SpecferryError(ERROR_CODES.UNSUPPORTED_VERSION, `OpenAPI version ${raw} is not supported. Specferry supports Swagger 2.0 and OpenAPI 3.x.`);
}

/** Parses text and asserts it is a specification document. */
export function parseSpecification(text: string, hint?: string): { document: RawDocument; format: "json" | "yaml" } {
  const { value, format } = parseText(text, hint);
  if (!isSpecDocument(value)) {
    throw new SpecferryError(ERROR_CODES.INVALID_SPECIFICATION, "The document is not a Swagger or OpenAPI specification (missing `openapi` or `swagger` field).");
  }
  return { document: value, format };
}
