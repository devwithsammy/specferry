import {
  HTTP_METHODS,
  humanize,
  type ApiDefinition,
  type ApiMetadata,
  type AuthenticationDefinition,
  type ConversionWarning,
  type EndpointDefinition,
  type HttpMethod,
  type MediaContent,
  type MediaExample,
  type OAuth2Flow,
  type ParameterDefinition,
  type ParameterLocation,
  type RequestBodyDefinition,
  type ResponseDefinition,
  type SchemaObject,
  type SecurityRequirement,
  type ServerDefinition,
} from "@specferry/shared";
import { groupEndpoints } from "./grouping";
import { detectSpecVersion, isRecord, type RawDocument } from "./parse";
import type { RefResolver } from "./refs";
import { sampleFromSchema, type SampleMode } from "./sample";

type Obj = Record<string, unknown>;

export interface ExtractOptions {
  /** URL the spec was loaded from, used to resolve relative server URLs. */
  sourceUrl?: string;
}

const LOWER_METHODS = HTTP_METHODS.map((m) => m.toLowerCase());
const PARAM_LOCATIONS: ParameterLocation[] = ["path", "query", "header", "cookie"];
const V2_SCHEMA_KEYS = [
  "type",
  "format",
  "items",
  "enum",
  "default",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "pattern",
  "collectionFormat",
  "multipleOf",
  "uniqueItems",
  "exclusiveMinimum",
  "exclusiveMaximum",
];

const str = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const obj = (value: unknown): Obj => (isRecord(value) ? value : {});

class Extractor {
  private readonly warnings: ConversionWarning[] = [];
  private readonly isV2: boolean;
  private readonly securityKeys = new Set<string>();

  constructor(
    private readonly doc: RawDocument,
    private readonly resolver: RefResolver,
    private readonly options: ExtractOptions,
  ) {
    this.isV2 = doc.swagger !== undefined;
  }

  run(): ApiDefinition {
    const version = detectSpecVersion(this.doc);
    const info = obj(this.resolver.deref(this.doc.info));
    const metadata: ApiMetadata = {
      title: str(info.title) ?? "Untitled API",
      version: str(String(info.version ?? "")) ?? "1.0.0",
      description: str(info.description),
      specVersion: version.specVersion,
      rawSpecVersion: version.raw,
      termsOfService: str(info.termsOfService),
      contact: isRecord(info.contact)
        ? { name: str(info.contact.name), email: str(info.contact.email), url: str(info.contact.url) }
        : undefined,
      license: isRecord(info.license) ? { name: str(info.license.name), url: str(info.license.url) } : undefined,
      sourceUrl: this.options.sourceUrl,
    };

    const securitySchemes = this.extractSecuritySchemes();
    for (const scheme of securitySchemes) this.securityKeys.add(scheme.key);
    const servers = this.isV2 ? this.v2Servers() : this.v3Servers(this.doc.servers, "servers");
    if (!servers.length) {
      this.warnings.push({ code: "NO_SERVERS", message: "The specification does not define a server URL. Set a base URL before sending requests." });
    }
    const globalSecurity = this.parseSecurity(this.doc.security, "security") ?? [];
    const endpoints = this.extractEndpoints(globalSecurity);

    const tagDefinitions = arr(this.doc.tags)
      .filter(isRecord)
      .map((t) => ({ name: String(t.name ?? ""), description: str(t.description) }))
      .filter((t) => t.name);
    const grouped = groupEndpoints(endpoints, "tag", tagDefinitions);

    return {
      metadata,
      servers,
      globalSecurity,
      securitySchemes,
      endpoints: grouped.endpoints,
      services: grouped.services,
      warnings: [...this.resolver.warnings, ...this.warnings],
    };
  }

  /* -------------------------------- Servers -------------------------------- */

  private absolutize(url: string, pointer: string): string {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url.replace(/\/+$/, "");
    const source = this.options.sourceUrl;
    if (source && /^https?:/i.test(source)) {
      return new URL(url || "/", source).toString().replace(/\/+$/, "");
    }
    this.warnings.push({
      code: "RELATIVE_SERVER_URL",
      message: `Server URL "${url}" is relative and no source URL is known. Set a base URL before sending requests.`,
      pointer,
    });
    return url.replace(/\/+$/, "");
  }

