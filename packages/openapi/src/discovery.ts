import { COMMON_SPEC_PATHS, ERROR_CODES, SpecferryError, type DiscoveryCandidate, type DiscoveryResult } from "@specferry/shared";
import type { DocumentFetcher, FetchedDocument } from "./net/fetcher";
import { isRecord, isSpecDocument, parseText, type RawDocument } from "./parse";

export interface DiscoveredSpecification {
  document: RawDocument;
  discovery: DiscoveryResult;
}

interface UiConfig {
  url?: string;
  urls: DiscoveryCandidate[];
  primaryName?: string;
  configUrl?: string;
  inlineSpec?: RawDocument;
}

const MAX_SCRIPT_FETCHES = 4;
const MAX_PROBES = 16;

/* -------------------------------------------------------------------------- */
/*                         Static HTML / JS inspection                        */
/* -------------------------------------------------------------------------- */

/**
 * Extracts a balanced `{...}` / `[...]` block starting at `start`, honouring
 * string literals. Used to lift inline specs out of Swagger UI init scripts
 * without executing any JavaScript.
 */
export function extractBalanced(text: string, start: number): string | undefined {
  const open = text[start];
  if (open !== "{" && open !== "[") return undefined;
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{" || ch === "[") {
      depth++;
    } else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
      if (depth < 0) return undefined;
    }
  }
  return undefined;
}

const STRING_VALUE = String.raw`(["'\x60])((?:(?!\1)[^\\]|\\.)*?)\1`;

function readStringProperty(text: string, key: string): string | undefined {
  const pattern = new RegExp(String.raw`(?<![A-Za-z0-9_$])["']?${key}["']?\s*:\s*${STRING_VALUE}`);
  const match = pattern.exec(text);
  return match?.[2]?.trim() || undefined;
}

function tryParseLiteral(literal: string): unknown {
  try {
    return JSON.parse(literal);
  } catch {
    return undefined;
  }
}

