import type { SchemaObject } from "@specferry/shared";
import { isRecord } from "./parse";

export type SampleMode = "request" | "response";

const MAX_DEPTH = 8;
const MAX_PROPERTIES = 60;

const STRING_FORMATS: Record<string, string> = {
  "date-time": "2025-01-01T12:00:00Z",
  date: "2025-01-01",
  time: "12:00:00",
  email: "user@example.com",
  "idn-email": "user@example.com",
  uuid: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  uri: "https://example.com",
  url: "https://example.com",
  "uri-reference": "/resource",
  hostname: "example.com",
  ipv4: "192.0.2.1",
  ipv6: "2001:db8::1",
  password: "********",
  byte: "U3BlY2x5",
  binary: "",
  phone: "+15555550123",
};

function firstType(schema: SchemaObject): string | undefined {
  const type = schema.type;
  if (Array.isArray(type)) return (type.find((t) => t !== "null") as string | undefined) ?? (type[0] as string | undefined);
  if (typeof type === "string") return type;
  if (isRecord(schema.properties) || isRecord(schema.additionalProperties)) return "object";
  if (schema.items) return "array";
  return undefined;
}

function mergeAllOf(schema: SchemaObject): SchemaObject {
  const parts = (schema.allOf as unknown[]).filter(isRecord) as SchemaObject[];
  const merged: SchemaObject = { ...schema };
  delete merged.allOf;
  const properties: Record<string, unknown> = { ...(isRecord(schema.properties) ? schema.properties : {}) };
  const required = new Set<string>(Array.isArray(schema.required) ? (schema.required as string[]) : []);
  for (const part of parts) {
    const flat = part.allOf ? mergeAllOf(part) : part;
    if (isRecord(flat.properties)) Object.assign(properties, flat.properties);
    if (Array.isArray(flat.required)) for (const r of flat.required) required.add(String(r));
    for (const key of ["type", "example", "format", "enum", "default", "items", "additionalProperties"]) {
      if (merged[key] === undefined && flat[key] !== undefined) merged[key] = flat[key];
    }
  }
  if (Object.keys(properties).length) {
    merged.properties = properties;
    merged.type ??= "object";
  }
  if (required.size) merged.required = [...required];
  return merged;
}

/**
 * Builds a representative example value from a JSON Schema. Explicit
 * `example`/`default`/`enum` values always win; otherwise a type-appropriate
 * placeholder is produced. Read-only properties are skipped for requests and
 * write-only ones for responses.
 */
export function sampleFromSchema(schema: unknown, mode: SampleMode = "request", depth = 0): unknown {
  if (!isRecord(schema)) return undefined;
  if (schema["x-circular-ref"]) return depth === 0 ? {} : undefined;
  if (schema["x-unresolved-ref"]) return undefined;

  if (schema.example !== undefined) return schema.example;
  if (Array.isArray(schema.examples) && schema.examples.length) return schema.examples[0];
  if (schema.default !== undefined) return schema.default;
  if (schema.const !== undefined) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum.find((v) => v !== null) ?? schema.enum[0];

  if (Array.isArray(schema.allOf)) return sampleFromSchema(mergeAllOf(schema), mode, depth);
  for (const key of ["oneOf", "anyOf"] as const) {
    const options = schema[key];
    if (Array.isArray(options) && options.length) {
      const option = options.find((o) => isRecord(o) && o.type !== "null") ?? options[0];
      const merged = isRecord(option) && isRecord(schema.properties) ? { ...schema, [key]: undefined, ...option } : option;
      return sampleFromSchema(merged, mode, depth);
    }
  }

  if (depth > MAX_DEPTH) return undefined;

  switch (firstType(schema)) {
    case "object": {
      const result: Record<string, unknown> = {};
      const properties = isRecord(schema.properties) ? schema.properties : {};
      let count = 0;
      for (const [name, prop] of Object.entries(properties)) {
        if (count++ >= MAX_PROPERTIES) break;
        if (!isRecord(prop)) continue;
        if (mode === "request" && prop.readOnly === true) continue;
        if (mode === "response" && prop.writeOnly === true) continue;
        const value = sampleFromSchema(prop, mode, depth + 1);
        if (value !== undefined) result[name] = value;
      }
      if (!Object.keys(properties).length && isRecord(schema.additionalProperties)) {
        const value = sampleFromSchema(schema.additionalProperties, mode, depth + 1);
        if (value !== undefined) result.key = value;
      }
      return result;
    }
    case "array": {
      const item = sampleFromSchema(schema.items, mode, depth + 1);
      return item === undefined ? [] : [item];
    }
    case "string": {
      const format = typeof schema.format === "string" ? schema.format : "";
      if (format in STRING_FORMATS) return STRING_FORMATS[format];
      if (typeof schema.pattern === "string") return "string";
      return "string";
    }
    case "integer":
      return typeof schema.minimum === "number" ? Math.ceil(schema.minimum) : 0;
    case "number":
      return typeof schema.minimum === "number" ? schema.minimum : 0;
    case "boolean":
      return true;
    case "null":
      return null;
    case "file":
      return "";
    default:
      return undefined;
  }
}
