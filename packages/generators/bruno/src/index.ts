import {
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
  safeFileName,
  toColonPath,
  uniqueName,
  type ApiDefinition,
  type AuthDescriptor,
  type AuthPlan,
  type EndpointDefinition,
  type ResolvedConversionOptions,
} from "@specferry/shared";
import { dictBlock, joinBlocks, listBlock, textBlock, type BruPair } from "./bru";

export { bruKey, bruValue, dictBlock, textBlock, listBlock } from "./bru";

export interface BrunoFile {
  /** Path relative to the collection root, using `/` separators. */
  path: string;
  content: string;
}

export interface BrunoCollection {
  /** Suggested root folder name for the collection. */
  name: string;
  files: BrunoFile[];
}

const v = (name: string) => `{{${name}}}`;

type BrunoAuthMode = "none" | "inherit" | "bearer" | "basic" | "digest" | "apikey" | "oauth2";

function authMode(auth: AuthDescriptor): BrunoAuthMode {
  switch (auth.type) {
    case "none":
      return "none";
    case "apiKey":
      return "apikey";
    default:
      return auth.type;
  }
}

/** `auth:*` block for a descriptor (none for `none`). */
function authBlock(auth: AuthDescriptor): string | undefined {
  switch (auth.type) {
    case "none":
      return undefined;
    case "bearer":
      return dictBlock("auth:bearer", [{ key: "token", value: v(auth.tokenVar) }]);
    case "basic":
    case "digest":
      return dictBlock(`auth:${auth.type}`, [
        { key: "username", value: v(auth.usernameVar) },
        { key: "password", value: v(auth.passwordVar) },
      ]);
    case "apiKey":
      return dictBlock("auth:apikey", [
        { key: "key", value: auth.name },
        { key: "value", value: v(auth.valueVar) },
        // Bruno supports header and queryparams placement; cookies go as a header.
        { key: "placement", value: auth.in === "query" ? "queryparams" : "header" },
      ]);
    case "oauth2": {
      const scope = auth.scopes.join(" ");
      const common: BruPair[] = [
        { key: "client_id", value: v(auth.clientIdVar) },
        { key: "client_secret", value: v(auth.clientSecretVar) },
        { key: "scope", value: scope },
      ];
      switch (auth.flow.type) {
        case "authorizationCode":
          return dictBlock("auth:oauth2", [
            { key: "grant_type", value: "authorization_code" },
            { key: "callback_url", value: "" },
            { key: "authorization_url", value: auth.flow.authorizationUrl ?? "" },
            { key: "access_token_url", value: auth.flow.tokenUrl ?? "" },
            ...common,
            { key: "state", value: "" },
            { key: "pkce", value: "false" },
          ]);
        case "implicit":
          return dictBlock("auth:oauth2", [
            { key: "grant_type", value: "implicit" },
            { key: "callback_url", value: "" },
            { key: "authorization_url", value: auth.flow.authorizationUrl ?? "" },
            { key: "client_id", value: v(auth.clientIdVar) },
            { key: "scope", value: scope },
            { key: "state", value: "" },
          ]);
        case "password":
          return dictBlock("auth:oauth2", [
            { key: "grant_type", value: "password" },
            { key: "access_token_url", value: auth.flow.tokenUrl ?? "" },
            { key: "username", value: "" },
            { key: "password", value: "" },
            ...common,
          ]);
        case "clientCredentials":
          return dictBlock("auth:oauth2", [
            { key: "grant_type", value: "client_credentials" },
            { key: "access_token_url", value: auth.flow.tokenUrl ?? "" },
            ...common,
          ]);
      }
    }
  }
}

type BodyMode = "none" | "json" | "xml" | "text" | "formUrlEncoded" | "multipartForm";

class BrunoBuilder {
  private readonly plan: AuthPlan;
  private readonly baseUrl: string;

  constructor(
    private readonly api: ApiDefinition,
    private readonly options: ResolvedConversionOptions,
  ) {
    this.plan = createAuthPlan(api, options.auth);
    this.baseUrl = options.baseUrl ?? api.servers[0]?.url ?? "";
  }

