import type {
  AnalysisResult,
  ConversionOptions,
  EndpointDefinition,
  MediaContent,
  OutputFormat,
  ProgressEvent,
} from "@specferry/shared";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");

export type RemoteSource = { type: "url"; url: string } | { type: "document"; content: string };

/** Endpoint as returned by the API (raw schemas stripped). */
export interface EndpointSummary extends Omit<EndpointDefinition, "requestBody" | "responses" | "parameters"> {
  parameters: Array<Omit<EndpointDefinition["parameters"][number], "schema"> & { type?: string }>;
  requestBody?: { required: boolean; description?: string; contents: Array<Pick<MediaContent, "mediaType" | "example" | "exampleFromSpec">> };
  responses: Array<{ status: string; description?: string; mediaTypes: string[] }>;
}

export interface Analysis extends Omit<AnalysisResult, "api"> {
  servers: AnalysisResult["api"]["servers"];
  securitySchemes: AnalysisResult["api"]["securitySchemes"];
  services: AnalysisResult["api"]["services"];
  endpoints: EndpointSummary[];
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly hint?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function errorFrom(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as { error?: { code: string; message: string; hint?: string } };
    if (body.error) return new ApiError(body.error.code, body.error.message, response.status, body.error.hint);
  } catch {
    // fall through
  }
  return new ApiError("HTTP_ERROR", `The server responded with ${response.status}.`, response.status);
}

function networkError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if ((error as Error)?.name === "AbortError") return new ApiError("ABORTED", "Cancelled.", 0);
  return new ApiError("NETWORK_ERROR", `Can't reach the Specferry API at ${API_URL}. Check that it's running.`, 0);
}

/**
 * Analyses a specification, reporting the engine's real progress events as
 * they stream in (NDJSON), then resolving with the analysis.
 */
export async function analyzeSpecification(
  source: RemoteSource,
  options: ConversionOptions,
  onProgress: (event: ProgressEvent) => void,
  signal?: AbortSignal,
): Promise<Analysis> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/v1/specifications/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/x-ndjson" },
      body: JSON.stringify({ source, options }),
      signal,
    });
  } catch (error) {
    throw networkError(error);
  }
  if (!response.ok || !response.body) throw await errorFrom(response);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        const message = JSON.parse(line) as
          | { type: "progress"; event: ProgressEvent }
          | { type: "result"; data: Analysis }
          | { type: "error"; status: number; error: { code: string; message: string; hint?: string } };
        if (message.type === "progress") onProgress(message.event);
        else if (message.type === "result") return message.data;
        else throw new ApiError(message.error.code, message.error.message, message.status, message.error.hint);
      }
      if (done) break;
    }
  } catch (error) {
    throw networkError(error);
  }
  throw new ApiError("INCOMPLETE_RESPONSE", "The analysis ended unexpectedly. Please try again.", 0);
}

export interface GeneratedFile {
  blob: Blob;
  filename: string;
  endpoints: number;
}

export async function generateCollections(source: RemoteSource, formats: OutputFormat[], options: ConversionOptions): Promise<GeneratedFile> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/v1/collections/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source, formats, options }),
    });
  } catch (error) {
    throw networkError(error);
  }
  if (!response.ok) throw await errorFrom(response);
  const filename = decodeURIComponent(response.headers.get("x-specferry-filename") ?? "specferry-collection");
  return { blob: await response.blob(), filename, endpoints: Number(response.headers.get("x-specferry-endpoints") ?? 0) };
}

export function saveFile(file: GeneratedFile) {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
