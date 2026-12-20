import { HTTP_METHODS, type AuthConfiguration, type ConversionOptions, type GroupBy, type HttpMethod, type OutputFormat } from "@specferry/core";
import { CliError, EXIT } from "./exit-codes";

export interface SharedFlags {
  name?: string;
  description?: string;
  groupBy?: string;
  split?: boolean;
  deprecated?: boolean;
  examples?: boolean;
  responseExamples?: boolean;
  descriptions?: boolean;
  baseUrl?: string;
  var?: string[];
  auth?: string;
  token?: string;
  username?: string;
  password?: string;
  apiKeyName?: string;
  apiKeyIn?: string;
  apiKeyValue?: string;
  methods?: string;
  services?: string;
  endpoints?: string;
  env?: string;
  header?: string[];
  timeout?: string;
  strictNetwork?: boolean;
}

const list = (value: string | undefined) =>
  value
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function collect(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

export function parseFormats(value: string | undefined): OutputFormat[] {
  const normalized = (value ?? "both").toLowerCase();
  if (normalized === "both" || normalized === "all") return ["postman", "bruno"];
  const formats = normalized.split(",").map((f) => f.trim());
  for (const format of formats) {
    if (format !== "postman" && format !== "bruno") {
      throw new CliError(`Unknown format "${format}".`, EXIT.USAGE, "Use --format postman, --format bruno or --format both.");
    }
  }
  return [...new Set(formats)] as OutputFormat[];
}

function parseAuth(flags: SharedFlags): AuthConfiguration | undefined {
  const type = flags.auth?.toLowerCase();
  if (!type) {
    if (flags.token) return { type: "bearer", token: flags.token };
    return undefined;
  }
  switch (type) {
    case "inherit":
    case "spec":
      return { type: "inherit" };
    case "none":
      return { type: "none" };
    case "bearer":
      return { type: "bearer", token: flags.token };
    case "basic":
      return { type: "basic", username: flags.username, password: flags.password };
    case "apikey":
    case "api-key": {
      if (!flags.apiKeyName) throw new CliError("--auth apikey requires --api-key-name.", EXIT.USAGE);
      const location = (flags.apiKeyIn ?? "header").toLowerCase();
      if (location !== "header" && location !== "query") throw new CliError("--api-key-in must be header or query.", EXIT.USAGE);
      return { type: "apiKey", name: flags.apiKeyName, in: location, value: flags.apiKeyValue };
    }
    default:
      throw new CliError(`Unknown auth type "${flags.auth}".`, EXIT.USAGE, "Use inherit, none, bearer, basic or apikey.");
  }
}

export function toConversionOptions(flags: SharedFlags): ConversionOptions {
  const options: ConversionOptions = {};
  if (flags.name) options.collectionName = flags.name;
  if (flags.description) options.collectionDescription = flags.description;
  if (flags.groupBy) {
    if (!["tag", "path", "none"].includes(flags.groupBy)) throw new CliError(`--group-by must be tag, path or none.`, EXIT.USAGE);
    options.groupBy = flags.groupBy as GroupBy;
  }
  if (flags.split) options.splitByService = true;
  if (flags.deprecated === false) options.includeDeprecated = false;
  if (flags.examples === false) options.includeRequestExamples = false;
  if (flags.responseExamples === false) options.includeResponseExamples = false;
  if (flags.descriptions === false) options.includeDescriptions = false;
  if (flags.baseUrl) options.baseUrl = flags.baseUrl;
  if (flags.env) options.environmentName = flags.env;

  if (flags.var?.length) {
    options.variables = {};
    for (const entry of flags.var) {
      const index = entry.indexOf("=");
      if (index < 1) throw new CliError(`Invalid --var "${entry}". Use --var name=value.`, EXIT.USAGE);
      options.variables[entry.slice(0, index).trim()] = entry.slice(index + 1);
    }
  }

  const auth = parseAuth(flags);
  if (auth) options.auth = auth;

  const methods = list(flags.methods)?.map((m) => m.toUpperCase());
  if (methods?.length) {
    const invalid = methods.filter((m) => !HTTP_METHODS.includes(m as HttpMethod));
    if (invalid.length) throw new CliError(`Unknown HTTP method(s): ${invalid.join(", ")}.`, EXIT.USAGE);
    options.methods = methods as HttpMethod[];
  }
  const services = list(flags.services);
  if (services?.length) options.services = services;
  const endpoints = list(flags.endpoints);
  if (endpoints?.length) options.endpointIds = endpoints;
  return options;
}

/** Extra headers used when fetching protected documentation (e.g. `-H "Authorization: Bearer x"`). */
export function parseHeaders(values: string[] | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const raw of values ?? []) {
    const index = raw.indexOf(":");
    if (index < 1) throw new CliError(`Invalid --header "${raw}". Use --header "Name: value".`, EXIT.USAGE);
    headers[raw.slice(0, index).trim()] = raw.slice(index + 1).trim();
  }
  return headers;
}

export function parseTimeout(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms < 100) throw new CliError("--timeout must be a number of milliseconds (>= 100).", EXIT.USAGE);
  return ms;
}
