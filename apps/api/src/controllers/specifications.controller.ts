import type { Request, Response } from "express";
import type { AnalyzeRequest, DiscoverRequest, ProgressEvent } from "@specferry/core";
import { toErrorResponse } from "../middleware/error-handler";
import type { ConversionService } from "../services/conversion.service";

export const NDJSON = "application/x-ndjson";

export class SpecificationsController {
  constructor(private readonly service: ConversionService) {}

  discover = async (req: Request, res: Response) => {
    const { url } = req.body as DiscoverRequest;
    res.json(await this.service.discover(url));
  };

  /**
   * Analyses a specification. Clients sending `Accept: application/x-ndjson`
   * receive real progress events as the engine reports them, followed by a
   * final `result` (or `error`) line - no simulated progress.
   */
  analyze = async (req: Request, res: Response) => {
    const { source, options } = req.body as AnalyzeRequest;
    const wantsStream = (req.get("accept") ?? "").includes(NDJSON);
    if (!wantsStream) {
      res.json(await this.service.analyze(source, options));
      return;
    }

    res.status(200);
    res.setHeader("content-type", `${NDJSON}; charset=utf-8`);
    res.setHeader("cache-control", "no-cache, no-transform");
    res.setHeader("x-accel-buffering", "no");
    res.flushHeaders();
    const send = (line: unknown) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(line)}\n`);
    };
    try {
      const result = await this.service.analyze(source, options, (event: ProgressEvent) => send({ type: "progress", event }));
      send({ type: "result", data: result });
    } catch (error) {
      const { status, body } = toErrorResponse(error, String(req.id ?? ""));
      if (status >= 500) req.log?.error({ err: error }, "streamed analysis failed");
      send({ type: "error", status, ...body });
    } finally {
      res.end();
    }
  };
}