  private v3Servers(raw: unknown, pointer: string): ServerDefinition[] {
    const list = arr(this.resolver.deref(raw)).filter(isRecord);
    if (!list.length && pointer === "servers") {
      // OpenAPI default: a single server at "/" relative to the document.
      if (this.options.sourceUrl && /^https?:/i.test(this.options.sourceUrl)) {
        const url = new URL("/", this.options.sourceUrl).toString().replace(/\/+$/, "");
        return [{ url, template: "/", variables: [] }];
      }
      return [];
    }
    return list.map((server, index) => {
      const template = String(server.url ?? "/");
      const variables = Object.entries(obj(server.variables)).map(([name, v]) => {
        const variable = obj(v);
        return {
          name,
          default: String(variable.default ?? ""),
          enum: Array.isArray(variable.enum) ? variable.enum.map(String) : undefined,
          description: str(variable.description),
        };
      });
      let url = template;
      for (const variable of variables) url = url.split(`{${variable.name}}`).join(variable.default);
      return { url: this.absolutize(url, `${pointer}[${index}]`), template, description: str(server.description), variables };
    });
  }

  private v2Servers(): ServerDefinition[] {
    const source = this.options.sourceUrl && /^https?:/i.test(this.options.sourceUrl) ? new URL(this.options.sourceUrl) : undefined;
    const host = str(this.doc.host) ?? source?.host;
    if (!host) return [];
    const basePath = str(this.doc.basePath) ?? "";
    const schemes = arr(this.doc.schemes).map(String);
    const preferred = schemes.includes("https") ? "https" : schemes[0] ?? source?.protocol.replace(":", "") ?? "https";
    const url = `${preferred}://${host}${basePath.startsWith("/") || !basePath ? basePath : `/${basePath}`}`.replace(/\/+$/, "");
    return [{ url, template: url, variables: [] }];
  }

  /* -------------------------------- Security ------------------------------- */

  private extractSecuritySchemes(): AuthenticationDefinition[] {
    const raw = this.isV2 ? this.doc.securityDefinitions : obj(this.doc.components).securitySchemes;
    const schemes = obj(this.resolver.deref(raw));
    const out: AuthenticationDefinition[] = [];
    for (const [key, value] of Object.entries(schemes)) {
      if (!isRecord(value)) continue;
      const description = str(value.description);
      const type = String(value.type ?? "");
      if (type === "apiKey") {
        const location = String(value.in ?? "header");
        out.push({ key, type: "apiKey", description, name: str(value.name) ?? key, in: location === "query" || location === "cookie" ? location : "header" });
      } else if (type === "basic") {
        out.push({ key, type: "basic", description, scheme: "basic" });
      } else if (type === "http") {
        const scheme = String(value.scheme ?? "").toLowerCase();
        if (scheme === "bearer") out.push({ key, type: "bearer", description, scheme, bearerFormat: str(value.bearerFormat) });
        else if (scheme === "basic") out.push({ key, type: "basic", description, scheme });
        else if (scheme === "digest") out.push({ key, type: "digest", description, scheme });
        else {
          out.push({ key, type: "unsupported", description, scheme });
          this.warnings.push({ code: "UNSUPPORTED_AUTH", message: `HTTP auth scheme "${scheme}" (${key}) cannot be represented and was skipped.` });
        }
      } else if (type === "oauth2") {
        out.push({ key, type: "oauth2", description, flows: this.isV2 ? this.v2Flows(value) : this.v3Flows(value) });
      } else if (type === "openIdConnect") {
        out.push({ key, type: "openIdConnect", description, openIdConnectUrl: str(value.openIdConnectUrl) });
      } else {
        out.push({ key, type: "unsupported", description });
        this.warnings.push({ code: "UNSUPPORTED_AUTH", message: `Security scheme "${key}" of type "${type}" cannot be represented and was skipped.` });
      }
    }
    return out;
  }

  private v3Flows(value: Obj): OAuth2Flow[] {
    const flows = obj(value.flows);
    const out: OAuth2Flow[] = [];
    for (const type of ["authorizationCode", "implicit", "password", "clientCredentials"] as const) {
      const flow = flows[type];
      if (!isRecord(flow)) continue;
      out.push({
        type,
        authorizationUrl: str(flow.authorizationUrl),
        tokenUrl: str(flow.tokenUrl),
        refreshUrl: str(flow.refreshUrl),
        scopes: Object.fromEntries(Object.entries(obj(flow.scopes)).map(([k, v]) => [k, String(v ?? "")])),
      });
    }
    return out;
  }

