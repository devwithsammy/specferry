/**
 * Specferry domain model.
 *
 * Every specification (Swagger 2.0 or OpenAPI 3.x) is normalised into an
 * `ApiDefinition`. Generators only ever see this model, never raw specs,
 * which keeps them small and lets new output formats be added independently.
 */

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD", "TRACE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const OUTPUT_FORMATS = ["postman", "bruno"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export type SpecVersion = "swagger-2.0" | "openapi-3.0" | "openapi-3.1";

/* -------------------------------------------------------------------------- */
/*                                   Sources                                  */
/* -------------------------------------------------------------------------- */

/** A URL pointing at a raw spec (JSON/YAML) or at a Swagger UI / Redoc page. */
export interface UrlSource {
  type: "url";
  url: string;
}

/** A local file path (JSON or YAML). Only available where file access is allowed. */
export interface FileSource {
  type: "file";
  path: string;
}

/** An already-loaded document: either a parsed object or raw JSON/YAML text. */
export interface DocumentSource {
  type: "document";
  content: string | Record<string, unknown>;
  /** Optional base URL used to resolve relative servers and external `$ref`s. */
  baseUrl?: string;
}

export type SpecificationSource = UrlSource | FileSource | DocumentSource;

/**
 * Convenience input accepted by the public API. A bare string is treated as a
 * URL when it starts with http(s)://, otherwise as a file path.
 */
export type SpecificationInput = string | SpecificationSource;

/* -------------------------------------------------------------------------- */
/*                                  Endpoints                                 */
/* -------------------------------------------------------------------------- */

export type ParameterLocation = "path" | "query" | "header" | "cookie";

/** A JSON Schema fragment as found in the spec, with `$ref`s already resolved. */
export type SchemaObject = Record<string, unknown>;

export interface ParameterDefinition {
  name: string;
  in: ParameterLocation;
  required: boolean;
  description?: string;
  deprecated: boolean;
  schema?: SchemaObject;
  /** Example value from `example`, `examples`, `default` or generated from the schema. */
  example?: unknown;
  /** True when the example came from the specification rather than being synthesised. */
  exampleFromSpec: boolean;
}

export interface MediaExample {
  name: string;
  summary?: string;
  value: unknown;
}

export interface MediaContent {
  mediaType: string;
  schema?: SchemaObject;
  /** Primary example: explicit example from the spec, or generated from the schema. */
  example?: unknown;
  exampleFromSpec: boolean;
  /** All named examples documented in the spec. */
  examples: MediaExample[];
}

export interface RequestBodyDefinition {
  required: boolean;
  description?: string;
  contents: MediaContent[];
}

export interface ResponseDefinition {
  /** Status code (`"200"`, `"4XX"`) or `"default"`. */
  status: string;
  description?: string;
  headers: Array<{ name: string; description?: string; schema?: SchemaObject }>;
  contents: MediaContent[];
}

/** One alternative in a security requirement list: all schemes must be satisfied together. */
export interface SecurityRequirement {
  schemes: Array<{ key: string; scopes: string[] }>;
}

export interface EndpointDefinition {
  /** Stable identifier, e.g. `get /users/{id}`. Used for selection filters. */
  id: string;
  method: HttpMethod;
  path: string;
  /** Human readable name (summary → operationId → generated fallback). */
  name: string;
  operationId?: string;
  summary?: string;
  description?: string;
  tags: string[];
  /** Name of the service (folder) this endpoint belongs to. */
  service: string;
  deprecated: boolean;
  parameters: ParameterDefinition[];
  requestBody?: RequestBodyDefinition;
  responses: ResponseDefinition[];
  /**
   * Effective security for the operation (operation-level overrides global).
   * An empty array means the endpoint is explicitly public.
   */
  security: SecurityRequirement[];
  /** Operation or path level server overrides, already resolved to absolute URLs where possible. */
  servers: ServerDefinition[];
}

export interface ServiceDefinition {
  name: string;
  slug: string;
  description?: string;
  endpointIds: string[];
}

/* -------------------------------------------------------------------------- */
/*                               Authentication                               */
/* -------------------------------------------------------------------------- */

export type AuthenticationType = "bearer" | "basic" | "apiKey" | "oauth2" | "openIdConnect" | "digest" | "unsupported";

export interface OAuth2Flow {
  type: "authorizationCode" | "implicit" | "password" | "clientCredentials";
  authorizationUrl?: string;
  tokenUrl?: string;
  refreshUrl?: string;
  scopes: Record<string, string>;
}

export interface AuthenticationDefinition {
  /** Key of the scheme in `components.securitySchemes` / `securityDefinitions`. */
  key: string;
  type: AuthenticationType;
  description?: string;
  /** For apiKey: where the key is sent. */
  in?: "header" | "query" | "cookie";
  /** For apiKey: the header/query/cookie name. */
  name?: string;
  /** For http schemes: the raw scheme name (`bearer`, `basic`, ...). */
  scheme?: string;
  bearerFormat?: string;
  flows?: OAuth2Flow[];
  openIdConnectUrl?: string;
}

/* -------------------------------------------------------------------------- */
/*                                  Analysis                                  */
/* -------------------------------------------------------------------------- */

export interface ServerVariable {
  name: string;
  default: string;
  enum?: string[];
  description?: string;
}

export interface ServerDefinition {
  /** URL with server variables substituted by their defaults. */
  url: string;
  /** Original templated URL, e.g. `https://{region}.api.example.com`. */
  template: string;
  description?: string;
  variables: ServerVariable[];
}

export interface ApiMetadata {
  title: string;
  version: string;
  description?: string;
  specVersion: SpecVersion;
  /** Raw `openapi`/`swagger` field value. */
  rawSpecVersion: string;
  termsOfService?: string;
  contact?: { name?: string; email?: string; url?: string };
  license?: { name?: string; url?: string };
  /** URL the specification was finally loaded from, when applicable. */
  sourceUrl?: string;
}

export type WarningCode =
  | "MISSING_OPERATION_ID"
  | "UNRESOLVED_REF"
  | "CIRCULAR_REF"
  | "UNKNOWN_SECURITY_SCHEME"
  | "UNSUPPORTED_AUTH"
  | "INVALID_OPERATION"
  | "DUPLICATE_OPERATION_ID"
  | "RELATIVE_SERVER_URL"
  | "NO_SERVERS";

export interface ConversionWarning {
  code: WarningCode;
  message: string;
  /** Location of the problem, e.g. `paths./users.get`. */
  pointer?: string;
}

export interface ApiDefinition {
  metadata: ApiMetadata;
  servers: ServerDefinition[];
  /** Security applied to all operations unless overridden. */
  globalSecurity: SecurityRequirement[];
  securitySchemes: AuthenticationDefinition[];
  endpoints: EndpointDefinition[];
  services: ServiceDefinition[];
  warnings: ConversionWarning[];
}

/* -------------------------------------------------------------------------- */
/*                                   Options                                  */
/* -------------------------------------------------------------------------- */

export type GroupBy = "tag" | "path" | "none";

export type AuthConfiguration =
  /** Use the security schemes documented in the specification (default). */
  | { type: "inherit" }
  | { type: "none" }
  | { type: "bearer"; token?: string }
  | { type: "basic"; username?: string; password?: string }
  | { type: "apiKey"; name: string; in: "header" | "query"; value?: string };

export interface ConversionOptions {
  /** Overrides the collection name (defaults to the API title). */
  collectionName?: string;
  /** Overrides the collection description (defaults to the API description). */
  collectionDescription?: string;
  /** How endpoints are organised into folders. Default: `tag`. */
  groupBy?: GroupBy;
  /** Emit one collection per service instead of a single collection. Default: false. */
  splitByService?: boolean;
  /** Default: true. */
  includeDeprecated?: boolean;
  /** Pre-fill request bodies and parameters with examples. Default: true. */
  includeRequestExamples?: boolean;
  /** Attach documented response examples (Postman saved responses / Bruno docs). Default: true. */
  includeResponseExamples?: boolean;
  /** Include endpoint and parameter descriptions. Default: true. */
  includeDescriptions?: boolean;
  /** Overrides the `baseUrl` variable (defaults to the first server URL). */
  baseUrl?: string;
  /** Additional collection / environment variables. */
  variables?: Record<string, string>;
  /** Authentication configuration. Default: `{ type: "inherit" }`. */
  auth?: AuthConfiguration;
  /** Only include endpoints with these HTTP methods. */
  methods?: HttpMethod[];
  /** Only include endpoints from these services (by name or slug). */
  services?: string[];
  /** Only include these endpoints (by `EndpointDefinition.id`). */
  endpointIds?: string[];
  /** Bruno: name of the generated environment. Default: `Default`. */
  environmentName?: string;
}

export type ResolvedConversionOptions = Required<
  Omit<ConversionOptions, "collectionName" | "collectionDescription" | "baseUrl" | "methods" | "services" | "endpointIds">
> &
  Pick<ConversionOptions, "collectionName" | "collectionDescription" | "baseUrl" | "methods" | "services" | "endpointIds">;

/* -------------------------------------------------------------------------- */
/*                                   Results                                  */
/* -------------------------------------------------------------------------- */

export interface CollectionArtifact {
  format: OutputFormat;
  filename: string;
  mimeType: string;
  /** Raw bytes of the artifact (JSON text or ZIP archive). */
  content: Uint8Array;
  size: number;
  /** For split collections: the service this artifact covers. */
  service?: string;
  /** For archives: the files inside, so hosts can write them to disk unzipped. */
  entries?: Array<{ path: string; content: Uint8Array }>;
}

export interface ConversionStatistics {
  totalEndpoints: number;
  totalServices: number;
  deprecatedEndpoints: number;
  methods: Partial<Record<HttpMethod, number>>;
  /** Endpoints present in the spec but removed by filters. */
  excludedEndpoints: number;
  securitySchemes: number;
}

export interface DiscoveryCandidate {
  name?: string;
  url: string;
}

export type DiscoveryStrategy =
  | "direct"
  | "swagger-ui-config"
  | "swagger-ui-inline"
  | "redoc"
  | "common-path"
  | "document"
  | "file";

export interface DiscoveryResult {
  /** URL the spec was loaded from (absent for inline/document/file sources). */
  specUrl?: string;
  /** File path for file sources. */
  filePath?: string;
  strategy: DiscoveryStrategy;
  /** Other specifications advertised by Swagger UI (`urls` configuration). */
  candidates: DiscoveryCandidate[];
  format: "json" | "yaml";
}

export interface AnalysisResult {
  success: true;
  discovery: DiscoveryResult;
  metadata: ApiMetadata;
  statistics: ConversionStatistics;
  api: ApiDefinition;
  warnings: ConversionWarning[];
}

export interface ConversionResult {
  success: true;
  discovery: DiscoveryResult;
  metadata: ApiMetadata;
  statistics: ConversionStatistics;
  artifacts: CollectionArtifact[];
  warnings: ConversionWarning[];
  durationMs: number;
}

/* -------------------------------------------------------------------------- */
/*                                  Progress                                  */
/* -------------------------------------------------------------------------- */

export const CONVERSION_STAGES = ["discovering", "parsing", "extracting", "organizing", "generating"] as const;
export type ConversionStage = (typeof CONVERSION_STAGES)[number];

export interface ProgressEvent {
  stage: ConversionStage;
  status: "started" | "completed";
  message: string;
  /** Optional structured detail, e.g. `{ specUrl }` or `{ endpoints: 42 }`. */
  detail?: Record<string, unknown>;
}

export type ProgressListener = (event: ProgressEvent) => void;