  private requestFile(endpoint: EndpointDefinition, seq: number): string {
    const { options } = this;
    const query: BruPair[] = [];
    const path: BruPair[] = [];
    const headers: BruPair[] = [];
    const cookies: string[] = [];

    for (const param of endpoint.parameters) {
      if (param.deprecated && !options.includeDeprecated) continue;
      const { value, enabled } = parameterValue(param, options.includeRequestExamples);
      if (param.in === "path") path.push({ key: pathVariableName(param.name), value });
      else if (param.in === "query") query.push({ key: param.name, value, enabled });
      else if (param.in === "header" && !isReservedHeader(param.name)) headers.push({ key: param.name, value, enabled });
      else if (param.in === "cookie" && (enabled || value)) cookies.push(`${param.name}=${value}`);
    }
    if (cookies.length) headers.push({ key: "Cookie", value: cookies.join("; ") });

    const auth = this.plan.forEndpoint(endpoint);
    for (const extra of auth.extras) {
      if (extra.type !== "apiKey") continue;
      if (extra.in === "query") query.push({ key: extra.name, value: v(extra.valueVar) });
      else if (extra.in === "cookie") headers.push({ key: "Cookie", value: `${extra.name}=${v(extra.valueVar)}` });
      else headers.push({ key: extra.name, value: v(extra.valueVar) });
    }

    let bodyMode: BodyMode = "none";
    let bodyBlock: string | undefined;
    const content = pickBodyContent(endpoint.requestBody);
    if (content) {
      const kind = classifyMediaType(content.mediaType);
      if (kind === "json" || kind === "other") {
        bodyMode = "json";
        bodyBlock = textBlock("body:json", bodyText(content, options.includeRequestExamples));
      } else if (kind === "xml") {
        bodyMode = "xml";
        bodyBlock = textBlock("body:xml", bodyText(content, options.includeRequestExamples));
      } else if (kind === "text") {
        bodyMode = "text";
        bodyBlock = textBlock("body:text", bodyText(content, options.includeRequestExamples));
      } else if (kind === "form-urlencoded") {
        bodyMode = "formUrlEncoded";
        const fields = formFields(content, options.includeRequestExamples);
        bodyBlock = dictBlock(
          "body:form-urlencoded",
          fields.map((f) => ({ key: f.name, value: f.value, enabled: f.required || Boolean(f.value) })),
        );
      } else if (kind === "multipart") {
        bodyMode = "multipartForm";
        const fields = formFields(content, options.includeRequestExamples);
        bodyBlock = dictBlock(
          "body:multipart-form",
          fields.map((f) => ({ key: f.name, value: f.type === "file" ? "@file()" : f.value, enabled: f.required || Boolean(f.value) || f.type === "file" })),
        );
      }
      if (kind !== "multipart") headers.unshift({ key: "Content-Type", value: content.mediaType === "*/*" ? "application/json" : content.mediaType });
    }
    const accept = acceptHeader(endpoint);
    if (accept) headers.push({ key: "Accept", value: accept });

    const override = endpoint.servers[0]?.url;
    const host = override && override !== this.baseUrl ? override : v("baseUrl");
    const enabledQuery = query.filter((q) => q.enabled !== false);
    const url = `${host}${toColonPath(endpoint.path)}${enabledQuery.length ? `?${enabledQuery.map((q) => `${q.key}=${q.value}`).join("&")}` : ""}`;

    const httpPairs: BruPair[] = [
      { key: "url", value: url },
      { key: "body", value: bodyMode },
      { key: "auth", value: auth.mode === "inherit" ? "inherit" : authMode(auth.auth) },
    ];

    let docs = endpointDocs(endpoint, options);
    if (options.includeResponseExamples) {
      const responseDocs = this.responseDocs(endpoint);
      if (responseDocs) docs = docs ? `${docs}\n\n${responseDocs}` : responseDocs;
    }

    return joinBlocks([
      dictBlock("meta", [
        { key: "name", value: endpoint.deprecated ? `${endpoint.name} (deprecated)` : endpoint.name },
        { key: "type", value: "http" },
        { key: "seq", value: String(seq) },
      ]),
      dictBlock(endpoint.method.toLowerCase(), httpPairs),
      query.length ? dictBlock("params:query", query) : undefined,
      path.length ? dictBlock("params:path", path) : undefined,
      headers.length ? dictBlock("headers", headers) : undefined,
      auth.mode === "override" ? authBlock(auth.auth) : undefined,
      bodyBlock,
      docs ? textBlock("docs", docs) : undefined,
    ]);
  }

