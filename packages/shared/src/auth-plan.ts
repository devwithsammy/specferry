import type { ApiDefinition, AuthConfiguration, AuthenticationDefinition, EndpointDefinition, OAuth2Flow, SecurityRequirement } from "./types";

/**
 * Format-agnostic description of how a request authenticates. Generators
 * translate these into Postman auth objects or Bruno `auth:*` blocks.
 * Values are variable names, so secrets never end up hard-coded in requests.
 */
export type AuthDescriptor =
  | { type: "none" }
  | { type: "bearer"; tokenVar: string }
  | { type: "basic"; usernameVar: string; passwordVar: string }
  | { type: "digest"; usernameVar: string; passwordVar: string }
  | { type: "apiKey"; name: string; in: "header" | "query" | "cookie"; valueVar: string }
  | {
      type: "oauth2";
      flow: OAuth2Flow;
      scopes: string[];
      tokenVar: string;
      clientIdVar: string;
      clientSecretVar: string;
    };

export interface AuthVariable {
  key: string;
  value: string;
  secret: boolean;
  description?: string;
}

export type EndpointAuth =
  | { mode: "inherit"; extras: AuthDescriptor[] }
  | { mode: "override"; auth: AuthDescriptor; extras: AuthDescriptor[] };

export interface AuthPlan {
  collection: AuthDescriptor;
  variables: AuthVariable[];
  forEndpoint(endpoint: EndpointDefinition): EndpointAuth;
}

function camel(value: string): string {
  const parts = value.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  if (!parts.length) return "auth";
  const joined = parts.map((p, i) => (i === 0 ? p.charAt(0).toLowerCase() + p.slice(1) : p.charAt(0).toUpperCase() + p.slice(1))).join("");
  return /^[0-9]/.test(joined) ? `_${joined}` : joined;
}

function same(a: AuthDescriptor, b: AuthDescriptor): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Decides collection-level and per-request authentication.
 *
 * - `inherit` (default): the first representable scheme of the global security
 *   requirement becomes the collection auth. Requests that use it inherit it,
 *   requests with different security override it, and explicitly public
 *   requests (`security: []`) use no auth. Additional API keys required in the
 *   same requirement are emitted as extra headers / query params.
 * - `none` / `bearer` / `basic` / `apiKey`: applied once at collection level.
 */
export function createAuthPlan(api: ApiDefinition, config: AuthConfiguration = { type: "inherit" }): AuthPlan {
  const variables = new Map<string, AuthVariable>();
  const addVar = (key: string, value = "", secret = true, description?: string): string => {
    if (!variables.has(key)) variables.set(key, { key, value, secret, description });
    return key;
  };

  if (config.type !== "inherit") {
    let collection: AuthDescriptor = { type: "none" };
    if (config.type === "bearer") collection = { type: "bearer", tokenVar: addVar("bearerToken", config.token ?? "") };
    if (config.type === "basic") {
      collection = {
        type: "basic",
        usernameVar: addVar("username", config.username ?? "", false),
        passwordVar: addVar("password", config.password ?? ""),
      };
    }
    if (config.type === "apiKey") collection = { type: "apiKey", name: config.name, in: config.in, valueVar: addVar("apiKey", config.value ?? "") };
    return {
      collection,
      variables: [...variables.values()],
      forEndpoint: () => ({ mode: "inherit", extras: [] }),
    };
  }

  const schemes = new Map(api.securitySchemes.map((s) => [s.key, s]));
  const bearerCount = api.securitySchemes.filter((s) => s.type === "bearer").length;
  const cache = new Map<string, AuthDescriptor | undefined>();

  const describe = (key: string, scopes: string[]): AuthDescriptor | undefined => {
    const cacheKey = `${key}|${scopes.join(" ")}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const scheme: AuthenticationDefinition | undefined = schemes.get(key);
    let result: AuthDescriptor | undefined;
    const prefix = camel(key);
    switch (scheme?.type) {
      case "bearer":
        result = { type: "bearer", tokenVar: addVar(bearerCount > 1 ? `${prefix}Token` : "bearerToken", "", true, scheme.description) };
        break;
      case "basic":
      case "digest":
        result = {
          type: scheme.type,
          usernameVar: addVar(`${prefix}Username`, "", false),
          passwordVar: addVar(`${prefix}Password`, ""),
        } as AuthDescriptor;
        break;
      case "apiKey":
        result = { type: "apiKey", name: scheme.name ?? key, in: scheme.in ?? "header", valueVar: addVar(prefix, "", true, scheme.description) };
        break;
      case "oauth2": {
        const flow = scheme.flows?.[0];
        if (flow) {
          result = {
            type: "oauth2",
            flow,
            scopes: scopes.length ? scopes : Object.keys(flow.scopes),
            tokenVar: addVar(`${prefix}AccessToken`, ""),
            clientIdVar: addVar(`${prefix}ClientId`, "", false),
            clientSecretVar: addVar(`${prefix}ClientSecret`, ""),
          };
        }
        break;
      }
      case "openIdConnect":
        // No discovery at generation time: send a bearer token obtained elsewhere.
        result = { type: "bearer", tokenVar: addVar(`${prefix}Token`, "", true, scheme.openIdConnectUrl ? `OpenID Connect: ${scheme.openIdConnectUrl}` : undefined) };
        break;
      default:
        result = undefined;
    }
    cache.set(cacheKey, result);
    return result;
  };

  /** Primary auth + extra API keys for one requirement list (first satisfiable alternative wins). */
  const resolve = (security: SecurityRequirement[]): { primary: AuthDescriptor; extras: AuthDescriptor[] } | undefined => {
    if (!security.length) return { primary: { type: "none" }, extras: [] };
    for (const requirement of security) {
      if (!requirement.schemes.length) return { primary: { type: "none" }, extras: [] };
      const described = requirement.schemes.map((s) => describe(s.key, s.scopes)).filter((d): d is AuthDescriptor => Boolean(d));
      if (!described.length) continue;
      const primary = described.find((d) => d.type !== "apiKey") ?? described[0]!;
      return { primary, extras: described.filter((d) => d !== primary && d.type === "apiKey") };
    }
    return undefined;
  };

  const global = resolve(api.globalSecurity);
  const collection = global?.primary ?? { type: "none" };

  return {
    collection,
    get variables() {
      return [...variables.values()];
    },
    forEndpoint(endpoint) {
      const resolved = resolve(endpoint.security);
      if (!resolved) return { mode: "inherit", extras: [] };
      if (same(resolved.primary, collection)) return { mode: "inherit", extras: resolved.extras };
      return { mode: "override", auth: resolved.primary, extras: resolved.extras };
    },
  };
}
