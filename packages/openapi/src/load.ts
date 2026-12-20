import { resolve as resolvePath } from "node:path";
import { pathToFileURL } from "node:url";
import { ERROR_CODES, SpecferryError, type DiscoveryResult, type SpecificationSource } from "@specferry/shared";
import { discoverSpecification } from "./discovery";
import { readSpecFile, type DocumentFetcher } from "./net/fetcher";
import { isSpecDocument, parseSpecification, type RawDocument } from "./parse";

export interface LoadedSpecification {
  document: RawDocument;
  discovery: DiscoveryResult;
  /** Base URI for resolving relative `$ref`s (URL, file: URL or undefined for inline documents). */
  baseUri?: string;
}

export interface LoadContext {
  fetcher: DocumentFetcher;
  /** Whether `file` sources may be read. Servers must set this to false. */
  allowFileSources: boolean;
}

/** Loads a specification from any supported source. */
export async function loadSpecification(source: SpecificationSource, context: LoadContext): Promise<LoadedSpecification> {
  switch (source.type) {
    case "url": {
      const { document, discovery } = await discoverSpecification(source.url, context.fetcher);
      return { document, discovery, baseUri: discovery.specUrl };
    }
    case "file": {
      if (!context.allowFileSources) {
        throw new SpecferryError(ERROR_CODES.FILE_ACCESS_DENIED, "Reading local files is disabled in this environment.");
      }
      const absolute = resolvePath(source.path);
      const text = await readSpecFile(absolute);
      const { document, format } = parseSpecification(text, absolute);
      return { document, discovery: { filePath: absolute, strategy: "file", candidates: [], format }, baseUri: pathToFileURL(absolute).href };
    }
    case "document": {
      if (typeof source.content === "string") {
        const { document, format } = parseSpecification(source.content);
        return { document, discovery: { strategy: "document", candidates: [], format, specUrl: source.baseUrl }, baseUri: source.baseUrl };
      }
      if (!isSpecDocument(source.content)) {
        throw new SpecferryError(ERROR_CODES.INVALID_SPECIFICATION, "The document is not a Swagger or OpenAPI specification (missing `openapi` or `swagger` field).");
      }
      // Clone so callers' objects are never mutated.
      const document = structuredClone(source.content) as RawDocument;
      return { document, discovery: { strategy: "document", candidates: [], format: "json", specUrl: source.baseUrl }, baseUri: source.baseUrl };
    }
    default:
      throw new SpecferryError(ERROR_CODES.INVALID_SOURCE, `Unknown source type "${(source as { type?: string }).type}".`);
  }
}
