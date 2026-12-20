import {
  HTTP_STATUS_TEXT,
  POSTMAN_SCHEMA_URL,
  acceptHeader,
  bodyText,
  classifyMediaType,
  createAuthPlan,
  endpointDocs,
  formFields,
  isReservedHeader,
  parameterValue,
  pathVariableName,
  pickBodyContent,
  statusCode,
  toColonPath,
  type ApiDefinition,
  type AuthDescriptor,
  type EndpointDefinition,
  type MediaContent,
  type ResolvedConversionOptions,
} from "@specferry/shared";
import type {
  PostmanAuth,
  PostmanBody,
  PostmanCollection,
  PostmanFolder,
  PostmanItem,
  PostmanKeyValue,
  PostmanRequest,
  PostmanRequestItem,
  PostmanResponse,
  PostmanVariable,
} from "./types";

export type * from "./types";

const v = (name: string) => `{{${name}}}`;
const kv = (key: string, value: string): PostmanKeyValue => ({ key, value, type: "string" });

function toPostmanAuth(auth: AuthDescriptor): PostmanAuth {
  switch (auth.type) {
    case "none":
      return { type: "noauth" };
    case "bearer":
      return { type: "bearer", bearer: [kv("token", v(auth.tokenVar))] };
    case "basic":
      return { type: "basic", basic: [kv("username", v(auth.usernameVar)), kv("password", v(auth.passwordVar))] };
    case "digest":
      return { type: "digest", digest: [kv("username", v(auth.usernameVar)), kv("password", v(auth.passwordVar))] };
    case "apiKey":
      // Postman's apikey auth supports header and query; cookies are sent as a header instead.
      return {
        type: "apikey",
        apikey: [kv("key", auth.name), kv("value", v(auth.valueVar)), kv("in", auth.in === "query" ? "query" : "header")],
      };
    case "oauth2": {
      const grant = {
        authorizationCode: "authorization_code",
        implicit: "implicit",
        password: "password_credentials",
        clientCredentials: "client_credentials",
      }[auth.flow.type];
      const entries: PostmanKeyValue[] = [
        kv("grant_type", grant),
        kv("accessToken", v(auth.tokenVar)),
        kv("clientId", v(auth.clientIdVar)),
        kv("clientSecret", v(auth.clientSecretVar)),
        kv("scope", auth.scopes.join(" ")),
        kv("addTokenTo", "header"),
      ];
      if (auth.flow.authorizationUrl) entries.push(kv("authUrl", auth.flow.authorizationUrl));
      if (auth.flow.tokenUrl) entries.push(kv("accessTokenUrl", auth.flow.tokenUrl));
      return { type: "oauth2", oauth2: entries };
    }
  }
}

function language(mediaType: string): "json" | "xml" | "text" | "html" {
  const kind = classifyMediaType(mediaType);
  if (kind === "json") return "json";
  if (kind === "xml") return "xml";
  if (mediaType.includes("html")) return "html";
  return "text";
}

function buildBody(content: MediaContent, options: ResolvedConversionOptions): PostmanBody {
  const kind = classifyMediaType(content.mediaType);
  if (kind === "form-urlencoded") {
    return {
      mode: "urlencoded",
      urlencoded: formFields(content, options.includeRequestExamples).map((field) => ({
        key: field.name,
        value: field.value,
        type: "text" as const,
        ...(options.includeDescriptions && field.description ? { description: field.description } : {}),
        ...(field.required ? {} : { disabled: !field.value }),
      })),
    };
  }
  if (kind === "multipart") {
    return {
      mode: "formdata",
      formdata: formFields(content, options.includeRequestExamples).map((field) =>
        field.type === "file"
          ? { key: field.name, type: "file" as const, src: [], ...(options.includeDescriptions && field.description ? { description: field.description } : {}) }
          : {
              key: field.name,
              value: field.value,
              type: "text" as const,
              ...(options.includeDescriptions && field.description ? { description: field.description } : {}),
            },
      ),
    };
  }
  if (kind === "binary") return { mode: "file", file: { src: null } };
  return { mode: "raw", raw: bodyText(content, options.includeRequestExamples), options: { raw: { language: language(content.mediaType) } } };
}

function applyExtras(extras: AuthDescriptor[], headers: PostmanKeyValue[], query: PostmanKeyValue[]): void {
  for (const extra of extras) {
    if (extra.type !== "apiKey") continue;
    if (extra.in === "query") query.push({ key: extra.name, value: v(extra.valueVar) });
    else if (extra.in === "cookie") headers.push({ key: "Cookie", value: `${extra.name}=${v(extra.valueVar)}` });
    else headers.push({ key: extra.name, value: v(extra.valueVar) });
  }
}

class PostmanBuilder {
  private readonly plan;
  private readonly baseUrl: string;

  constructor(
    private readonly api: ApiDefinition,
    private readonly options: ResolvedConversionOptions,
  ) {
    this.plan = createAuthPlan(api, options.auth);
    this.baseUrl = options.baseUrl ?? api.servers[0]?.url ?? "";
  }