  private responseDocs(endpoint: EndpointDefinition): string | undefined {
    const sections: string[] = [];
    for (const response of endpoint.responses) {
      const content = response.contents.find((c) => c.example !== undefined);
      if (!content) continue;
      const lang = classifyMediaType(content.mediaType) === "json" ? "json" : classifyMediaType(content.mediaType) === "xml" ? "xml" : "";
      const body = typeof content.example === "string" ? content.example : JSON.stringify(content.example, null, 2);
      sections.push(`#### ${response.status}${response.description ? ` - ${response.description.split("\n")[0]}` : ""}\n\n\`\`\`${lang}\n${body}\n\`\`\``);
    }
    return sections.length ? `### Responses\n\n${sections.slice(0, 6).join("\n\n")}` : undefined;
  }

  build(): BrunoCollection {
    const { api, options } = this;
    const name = options.collectionName ?? api.metadata.title;
    const files: BrunoFile[] = [];
    const byId = new Map(api.endpoints.map((e) => [e.id, e]));

    const addRequests = (folder: string, endpoints: EndpointDefinition[]) => {
      const taken = new Set<string>(["folder"]);
      endpoints.forEach((endpoint, index) => {
        const fileName = uniqueName(safeFileName(endpoint.name, `${endpoint.method} request`), taken);
        files.push({ path: `${folder ? `${folder}/` : ""}${fileName}.bru`, content: this.requestFile(endpoint, index + 1) });
      });
    };

    if (options.groupBy === "none") {
      addRequests("", api.endpoints);
    } else {
      const folders = new Set<string>(["environments", "node_modules"]);
      api.services.forEach((service, index) => {
        const folder = uniqueName(safeFileName(service.name, "Default"), folders);
        files.push({
          path: `${folder}/folder.bru`,
          content: joinBlocks([
            dictBlock("meta", [
              { key: "name", value: service.name },
              { key: "seq", value: String(index + 1) },
            ]),
            dictBlock("auth", [{ key: "mode", value: "inherit" }]),
            options.includeDescriptions && service.description ? textBlock("docs", service.description) : undefined,
          ]),
        });
        addRequests(
          folder,
          service.endpointIds.map((id) => byId.get(id)).filter((e): e is EndpointDefinition => Boolean(e)),
        );
      });
    }

    // Collection-level files are written last because the auth plan collects
    // variables while requests are generated.
    const collectionAuth = this.plan.collection;
    const description = options.includeDescriptions ? (options.collectionDescription ?? api.metadata.description) : options.collectionDescription;
    files.unshift({
      path: "collection.bru",
      content: joinBlocks([
        dictBlock("auth", [{ key: "mode", value: authMode(collectionAuth) }]),
        authBlock(collectionAuth),
        dictBlock("vars:pre-request", [{ key: "baseUrl", value: this.baseUrl }]),
        description ? textBlock("docs", description) : undefined,
      ]),
    });
    files.unshift({
      path: "bruno.json",
      content: `${JSON.stringify({ version: "1", name, type: "collection", ignore: ["node_modules", ".git"] }, null, 2)}\n`,
    });

    const envVars: BruPair[] = [{ key: "baseUrl", value: this.baseUrl }];
    const secrets: string[] = [];
    for (const variable of this.plan.variables) {
      // Secrets without a value are declared as Bruno secrets (stored locally, never in files).
      if (variable.secret && !variable.value) secrets.push(variable.key);
      else envVars.push({ key: variable.key, value: variable.value });
    }
    for (const [key, value] of Object.entries(options.variables)) {
      const existing = envVars.find((p) => p.key === key);
      if (existing) existing.value = value;
      else if (!secrets.includes(key)) envVars.push({ key, value });
    }
    const envName = safeFileName(options.environmentName, "Default");
    files.splice(2, 0, {
      path: `environments/${envName}.bru`,
      content: joinBlocks([dictBlock("vars", envVars), secrets.length ? listBlock("vars:secret", secrets) : undefined]),
    });

    return { name, files };
  }
}

/** Generates the files of a Bruno collection (to be written to disk or zipped). */
export function generateBrunoCollection(api: ApiDefinition, options: ResolvedConversionOptions): BrunoCollection {
  return new BrunoBuilder(api, options).build();
}
