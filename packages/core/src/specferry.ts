import {
  RefResolver,
  createHttpFetcher,
  extractApiDefinition,
  loadSpecification,
  type DocumentFetcher,
  type NetworkPolicy,
} from "@specferry/openapi";
import { generateBrunoCollection } from "@specferry/generator-bruno";
import { generatePostmanCollection } from "@specferry/generator-postman";
import {
  ERROR_CODES,
  MIME_TYPES,
  OUTPUT_FORMATS,
  SpecferryError,
  isHttpUrl,
  safeFileName,
  slugify,
  type AnalysisResult,
  type ApiDefinition,
  type CollectionArtifact,
  type ConversionOptions,
  type ConversionResult,
  type DiscoveryResult,
  type OutputFormat,
  type ProgressEvent,
  type ProgressListener,
  type ResolvedConversionOptions,
  type SpecificationInput,
  type SpecificationSource,
} from "@specferry/shared";
import { createZip, toBytes } from "./archive";
import { resolveOptions } from "./options";
import { computeStatistics, onlyService, selectEndpoints } from "./pipeline";

export interface SpecferryEngineOptions {
  /**
   * Network policy for fetching specs and external `$ref`s.
   * Defaults to `{ allowPrivateNetworks: false }` (SSRF-safe). Tools running
   * on a developer's machine (like the CLI) can opt in to private networks.
   */
  network?: NetworkPolicy;
  /** Custom transport. Overrides `network`. */
  fetcher?: DocumentFetcher;
  /** Allow `{ type: "file" }` sources and `file:` refs. Default: true. Servers should disable it. */
  allowFileSources?: boolean;
  /** Resolve external (remote/file) `$ref`s. Default: true. */
  resolveExternalRefs?: boolean;
}

export interface AnalyzeInput {
  source: SpecificationInput;
  options?: ConversionOptions;
  onProgress?: ProgressListener;
}

export interface GenerateInput extends AnalyzeInput {
  formats?: OutputFormat[];
}

/** A fully loaded specification that can be generated repeatedly without re-fetching. */
export interface LoadedApi {
  discovery: DiscoveryResult;
  api: ApiDefinition;
}

/** Turns a string into a URL or file source. */
export function normalizeSource(input: SpecificationInput): SpecificationSource {
  if (typeof input !== "string") {
    if (!input || typeof input !== "object" || !("type" in input)) {
      throw new SpecferryError(ERROR_CODES.INVALID_SOURCE, "A specification source is required.");
    }
    return input;
  }
  const value = input.trim();
  if (!value) throw new SpecferryError(ERROR_CODES.INVALID_SOURCE, "A specification source is required.");
  if (isHttpUrl(value)) return { type: "url", url: value };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    throw new SpecferryError(ERROR_CODES.UNSUPPORTED_PROTOCOL, `Unsupported URL "${value}". Use http(s) URLs or local file paths.`);
  }
  return { type: "file", path: value };
}

function emit(listener: ProgressListener | undefined, event: ProgressEvent) {
  try {
    listener?.(event);
  } catch {
    // progress listeners must never break a conversion
  }
}

/**
 * The Specferry conversion engine.
 *
 * ```ts
 * const specferry = new Specferry();
 * const analysis = await specferry.analyze({ source: "https://api.example.com/openapi.json" });
 * const result = await specferry.generate({ source: "./openapi.yaml", formats: ["postman", "bruno"] });
 * ```
 */
export class Specferry {
  private readonly fetcher: DocumentFetcher;
  private readonly allowFileSources: boolean;
  private readonly resolveExternalRefs: boolean;

  constructor(options: SpecferryEngineOptions = {}) {
    this.fetcher = options.fetcher ?? createHttpFetcher({ allowPrivateNetworks: false, ...options.network });
    this.allowFileSources = options.allowFileSources ?? true;
    this.resolveExternalRefs = options.resolveExternalRefs ?? true;
  }