  private request(endpoint: EndpointDefinition): PostmanRequest {
    const { options } = this;
    const describe = (text?: string) => (options.includeDescriptions && text ? { description: text } : {});
    const headers: PostmanKeyValue[] = [];
    const query: PostmanKeyValue[] = [];
    const pathVariables: PostmanKeyValue[] = [];
    const cookies: string[] = [];

    for (const param of endpoint.parameters) {
      if (param.deprecated && !options.includeDeprecated) continue;
      const { value, enabled } = parameterValue(param, options.includeRequestExamples);
      if (param.in === "path") {
        pathVariables.push({ key: pathVariableName(param.name), value, ...describe(param.description) });
      } else if (param.in === "query") {
        query.push({ key: param.name, value, ...describe(param.description), ...(enabled ? {} : { disabled: true }) });
      } else if (param.in === "header") {
        if (isReservedHeader(param.name)) continue;
        headers.push({ key: param.name, value, ...describe(param.description), ...(enabled ? {} : { disabled: true }) });
      } else if (param.in === "cookie" && (enabled || value)) {
        cookies.push(`${param.name}=${value}`);
      }
    }
    if (cookies.length) headers.push({ key: "Cookie", value: cookies.join("; ") });

    const content = pickBodyContent(endpoint.requestBody);
    let body: PostmanBody | undefined;
    if (content) {
      const kind = classifyMediaType(content.mediaType);
      // Postman sets the multipart boundary itself.
      if (kind !== "multipart") headers.unshift({ key: "Content-Type", value: content.mediaType === "*/*" ? "application/json" : content.mediaType });
      body = buildBody(content, options);
    }
    const accept = acceptHeader(endpoint);
    if (accept) headers.push({ key: "Accept", value: accept });

    const auth = this.plan.forEndpoint(endpoint);
    applyExtras(auth.extras, headers, query);

    const override = endpoint.servers[0]?.url;
    const host = override && override !== this.baseUrl ? override : v("baseUrl");
    const colonPath = toColonPath(endpoint.path);
    const path = colonPath.split("/").filter(Boolean);
    const queryString = query
      .filter((q) => !q.disabled)
      .map((q) => `${q.key}=${q.value}`)
      .join("&");

    const request: PostmanRequest = {
      method: endpoint.method,
      header: headers,
      url: {
        raw: `${host}${colonPath}${queryString ? `?${queryString}` : ""}`,
        host: [host],
        path,
        ...(query.length ? { query } : {}),
        ...(pathVariables.length ? { variable: pathVariables } : {}),
      },
      ...(body ? { body } : {}),
      ...(auth.mode === "override" ? { auth: toPostmanAuth(auth.auth) } : {}),
    };
    const docs = endpointDocs(endpoint, options);
    if (docs) request.description = docs;
    return request;
  }

  private responses(endpoint: EndpointDefinition, request: PostmanRequest): PostmanResponse[] {
    if (!this.options.includeResponseExamples) return [];
    const out: PostmanResponse[] = [];
    for (const response of endpoint.responses) {
      const code = statusCode(response.status);
      for (const content of response.contents.slice(0, 3)) {
        const examples = content.examples.length
          ? content.examples.map((e) => ({ name: e.summary ?? e.name, value: e.value }))
          : content.example !== undefined
            ? [{ name: response.description ?? HTTP_STATUS_TEXT[code] ?? response.status, value: content.example }]
            : [];
        for (const example of examples.slice(0, 5)) {
          const lang = language(content.mediaType);
          out.push({
            name: `${response.status} ${example.name}`.slice(0, 200),
            originalRequest: { ...request, description: undefined },
            status: HTTP_STATUS_TEXT[code] ?? "Response",
            code,
            _postman_previewlanguage: lang,
            header: [{ key: "Content-Type", value: content.mediaType }],
            cookie: [],
            body: typeof example.value === "string" ? example.value : JSON.stringify(example.value, null, 2),
          });
        }
      }
    }
    return out;
  }

  private item(endpoint: EndpointDefinition): PostmanRequestItem {
    const request = this.request(endpoint);
    return { name: endpoint.deprecated ? `${endpoint.name} (deprecated)` : endpoint.name, request, response: this.responses(endpoint, request) };
  }

  build(): PostmanCollection {
    const { api, options } = this;
    const byId = new Map(api.endpoints.map((e) => [e.id, e]));
    let item: PostmanItem[];
    if (options.groupBy === "none") {
      item = api.endpoints.map((e) => this.item(e));
    } else {
      item = api.services.map((service): PostmanFolder => ({
        name: service.name,
        ...(options.includeDescriptions && service.description ? { description: service.description } : {}),
        item: service.endpointIds.map((id) => byId.get(id)).filter((e): e is EndpointDefinition => Boolean(e)).map((e) => this.item(e)),
      }));
    }

    const variable: PostmanVariable[] = [
      { key: "baseUrl", value: this.baseUrl, type: "string", ...(api.servers[0]?.description ? { description: api.servers[0].description } : {}) },
    ];
    for (const authVar of this.plan.variables) {
      variable.push({ key: authVar.key, value: authVar.value, type: "string", ...(authVar.description ? { description: authVar.description } : {}) });
    }
    for (const [key, value] of Object.entries(options.variables)) {
      const existing = variable.find((entry) => entry.key === key);
      if (existing) existing.value = value;
      else variable.push({ key, value, type: "string" });
    }

    const description = options.includeDescriptions ? (options.collectionDescription ?? api.metadata.description) : options.collectionDescription;
    return {
      info: {
        _postman_id: globalThis.crypto.randomUUID(),
        name: options.collectionName ?? api.metadata.title,
        ...(description ? { description } : {}),
        schema: POSTMAN_SCHEMA_URL,
        version: api.metadata.version,
      },
      item,
      auth: toPostmanAuth(this.plan.collection),
      variable,
    };
  }
}

/** Generates a Postman Collection v2.1 object. Serialise with `JSON.stringify`. */
export function generatePostmanCollection(api: ApiDefinition, options: ResolvedConversionOptions): PostmanCollection {
  return new PostmanBuilder(api, options).build();
}