/** Parses Swagger UI / Redoc / Scalar / RapiDoc configuration out of HTML or JS source. */
export function parseUiConfig(source: string): UiConfig {
  const config: UiConfig = { urls: [] };
  let remaining = source;

  // Inline specs: NestJS (`"swaggerDoc": {...}`) and SwaggerUIBundle({ spec: {...} }).
  for (const key of ["swaggerDoc", "spec"]) {
    const pattern = new RegExp(String.raw`(?<![A-Za-z0-9_$])["']?${key}["']?\s*:\s*\{`, "g");
    let match: RegExpExecArray | null;
    while (!config.inlineSpec && (match = pattern.exec(source))) {
      const block = extractBalanced(source, match.index + match[0].length - 1);
      const parsed = block ? tryParseLiteral(block) : undefined;
      if (isSpecDocument(parsed)) config.inlineSpec = parsed;
    }
  }

  // `urls: [{ url, name }, ...]`
  const urlsMatch = /(?<![A-Za-z0-9_$])["']?urls["']?\s*:\s*\[/.exec(source);
  if (urlsMatch) {
    const start = urlsMatch.index + urlsMatch[0].length - 1;
    const block = extractBalanced(source, start);
    if (block) {
      const objectPattern = /\{[^{}]*\}/g;
      let obj: RegExpExecArray | null;
      while ((obj = objectPattern.exec(block))) {
        const url = readStringProperty(obj[0], "url");
        if (url) config.urls.push({ url, name: readStringProperty(obj[0], "name") });
      }
      remaining = source.slice(0, start) + source.slice(start + block.length);
    }
  }
  config.primaryName = readStringProperty(source, String.raw`urls\.primaryName`) ?? readStringProperty(source, "primaryName");
  config.url = readStringProperty(remaining, "url");
  config.configUrl = readStringProperty(source, "configUrl");

  // Redoc, RapiDoc, Scalar and Stoplight Elements.
  if (!config.url) {
    const attr =
      /<(?:redoc|rapi-doc|elements-api)\b[^>]*\b(?:spec-url|apiDescriptionUrl)\s*=\s*["']([^"']+)["']/i.exec(source) ??
      /\bdata-url\s*=\s*["']([^"']+)["']/i.exec(source) ??
      /Redoc\.init\(\s*["'`]([^"'`]+)["'`]/.exec(source);
    if (attr?.[1]) config.url = attr[1];
  }
  return config;
}

/** Script URLs on a docs page that may hold Swagger UI configuration. */
export function findConfigScripts(html: string, pageUrl: string): string[] {
  const page = new URL(pageUrl);
  const found: string[] = [];
  const pattern = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const src = match[1]!;
    if (/swagger-ui(-bundle|-standalone-preset|-es-bundle)?(\.min)?\.js|redoc\.standalone|rapidoc|jquery|react|polyfill/i.test(src)) continue;
    if (!/(init|config|swagger|openapi|docs|index)/i.test(src)) continue;
    try {
      const resolved = new URL(src, page);
      if (resolved.origin === page.origin) found.push(resolved.toString());
    } catch {
      // ignore malformed src attributes
    }
  }
  return [...new Set(found)].slice(0, MAX_SCRIPT_FETCHES);
}

/** Candidate spec locations for a URL, most specific first. */
export function commonSpecCandidates(rawUrl: string): string[] {
  const url = new URL(rawUrl);
  url.search = "";
  url.hash = "";
  const path = url.pathname.replace(/\/+$/, "").replace(/\/index\.html?$/i, "");
  const out: string[] = [];
  const add = (p: string) => out.push(new URL(p, url.origin).toString());

  if (path) {
    add(`${path}-json`); // NestJS: SwaggerModule.setup("api/docs") → /api/docs-json
    add(`${path}/json`); // Fastify swagger
    add(`${path}.json`);
    add(`${path}/openapi.json`);
    add(`${path}/swagger.json`);
    const parent = path.slice(0, path.lastIndexOf("/"));
    if (parent) {
      add(`${parent}/openapi.json`);
      add(`${parent}/swagger.json`);
      add(`${parent}-json`);
    }
  }
  for (const candidate of COMMON_SPEC_PATHS) add(`/${candidate}`);
  return [...new Set(out)].filter((candidate) => candidate !== rawUrl).slice(0, MAX_PROBES);
}

/* -------------------------------------------------------------------------- */
/*                                  Discovery                                 */
/* -------------------------------------------------------------------------- */

function asSpec(fetched: FetchedDocument): { document: RawDocument; format: "json" | "yaml" } | undefined {
  if (fetched.status < 200 || fetched.status >= 300) return undefined;
  if (/text\/html/.test(fetched.contentType) || /^\s*</.test(fetched.body)) return undefined;
  try {
    const { value, format } = parseText(fetched.body, fetched.contentType);
    return isSpecDocument(value) ? { document: value, format } : undefined;
  } catch {
    return undefined;
  }
}

async function loadSpecFrom(fetcher: DocumentFetcher, url: string): Promise<{ document: RawDocument; format: "json" | "yaml"; url: string }> {
  const fetched = await fetcher.fetch(url);
  if (fetched.status >= 400) {
    throw new SpecferryError(ERROR_CODES.HTTP_ERROR, `The documentation references ${url}, but it returned HTTP ${fetched.status}.`, {
      details: { url, status: fetched.status },
    });
  }
  const spec = asSpec(fetched);
  if (!spec) {
    throw new SpecferryError(ERROR_CODES.INVALID_SPECIFICATION, `The documentation references ${url}, but it is not a valid OpenAPI or Swagger document.`, {
      details: { url },
    });
  }
  return { ...spec, url: fetched.url };
}

async function resolveUiConfig(
  config: UiConfig,
  baseUrl: string,
  fetcher: DocumentFetcher,
  strategy: "swagger-ui-config" | "redoc",
): Promise<DiscoveredSpecification | undefined> {
  if (config.inlineSpec) {
    return {
      document: config.inlineSpec,
      discovery: { specUrl: baseUrl, strategy: "swagger-ui-inline", candidates: [], format: "json" },
    };
  }

  if (config.configUrl && !config.url && config.urls.length === 0) {
    const configResponse = await fetcher.fetch(new URL(config.configUrl, baseUrl).toString(), { accept: "application/json" });
    try {
      const parsed = parseText(configResponse.body, configResponse.contentType).value;
      if (isRecord(parsed)) {
        if (typeof parsed.url === "string") config.url = parsed.url;
        if (Array.isArray(parsed.urls)) {
          for (const entry of parsed.urls) {
            if (isRecord(entry) && typeof entry.url === "string") {
              config.urls.push({ url: entry.url, name: typeof entry.name === "string" ? entry.name : undefined });
            }
          }
        }
        if (typeof parsed["urls.primaryName"] === "string") config.primaryName = parsed["urls.primaryName"] as string;
      }
    } catch {
      // fall through to other strategies
    }
  }

  const candidates = config.urls.map((c) => ({ ...c, url: new URL(c.url, baseUrl).toString() }));
  const primary = candidates.find((c) => config.primaryName && c.name === config.primaryName) ?? candidates[0];
  const target = primary?.url ?? (config.url ? new URL(config.url, baseUrl).toString() : undefined);
  if (!target) return undefined;

  const spec = await loadSpecFrom(fetcher, target);
  return {
    document: spec.document,
    discovery: { specUrl: spec.url, strategy, candidates, format: spec.format },
  };
}

/**
 * Locates and loads the specification behind a URL. Strategies, in order:
 * 1. the URL itself returns a JSON/YAML spec;
 * 2. the URL is a Swagger UI / Redoc page: read `url`, `urls`, `configUrl` or an
 *    inline spec from its HTML and init scripts (never executed);
 * 3. probe a bounded list of conventional spec paths.
 */
export async function discoverSpecification(url: string, fetcher: DocumentFetcher): Promise<DiscoveredSpecification> {
  const initial = await fetcher.fetch(url);
  const direct = asSpec(initial);
  if (direct) {
    return { document: direct.document, discovery: { specUrl: initial.url, strategy: "direct", candidates: [], format: direct.format } };
  }

  const tried: string[] = [initial.url];
  const pageUrl = initial.url;
  const isOk = initial.status >= 200 && initial.status < 300;

  if (isOk) {
    // A JSON Swagger UI config document (e.g. /swagger-config).
    let uiConfig: UiConfig | undefined;
    if (!/^\s*</.test(initial.body)) {
      try {
        const parsed = parseText(initial.body, initial.contentType).value;
        if (isRecord(parsed) && (typeof parsed.url === "string" || Array.isArray(parsed.urls))) {
          uiConfig = parseUiConfig(JSON.stringify(parsed));
        }
      } catch {
        // not JSON / YAML
      }
    }

    if (!uiConfig) {
      uiConfig = parseUiConfig(initial.body);
      const hasConfig = uiConfig.inlineSpec || uiConfig.url || uiConfig.urls.length || uiConfig.configUrl;
      if (!hasConfig) {
        for (const scriptUrl of findConfigScripts(initial.body, pageUrl)) {
          tried.push(scriptUrl);
          try {
            const script = await fetcher.fetch(scriptUrl, { accept: "application/javascript, */*;q=0.5" });
            if (script.status !== 200) continue;
            const fromScript = parseUiConfig(script.body);
            if (fromScript.inlineSpec || fromScript.url || fromScript.urls.length || fromScript.configUrl) {
              uiConfig = fromScript;
              break;
            }
          } catch {
            // keep looking
          }
        }
      }
    }

    const isRedoc = /<redoc\b|Redoc\.init|rapi-doc|data-url=/i.test(initial.body);
    const resolved = await resolveUiConfig(uiConfig, pageUrl, fetcher, isRedoc ? "redoc" : "swagger-ui-config");
    if (resolved) return resolved;
  }

  for (const candidate of commonSpecCandidates(pageUrl)) {
    tried.push(candidate);
    try {
      const response = await fetcher.fetch(candidate, { accept: "application/json, application/yaml, */*;q=0.5" });
      const spec = asSpec(response);
      if (spec) {
        return { document: spec.document, discovery: { specUrl: response.url, strategy: "common-path", candidates: [], format: spec.format } };
      }
    } catch (error) {
      if (error instanceof SpecferryError && (error.code === ERROR_CODES.BLOCKED_ADDRESS || error.code === ERROR_CODES.DNS_LOOKUP_FAILED)) throw error;
    }
  }

  throw new SpecferryError(
    ERROR_CODES.DISCOVERY_FAILED,
    isOk
      ? `Could not find an OpenAPI or Swagger specification at ${url}.`
      : `${url} returned HTTP ${initial.status} and no specification was found at common locations.`,
    {
      hint: "Paste the direct link to the JSON or YAML specification (for example /openapi.json or /api-json), or upload the file.",
      details: { tried: tried.slice(0, 25), status: initial.status },
    },
  );
}