  /** One-shot conversion with default engine settings. */
  static convert(input: GenerateInput, engineOptions?: SpecferryEngineOptions): Promise<ConversionResult> {
    return new Specferry(engineOptions).generate(input);
  }

  /** Discovers, fetches, parses, resolves and extracts a specification. */
  async load(input: SpecificationInput, onProgress?: ProgressListener): Promise<LoadedApi> {
    const source = normalizeSource(input);

    emit(onProgress, { stage: "discovering", status: "started", message: source.type === "url" ? `Locating specification at ${source.url}` : "Reading specification" });
    const loaded = await loadSpecification(source, { fetcher: this.fetcher, allowFileSources: this.allowFileSources });
    emit(onProgress, {
      stage: "discovering",
      status: "completed",
      message: loaded.discovery.specUrl
        ? `Found specification at ${loaded.discovery.specUrl}`
        : loaded.discovery.filePath
          ? `Read ${loaded.discovery.filePath.split(/[\\/]/).pop()}`
          : "Specification loaded",
      detail: { specUrl: loaded.discovery.specUrl, strategy: loaded.discovery.strategy },
    });

    emit(onProgress, { stage: "parsing", status: "started", message: "Parsing and resolving references" });
    const resolver = new RefResolver(loaded.document, loaded.baseUri, {
      fetcher: this.resolveExternalRefs ? this.fetcher : undefined,
      allowFiles: this.allowFileSources && this.resolveExternalRefs,
    });
    await resolver.preload();
    emit(onProgress, {
      stage: "parsing",
      status: "completed",
      message: resolver.externalDocumentCount ? `Resolved ${resolver.externalDocumentCount} external document(s)` : "Specification parsed",
      detail: { externalDocuments: resolver.externalDocumentCount },
    });

    emit(onProgress, { stage: "extracting", status: "started", message: "Extracting endpoints" });
    const sourceUrl = loaded.discovery.specUrl ?? (source.type === "url" ? source.url : undefined);
    const api = extractApiDefinition(loaded.document, resolver, { sourceUrl });
    emit(onProgress, {
      stage: "extracting",
      status: "completed",
      message: `Extracted ${api.endpoints.length} endpoint${api.endpoints.length === 1 ? "" : "s"}`,
      detail: { endpoints: api.endpoints.length },
    });
    return { discovery: loaded.discovery, api };
  }

  /** Loads a specification and returns metadata, statistics and the normalised API (no artifacts). */
  async analyze(input: AnalyzeInput): Promise<AnalysisResult> {
    const options = resolveOptions(input.options);
    const loaded = await this.load(input.source, input.onProgress);
    return this.analyzeLoaded(loaded, options, input.onProgress);
  }

  /** Analysis of an already loaded API (no network access). */
  analyzeLoaded(loaded: LoadedApi, options: ResolvedConversionOptions | ConversionOptions = {}, onProgress?: ProgressListener): AnalysisResult {
    const resolved = resolveOptions(options as ConversionOptions);
    emit(onProgress, { stage: "organizing", status: "started", message: "Organising services" });
    const api = selectEndpoints(loaded.api, resolved);
    const statistics = computeStatistics(api, loaded.api);
    emit(onProgress, {
      stage: "organizing",
      status: "completed",
      message: `Organised ${statistics.totalEndpoints} endpoints into ${statistics.totalServices} service${statistics.totalServices === 1 ? "" : "s"}`,
      detail: { services: statistics.totalServices },
    });
    return { success: true, discovery: loaded.discovery, metadata: api.metadata, statistics, api, warnings: api.warnings };
  }

  /** Full pipeline: load → filter → generate artifacts. */
  async generate(input: GenerateInput): Promise<ConversionResult> {
    const started = Date.now();
    const options = resolveOptions(input.options);
    const loaded = await this.load(input.source, input.onProgress);
    return this.generateLoaded(loaded, input.formats ?? [...OUTPUT_FORMATS], options, input.onProgress, started);
  }

