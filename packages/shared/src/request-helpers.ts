import type { EndpointDefinition, MediaContent, ParameterDefinition, RequestBodyDefinition, SchemaObject } from "./types";

/** Shared request-building helpers used by every generator so output stays consistent. */

export type BodyKind = "json" | "xml" | "form-urlencoded" | "multipart" | "text" | "binary" | "other";

export function classifyMediaType(mediaType: string): BodyKind {
  const mt = mediaType.toLowerCase();
  if (mt === "application/json" || mt.endsWith("+json") || mt === "*/*" || mt.includes("json")) return "json";
  if (mt.includes("xml")) return "xml";
  if (mt === "application/x-www-form-urlencoded") return "form-urlencoded";
  if (mt.startsWith("multipart/")) return "multipart";
  if (mt.startsWith("text/")) return "text";
  if (mt === "application/octet-stream" || mt.startsWith("image/") || mt.startsWith("audio/") || mt.startsWith("video/") || mt === "application/pdf") return "binary";
  return "other";
}

/** Preferred request body content: JSON first, then forms, then whatever is declared first. */
export function pickBodyContent(body: RequestBodyDefinition | undefined): MediaContent | undefined {
  if (!body?.contents.length) return undefined;
  const order: BodyKind[] = ["json", "form-urlencoded", "multipart", "xml", "text", "binary", "other"];
  return [...body.contents].sort((a, b) => order.indexOf(classifyMediaType(a.mediaType)) - order.indexOf(classifyMediaType(b.mediaType)))[0];
}

/** Converts any example value into a single-line string usable as a param/header value. */
export function stringifyValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value.replace(/\r?\n/g, " ");
  if (Array.isArray(value)) return value.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))).join(",");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export interface ParamValue {
  value: string;
  enabled: boolean;
}

/**
 * Value for a parameter. Spec-provided examples are always used; synthesised
 * values only when request examples are enabled. Optional parameters are
 * included but disabled so they are discoverable without changing behaviour.
 */
export function parameterValue(param: ParameterDefinition, includeExamples: boolean): ParamValue {
  let value = "";
  if (param.exampleFromSpec) value = stringifyValue(param.example);
  else if (includeExamples && param.in !== "path") value = stringifyValue(param.example);
  return { value, enabled: param.required };
}

/** `/users/{id}/posts` → `/users/:id/posts` (Postman and Bruno path variable syntax). */
export function toColonPath(path: string): string {
  return path.replace(/\{([^}]+)\}/g, (_, name: string) => `:${name.replace(/[^A-Za-z0-9_.-]/g, "_")}`);
}

export function pathVariableName(name: string): string {
  return name.replace(/[^A-Za-z0-9_.-]/g, "_");
}

/** OpenAPI says `Accept`, `Content-Type` and `Authorization` header parameters must be ignored. */
export function isReservedHeader(name: string): boolean {
  return ["accept", "content-type", "authorization"].includes(name.toLowerCase());
}

export interface FormField {
  name: string;
  value: string;
  type: "text" | "file";
  description?: string;
  required: boolean;
}

export function formFields(content: MediaContent, includeExamples: boolean): FormField[] {
  const schema = content.schema ?? {};
  const properties = (schema.properties ?? {}) as Record<string, SchemaObject>;
  const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
  const example = (typeof content.example === "object" && content.example !== null ? content.example : {}) as Record<string, unknown>;
  return Object.entries(properties).map(([name, prop]) => {
    const isFile = prop?.format === "binary" || prop?.type === "file" || (prop?.type === "array" && (prop.items as SchemaObject | undefined)?.format === "binary");
    return {
      name,
      value: isFile ? "" : includeExamples || content.exampleFromSpec ? stringifyValue(example[name]) : "",
      type: isFile ? "file" : "text",
      description: typeof prop?.description === "string" ? prop.description : undefined,
      required: required.has(name),
    };
  });
}

/** Text of a JSON/XML/plain body. */
export function bodyText(content: MediaContent, includeExamples: boolean): string {
  const useExample = content.exampleFromSpec || includeExamples;
  const kind = classifyMediaType(content.mediaType);
  if (!useExample || content.example === undefined) return kind === "json" ? "{}" : "";
  if (typeof content.example === "string") return content.example;
  if (kind === "json" || kind === "other") return JSON.stringify(content.example, null, 2);
  return String(content.example);
}

/** Accept header value derived from the first successful response with content. */
export function acceptHeader(endpoint: EndpointDefinition): string | undefined {
  const success = endpoint.responses.find((r) => /^2/.test(r.status) && r.contents.length) ?? endpoint.responses.find((r) => r.contents.length);
  const types = success?.contents.map((c) => c.mediaType).filter((t) => t !== "*/*");
  return types?.length ? types[0] : undefined;
}

/** Markdown documentation for an endpoint. */
export function endpointDocs(endpoint: EndpointDefinition, options: { includeDescriptions: boolean }): string | undefined {
  if (!options.includeDescriptions) return endpoint.deprecated ? "**Deprecated.**" : undefined;
  const lines: string[] = [];
  if (endpoint.deprecated) lines.push("> **Deprecated.** This endpoint may be removed in a future version.", "");
  if (endpoint.description) lines.push(endpoint.description.trim(), "");
  else if (endpoint.summary && endpoint.summary !== endpoint.name) lines.push(endpoint.summary, "");
  if (endpoint.operationId) lines.push(`Operation ID: \`${endpoint.operationId}\``);
  const text = lines.join("\n").trim();
  return text || undefined;
}

export const HTTP_STATUS_TEXT: Record<number, string> = {
  100: "Continue",
  101: "Switching Protocols",
  200: "OK",
  201: "Created",
  202: "Accepted",
  203: "Non-Authoritative Information",
  204: "No Content",
  205: "Reset Content",
  206: "Partial Content",
  300: "Multiple Choices",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  412: "Precondition Failed",
  413: "Payload Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

/** `"200"` → 200, `"4XX"` → 400, `"default"` → 200. */
export function statusCode(status: string): number {
  if (/^\d{3}$/.test(status)) return Number(status);
  if (/^[1-5]XX$/i.test(status)) return Number(status[0]) * 100;
  return 200;
}
