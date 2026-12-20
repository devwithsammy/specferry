import { createHash } from "node:crypto";
import {
  Specferry,
  bundleArtifacts,
  type AnalysisResult,
  type CollectionArtifact,
  type ConversionOptions,
  type ConversionResult,
  type EndpointDefinition,
  type LoadedApi,
  type MediaContent,
  type OutputFormat,
  type ProgressListener,
  type SpecificationSource,
} from "@specferry/core";
import type { AnalysisCacheRepository } from "../repositories/analysis-cache.repository";

type RemoteSource = Extract<SpecificationSource, { type: "url" } | { type: "document" }>;

/** Endpoint shape sent to clients: everything the explorer needs, minus heavy raw schemas. */
export interface EndpointSummary extends Omit<EndpointDefinition, "requestBody" | "responses" | "parameters"> {
  parameters: Array<Omit<EndpointDefinition["parameters"][number], "schema"> & { type?: string }>;
  requestBody?: { required: boolean; description?: string; contents: Array<Pick<MediaContent, "mediaType" | "example" | "exampleFromSpec">> };
  responses: Array<{ status: string; description?: string; mediaTypes: string[] }>;
}

export interface AnalysisResponse extends Omit<AnalysisResult, "api"> {
  servers: AnalysisResult["api"]["servers"];
  securitySchemes: AnalysisResult["api"]["securitySchemes"];
  services: AnalysisResult["api"]["services"];
  endpoints: EndpointSummary[];
}

function schemaType(schema: Record<string, unknown> | undefined): string | undefined {
  if (!schema) return undefined;
  const type = Array.isArray(schema.type) ? schema.type.filter((t) => t !== "null").join(" | ") : (schema.type as string | undefined);
  if (type === "array" && schema.items && typeof schema.items === "object") {
    return `${schemaType(schema.items as Record<string, unknown>) ?? "any"}[]`;
  }
  return schema.format ? `${type ?? "string"} (${schema.format})` : type;
}

function summarize(endpoint: EndpointDefinition): EndpointSummary {
  return {
    ...endpoint,
    parameters: endpoint.parameters.map(({ schema, ...rest }) => ({ ...rest, type: schemaType(schema) })),
    requestBody: endpoint.requestBody
      ? {
          required: endpoint.requestBody.required,
          description: endpoint.requestBody.description,
          contents: endpoint.requestBody.contents.map(({ mediaType, example, exampleFromSpec }) => ({ mediaType, example, exampleFromSpec })),
        }
      : undefined,
    responses: endpoint.responses.map((r) => ({ status: r.status, description: r.description, mediaTypes: r.contents.map((c) => c.mediaType) })),
  };
}

export class ConversionService {
  constructor(
    private readonly specferry: Specferry,
    private readonly cache: AnalysisCacheRepository,
  ) {}

  private cacheKey(source: RemoteSource): string {
    if (source.type === "url") return `url:${source.url.trim()}`;
    const content = typeof source.content === "string" ? source.content : JSON.stringify(source.content);
    return `doc:${createHash("sha256").update(content).update(source.baseUrl ?? "").digest("hex")}`;
  }

  /** Loads a spec (or reuses a recent load of the same source). */
  async load(source: RemoteSource, onProgress?: ProgressListener): Promise<LoadedApi> {
    const key = this.cacheKey(source);
    const cached = this.cache.get(key);
    if (cached) {
      onProgress?.({ stage: "discovering", status: "completed", message: "Using recently loaded specification", detail: { cached: true } });
      onProgress?.({ stage: "parsing", status: "completed", message: "Specification parsed", detail: { cached: true } });
      onProgress?.({ stage: "extracting", status: "completed", message: `Extracted ${cached.api.endpoints.length} endpoints`, detail: { cached: true } });
      return cached;
    }
    const loaded = await this.specferry.load(source, onProgress);
    this.cache.set(key, loaded);
    return loaded;
  }

  async discover(url: string) {
    const loaded = await this.load({ type: "url", url });
    const { metadata, endpoints } = loaded.api;
    return {
      discovery: loaded.discovery,
      metadata: { title: metadata.title, version: metadata.version, specVersion: metadata.specVersion, rawSpecVersion: metadata.rawSpecVersion },
      endpoints: endpoints.length,
    };
  }

  async analyze(source: RemoteSource, options: ConversionOptions = {}, onProgress?: ProgressListener): Promise<AnalysisResponse> {
    const loaded = await this.load(source, onProgress);
    const { api, ...analysis } = this.specferry.analyzeLoaded(loaded, options, onProgress);
    return {
      ...analysis,
      servers: api.servers,
      securitySchemes: api.securitySchemes,
      services: api.services,
      endpoints: api.endpoints.map(summarize),
    };
  }

  async generate(
    source: RemoteSource,
    formats: OutputFormat[],
    options: ConversionOptions = {},
  ): Promise<{ result: ConversionResult; download: CollectionArtifact }> {
    const loaded = await this.load(source);
    const result = this.specferry.generateLoaded(loaded, formats, options);
    // A single artifact is served as-is; several are bundled into one ZIP.
    const download = result.artifacts.length === 1 ? result.artifacts[0]! : bundleArtifacts(result.artifacts, options.collectionName ?? result.metadata.title);
    return { result, download };
  }
}