  private v2Flows(value: Obj): OAuth2Flow[] {
    const map: Record<string, OAuth2Flow["type"]> = {
      implicit: "implicit",
      password: "password",
      application: "clientCredentials",
      accessCode: "authorizationCode",
    };
    const type = map[String(value.flow ?? "")] ?? "authorizationCode";
    return [
      {
        type,
        authorizationUrl: str(value.authorizationUrl),
        tokenUrl: str(value.tokenUrl),
        scopes: Object.fromEntries(Object.entries(obj(value.scopes)).map(([k, v]) => [k, String(v ?? "")])),
      },
    ];
  }

  /** Returns `undefined` when security is not declared at this level (so the caller inherits). */
  private parseSecurity(raw: unknown, pointer: string): SecurityRequirement[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    return raw.filter(isRecord).map((requirement) => ({
      schemes: Object.entries(requirement)
        .filter(([key]) => {
          if (this.securityKeys.has(key)) return true;
          this.warnings.push({ code: "UNKNOWN_SECURITY_SCHEME", message: `Security requirement references unknown scheme "${key}".`, pointer });
          return false;
        })
        .map(([key, scopes]) => ({ key, scopes: arr(scopes).map(String) })),
    }));
  }

  /* -------------------------------- Endpoints ------------------------------ */