  /** Generates artifacts from an already loaded API (useful for caching analyses on a server). */
  generateLoaded(
    loaded: LoadedApi,
    formats: OutputFormat[],
    options: ConversionOptions | ResolvedConversionOptions = {},
    onProgress?: ProgressListener,
    started = Date.now(),
  ): ConversionResult {
    const resolved = resolveOptions(options as ConversionOptions);
    const unique = [...new Set(formats)];
    if (!unique.length) throw new SpecferryError(ERROR_CODES.INVALID_OPTIONS, "Select at least one output format.");
    for (const format of unique) {
      if (!OUTPUT_FORMATS.includes(format)) throw new SpecferryError(ERROR_CODES.INVALID_OPTIONS, `Unknown format "${format}". Use one of: ${OUTPUT_FORMATS.join(", ")}.`);
    }

    const analysis = this.analyzeLoaded(loaded, resolved, onProgress);
    const api = analysis.api;
    if (!api.endpoints.length) {
      throw new SpecferryError(
        ERROR_CODES.NO_ENDPOINTS,
        loaded.api.endpoints.length ? "No endpoints match the selected filters." : "The specification does not define any endpoints.",
        { hint: loaded.api.endpoints.length ? "Select at least one endpoint, service or method." : undefined },
      );
    }

    emit(onProgress, { stage: "generating", status: "started", message: `Generating ${unique.join(" and ")} collection${unique.length > 1 ? "s" : ""}` });
    const artifacts: CollectionArtifact[] = [];
    try {
      for (const format of unique) artifacts.push(...this.render(format, api, resolved));
    } catch (error) {
      if (error instanceof SpecferryError) throw error;
      throw new SpecferryError(ERROR_CODES.GENERATION_FAILED, `Failed to generate ${unique.join("/")} output: ${(error as Error).message}`, { cause: error });
    }
    emit(onProgress, {
      stage: "generating",
      status: "completed",
      message: `Generated ${artifacts.length} file${artifacts.length === 1 ? "" : "s"}`,
      detail: { files: artifacts.map((a) => a.filename) },
    });

    return {
      success: true,
      discovery: loaded.discovery,
      metadata: api.metadata,
      statistics: analysis.statistics,
      artifacts,
      warnings: api.warnings,
      durationMs: Date.now() - started,
    };
  }

  private render(format: OutputFormat, api: ApiDefinition, options: ResolvedConversionOptions): CollectionArtifact[] {
    const name = options.collectionName ?? api.metadata.title;
    const slug = slugify(name, "collection");
    const parts = options.splitByService
      ? api.services.map((service) => ({ service: service.name, api: onlyService(api, service.name), name: `${name} - ${service.name}` }))
      : [{ service: undefined, api, name }];

    if (format === "postman") {
      return parts.map((part) => {
        const collection = generatePostmanCollection(part.api, { ...options, collectionName: part.name });
        const content = toBytes(JSON.stringify(collection, null, 2));
        const suffix = part.service ? `-${slugify(part.service, "service")}` : "";
        return {
          format,
          filename: `${slug}${suffix}.postman_collection.json`,
          mimeType: MIME_TYPES.json,
          content,
          size: content.byteLength,
          ...(part.service ? { service: part.service } : {}),
        };
      });
    }

    // Bruno: one ZIP with a folder per collection (Bruno opens folders, so users unzip and "Open Collection").
    const entries: Array<{ path: string; content: Uint8Array }> = [];
    const folders = new Set<string>();
    for (const part of parts) {
      const collection = generateBrunoCollection(part.api, { ...options, collectionName: part.name });
      let folder = safeFileName(collection.name, "collection");
      let n = 2;
      while (folders.has(folder.toLowerCase())) folder = `${safeFileName(collection.name, "collection")} ${n++}`;
      folders.add(folder.toLowerCase());
      for (const file of collection.files) entries.push({ path: `${folder}/${file.path}`, content: toBytes(file.content) });
    }
    const content = createZip(entries);
    return [{ format, filename: `${slug}-bruno.zip`, mimeType: MIME_TYPES.zip, content, size: content.byteLength, entries }];
  }
}
