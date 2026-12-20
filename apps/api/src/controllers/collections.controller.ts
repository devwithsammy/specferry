import type { Request, Response } from "express";
import type { AnalyzeRequest, GenerateRequest } from "@specferry/core";
import type { ConversionService } from "../services/conversion.service";

/** RFC 6266 / 5987 Content-Disposition with an ASCII fallback. */
function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export class CollectionsController {
  constructor(private readonly service: ConversionService) {}

  /** Compact list of the endpoints that would be generated with the given options. */
  preview = async (req: Request, res: Response) => {
    const { source, options } = req.body as AnalyzeRequest;
    const analysis = await this.service.analyze(source, options);
    res.json({
      metadata: analysis.metadata,
      statistics: analysis.statistics,
      services: analysis.services.map((service) => ({
        name: service.name,
        slug: service.slug,
        description: service.description,
        endpoints: service.endpointIds.length,
      })),
      endpoints: analysis.endpoints.map((e) => ({ id: e.id, method: e.method, path: e.path, name: e.name, service: e.service, deprecated: e.deprecated, tags: e.tags })),
      warnings: analysis.warnings,
    });
  };

  /**
   * Generates collections and streams the file back as binary - Postman JSON,
   * a Bruno ZIP, or a ZIP bundle when several artifacts are produced.
   * Metadata travels in `X-Specferry-*` headers so the body stays a plain file.
   */
  generate = async (req: Request, res: Response) => {
    const { source, formats, options } = req.body as GenerateRequest;
    const { result, download } = await this.service.generate(source, formats, options);
    res.setHeader("content-type", download.mimeType);
    res.setHeader("content-length", String(download.content.byteLength));
    res.setHeader("content-disposition", contentDisposition(download.filename));
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-specferry-filename", encodeURIComponent(download.filename));
    res.setHeader("x-specferry-endpoints", String(result.statistics.totalEndpoints));
    res.setHeader("x-specferry-services", String(result.statistics.totalServices));
    res.setHeader("x-specferry-artifacts", result.artifacts.map((a) => encodeURIComponent(a.filename)).join(","));
    res.setHeader("x-specferry-warnings", String(result.warnings.length));
    res.end(Buffer.from(download.content.buffer, download.content.byteOffset, download.content.byteLength));
  };
}