  private extractEndpoints(globalSecurity: SecurityRequirement[]): EndpointDefinition[] {
    const endpoints: EndpointDefinition[] = [];
    const operationIds = new Map<string, string>();
    const paths = obj(this.doc.paths);

    for (const [path, rawItem] of Object.entries(paths)) {
      if (path.startsWith("x-")) continue;
      const item = obj(this.resolver.deref(rawItem));
      const pointer = `paths.${path}`;
      const pathParameters = arr(item.parameters);
      const pathServers = this.isV2 ? [] : this.v3Servers(item.servers, `${pointer}.servers`);

      // Keep the order operations are documented in.
      for (const method of Object.keys(item).map((k) => k.toLowerCase()).filter((k) => LOWER_METHODS.includes(k))) {
        const operation = item[method] ?? item[method.toUpperCase()];
        const opPointer = `${pointer}.${method}`;
        if (!isRecord(operation)) {
          this.warnings.push({ code: "INVALID_OPERATION", message: `Operation ${method.toUpperCase()} ${path} is not an object and was kept as a bare request.`, pointer: opPointer });
        }
        const op = obj(operation);
        const upper = method.toUpperCase() as HttpMethod;
        const operationId = str(op.operationId);
        if (operationId) {
          const previous = operationIds.get(operationId);
          if (previous) {
            this.warnings.push({
              code: "DUPLICATE_OPERATION_ID",
              message: `operationId "${operationId}" is used by both ${previous} and ${upper} ${path}.`,
              pointer: opPointer,
            });
          } else operationIds.set(operationId, `${upper} ${path}`);
        }

        const merged = this.mergeParameters(pathParameters, arr(op.parameters), opPointer);
        const { parameters, requestBody } = this.isV2 ? this.v2Parameters(merged, op) : { parameters: this.v3Parameters(merged), requestBody: this.v3RequestBody(op.requestBody) };

        // Every templated path segment must be backed by a parameter, even if undocumented.
        for (const match of path.matchAll(/\{([^}]+)\}/g)) {
          const name = match[1]!;
          if (!parameters.some((p) => p.in === "path" && p.name === name)) {
            parameters.unshift({ name, in: "path", required: true, deprecated: false, exampleFromSpec: false, example: "" });
          }
        }

        const summary = str(op.summary);
        endpoints.push({
          id: `${method} ${path}`,
          method: upper,
          path,
          name: summary ?? (operationId ? humanize(operationId) : `${upper} ${path}`),
          operationId,
          summary,
          description: str(op.description),
          tags: arr(op.tags).map(String).filter(Boolean),
          service: "",
          deprecated: op.deprecated === true,
          parameters,
          requestBody,
          responses: this.isV2 ? this.v2Responses(op) : this.v3Responses(op.responses),
          security: this.parseSecurity(op.security, `${opPointer}.security`) ?? globalSecurity,
          servers: this.isV2 ? [] : op.servers ? this.v3Servers(op.servers, `${opPointer}.servers`) : pathServers,
        });
      }
    }
    return endpoints;
  }

  /** Operation parameters override path-level ones with the same name + location. */
  private mergeParameters(pathLevel: unknown[], operationLevel: unknown[], pointer: string): Obj[] {
    const merged = new Map<string, Obj>();
    for (const raw of [...pathLevel, ...operationLevel]) {
      const param = this.resolver.deref(raw);
      if (!isRecord(param) || typeof param.name !== "string" || typeof param.in !== "string") {
        this.warnings.push({ code: "INVALID_OPERATION", message: "Skipped a parameter without `name` or `in`.", pointer });
        continue;
      }
      merged.set(`${param.in}:${param.name}`, param);
    }
    return [...merged.values()];
  }

  private paramExample(param: Obj, schema: SchemaObject | undefined): { example: unknown; fromSpec: boolean } {
    if (param.example !== undefined) return { example: param.example, fromSpec: true };
    if (param["x-example"] !== undefined) return { example: param["x-example"], fromSpec: true };
    const examples = Object.values(obj(param.examples)).filter(isRecord);
    if (examples[0] && examples[0].value !== undefined) return { example: examples[0].value, fromSpec: true };
    if (schema) {
      if (schema.example !== undefined) return { example: schema.example, fromSpec: true };
      if (schema.default !== undefined) return { example: schema.default, fromSpec: true };
      if (Array.isArray(schema.enum) && schema.enum.length) return { example: schema.enum[0], fromSpec: true };
      return { example: sampleFromSchema(schema, "request"), fromSpec: false };
    }
    return { example: undefined, fromSpec: false };
  }

  private buildParameter(param: Obj, schema: SchemaObject | undefined): ParameterDefinition {
    const location = param.in as ParameterLocation;
    const { example, fromSpec } = this.paramExample(param, schema);
    return {
      name: String(param.name),
      in: location,
      required: location === "path" ? true : param.required === true,
      description: str(param.description),
      deprecated: param.deprecated === true,
      schema,
      example,
      exampleFromSpec: fromSpec,
    };
  }

  private v3Parameters(params: Obj[]): ParameterDefinition[] {
    return params
      .filter((p) => PARAM_LOCATIONS.includes(p.in as ParameterLocation))
      .map((param) => {
        let schema = isRecord(param.schema) ? (param.schema as SchemaObject) : undefined;
        if (!schema && isRecord(param.content)) {
          const first = Object.values(param.content).find(isRecord);
          if (first && isRecord(first.schema)) schema = first.schema as SchemaObject;
        }
        return this.buildParameter(param, schema);
      });
  }

  private v2Parameters(params: Obj[], op: Obj): { parameters: ParameterDefinition[]; requestBody?: RequestBodyDefinition } {
    const parameters: ParameterDefinition[] = [];
    const consumes = arr(op.consumes ?? this.doc.consumes).map(String);
    let requestBody: RequestBodyDefinition | undefined;
    const formProperties: Record<string, SchemaObject> = {};
    const formRequired: string[] = [];
    let hasFile = false;

    for (const param of params) {
      if (param.in === "body") {
        const schema = isRecord(param.schema) ? (param.schema as SchemaObject) : undefined;
        const mediaTypes = consumes.filter((c) => !/form/.test(c));
        const types = mediaTypes.length ? mediaTypes : ["application/json"];
        const explicit = param["x-example"] ?? param.example;
        requestBody = {
          required: param.required === true,
          description: str(param.description),
          contents: types.map((mediaType) => this.media(mediaType, schema, explicit, undefined, "request")),
        };
      } else if (param.in === "formData") {
        const schema: SchemaObject = {};
        for (const key of V2_SCHEMA_KEYS) if (param[key] !== undefined) schema[key] = param[key];
        if (param.description) schema.description = param.description;
        if (param.type === "file") {
          hasFile = true;
          schema.type = "string";
          schema.format = "binary";
        }
        formProperties[String(param.name)] = schema;
        if (param.required === true) formRequired.push(String(param.name));
      } else if (PARAM_LOCATIONS.includes(param.in as ParameterLocation)) {
        const schema: SchemaObject = {};
        for (const key of V2_SCHEMA_KEYS) if (param[key] !== undefined) schema[key] = param[key];
        parameters.push(this.buildParameter(param, Object.keys(schema).length ? schema : undefined));
      }
    }

    if (Object.keys(formProperties).length) {
      const mediaType = hasFile || consumes.includes("multipart/form-data") ? "multipart/form-data" : "application/x-www-form-urlencoded";
      const schema: SchemaObject = { type: "object", properties: formProperties, ...(formRequired.length ? { required: formRequired } : {}) };
      requestBody = { required: formRequired.length > 0, contents: [this.media(mediaType, schema, undefined, undefined, "request")] };
    }
    return { parameters, requestBody };
  }

  private media(mediaType: string, schema: SchemaObject | undefined, explicit: unknown, examplesMap: unknown, mode: SampleMode): MediaContent {
    const examples: MediaExample[] = Object.entries(obj(examplesMap))
      .filter(([, value]) => isRecord(value) && value.value !== undefined)
      .map(([name, value]) => ({ name, summary: str((value as Obj).summary), value: (value as Obj).value }));
    let example: unknown = explicit;
    let fromSpec = explicit !== undefined;
    if (example === undefined && examples[0]) {
      example = examples[0].value;
      fromSpec = true;
    }
    if (example === undefined && schema) {
      if (schema.example !== undefined) {
        example = schema.example;
        fromSpec = true;
      } else {
        example = sampleFromSchema(schema, mode);
      }
    }
    return { mediaType, schema, example, exampleFromSpec: fromSpec, examples };
  }

  private v3RequestBody(raw: unknown): RequestBodyDefinition | undefined {
    const body = this.resolver.deref(raw);
    if (!isRecord(body)) return undefined;
    const contents = Object.entries(obj(body.content)).map(([mediaType, value]) => {
      const m = obj(value);
      return this.media(mediaType, isRecord(m.schema) ? (m.schema as SchemaObject) : undefined, m.example, m.examples, "request");
    });
    return { required: body.required === true, description: str(body.description), contents };
  }

  private v3Responses(raw: unknown): ResponseDefinition[] {
    return Object.entries(obj(this.resolver.deref(raw)))
      .filter(([status]) => !status.startsWith("x-"))
      .map(([status, value]) => {
        const response = obj(value);
        return {
          status,
          description: str(response.description),
          headers: Object.entries(obj(response.headers)).map(([name, h]) => ({
            name,
            description: str(obj(h).description),
            schema: isRecord(obj(h).schema) ? (obj(h).schema as SchemaObject) : undefined,
          })),
          contents: Object.entries(obj(response.content)).map(([mediaType, media]) => {
            const m = obj(media);
            return this.media(mediaType, isRecord(m.schema) ? (m.schema as SchemaObject) : undefined, m.example, m.examples, "response");
          }),
        };
      });
  }

  private v2Responses(op: Obj): ResponseDefinition[] {
    const produces = arr(op.produces ?? this.doc.produces).map(String);
    return Object.entries(obj(this.resolver.deref(op.responses)))
      .filter(([status]) => !status.startsWith("x-"))
      .map(([status, value]) => {
        const response = obj(value);
        const schema = isRecord(response.schema) ? (response.schema as SchemaObject) : undefined;
        const examples = obj(response.examples);
        const mediaTypes = new Set<string>([...Object.keys(examples)]);
        if (schema) for (const p of produces.length ? produces : ["application/json"]) mediaTypes.add(p);
        return {
          status,
          description: str(response.description),
          headers: Object.entries(obj(response.headers)).map(([name, h]) => ({ name, description: str(obj(h).description), schema: obj(h) as SchemaObject })),
          contents: [...mediaTypes].map((mediaType) => this.media(mediaType, schema, examples[mediaType], undefined, "response")),
        };
      });
  }
}

/** Normalises a (Swagger 2.0 or OpenAPI 3.x) document into Specferry's `ApiDefinition`. */
export function extractApiDefinition(doc: RawDocument, resolver: RefResolver, options: ExtractOptions = {}): ApiDefinition {
  return new Extractor(doc, resolver, options).run();
}
