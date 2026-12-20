import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { SPECFERRY_VERSION, analyzeRequestSchema, discoverRequestSchema, generateRequestSchema } from "@specferry/core";
import type { Env } from "../config/env";
import { CollectionsController } from "../controllers/collections.controller";
import { SpecificationsController } from "../controllers/specifications.controller";
import { validateBody } from "../middleware/validate";
import type { ConversionService } from "../services/conversion.service";

const startedAt = Date.now();

export function createRouter(service: ConversionService, env: Env): Router {
  const router = Router();
  const specifications = new SpecificationsController(service);
  const collections = new CollectionsController(service);

  // Conversion routes fetch remote documents and do real work: tighter limit.
  const conversionLimiter = rateLimit({
    windowMs: 60_000,
    limit: env.RATE_LIMIT_CONVERSION,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many conversions. Please wait a minute and try again." } },
  });

  /**
   * @openapi
   * /health:
   *   get:
   *     tags: [System]
   *     operationId: getHealth
   *     summary: Health check
   *     description: Liveness probe. Not subject to the conversion rate limit.
   *     responses:
   *       200:
   *         description: The API is up.
   *         content:
   *           application/json:
   *             schema:
   *               $ref: "#/components/schemas/HealthResponse"
   *       429:
   *         $ref: "#/components/responses/RateLimited"
   */
  router.get("/health", (_req, res) => {
    res.json({ status: "ok", version: SPECFERRY_VERSION, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
  });

  /**
   * @openapi
   * /specifications/discover:
   *   post:
   *     tags: [Specifications]
   *     operationId: discoverSpecification
   *     summary: Discover a specification from a URL
   *     description: |
   *       Resolves a URL to an OpenAPI/Swagger document. The URL may point at the raw spec or at a
   *       documentation page: Specferry inspects Swagger UI configuration, Redoc pages and common paths
   *       such as `/openapi.json` and `/v3/api-docs`.
   *
   *       When Swagger UI advertises several specs, they are listed in `discovery.candidates`.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: "#/components/schemas/DiscoverRequest"
   *     responses:
   *       200:
   *         description: A specification was found and parsed.
   *         headers:
   *           RateLimit:
   *             $ref: "#/components/headers/RateLimit"
   *           RateLimit-Policy:
   *             $ref: "#/components/headers/RateLimitPolicy"
   *         content:
   *           application/json:
   *             schema:
   *               $ref: "#/components/schemas/DiscoverResponse"
   *       400:
   *         $ref: "#/components/responses/BadRequest"
   *       413:
   *         $ref: "#/components/responses/PayloadTooLarge"
   *       422:
   *         $ref: "#/components/responses/UnprocessableSpecification"
   *       429:
   *         $ref: "#/components/responses/RateLimited"
   *       500:
   *         $ref: "#/components/responses/InternalError"
   *       502:
   *         $ref: "#/components/responses/UpstreamError"
   *       504:
   *         $ref: "#/components/responses/UpstreamTimeout"
   */
  router.post("/specifications/discover", conversionLimiter, validateBody(discoverRequestSchema), specifications.discover);

  /**
   * @openapi
   * /specifications/analyze:
   *   post:
   *     tags: [Specifications]
   *     operationId: analyzeSpecification
   *     summary: Analyse a specification
   *     description: |
   *       Loads a specification and returns its metadata, servers, security schemes, services (folders)
   *       and endpoints, with the conversion options (filters, grouping) applied.
   *
   *       **Streaming:** send `Accept: application/x-ndjson` to receive real progress events as the
   *       engine reports them. The response is then always `200`, and each line is one JSON object:
   *       zero or more `progress` lines followed by exactly one `result` or `error` line.
   *     parameters:
   *       - in: header
   *         name: Accept
   *         required: false
   *         description: Use `application/x-ndjson` to stream progress.
   *         schema:
   *           type: string
   *           enum: [application/json, application/x-ndjson]
   *           default: application/json
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: "#/components/schemas/AnalyzeRequest"
   *           examples:
   *             url:
   *               summary: From a URL
   *               value:
   *                 source: { type: url, url: "https://petstore3.swagger.io/api/v3/openapi.json" }
   *             filtered:
   *               summary: Only GET and POST, grouped by path
   *               value:
   *                 source: { type: url, url: "https://petstore3.swagger.io/api/v3/openapi.json" }
   *                 options: { methods: [GET, POST], groupBy: path }
   *             document:
   *               summary: Inline document
   *               value:
   *                 source:
   *                   type: document
   *                   content: { openapi: 3.0.3, info: { title: Notes, version: 1.0.0 }, paths: { /notes: { get: { responses: { "200": { description: OK } } } } } }
   *     responses:
   *       200:
   *         description: Analysis result, or an NDJSON stream when requested.
   *         headers:
   *           RateLimit:
   *             $ref: "#/components/headers/RateLimit"
   *           RateLimit-Policy:
   *             $ref: "#/components/headers/RateLimitPolicy"
   *         content:
   *           application/json:
   *             schema:
   *               $ref: "#/components/schemas/AnalysisResponse"
   *           application/x-ndjson:
   *             schema:
   *               $ref: "#/components/schemas/AnalyzeStreamLine"
   *       400:
   *         $ref: "#/components/responses/BadRequest"
   *       413:
   *         $ref: "#/components/responses/PayloadTooLarge"
   *       422:
   *         $ref: "#/components/responses/UnprocessableSpecification"
   *       429:
   *         $ref: "#/components/responses/RateLimited"
   *       500:
   *         $ref: "#/components/responses/InternalError"
   *       502:
   *         $ref: "#/components/responses/UpstreamError"
   *       504:
   *         $ref: "#/components/responses/UpstreamTimeout"
   */
  router.post("/specifications/analyze", conversionLimiter, validateBody(analyzeRequestSchema), specifications.analyze);

  /**
   * @openapi
   * /collections/preview:
   *   post:
   *     tags: [Collections]
   *     operationId: previewCollection
   *     summary: Preview the endpoints a collection will contain
   *     description: |
   *       A lightweight version of `analyze`: returns compact endpoint and service lists after the
   *       options (method, service and endpoint filters, `includeDeprecated`) are applied.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: "#/components/schemas/AnalyzeRequest"
   *     responses:
   *       200:
   *         description: Preview of the collection contents.
   *         content:
   *           application/json:
   *             schema:
   *               $ref: "#/components/schemas/PreviewResponse"
   *       400:
   *         $ref: "#/components/responses/BadRequest"
   *       413:
   *         $ref: "#/components/responses/PayloadTooLarge"
   *       422:
   *         $ref: "#/components/responses/UnprocessableSpecification"
   *       429:
   *         $ref: "#/components/responses/RateLimited"
   *       500:
   *         $ref: "#/components/responses/InternalError"
   *       502:
   *         $ref: "#/components/responses/UpstreamError"
   *       504:
   *         $ref: "#/components/responses/UpstreamTimeout"
   */
  router.post("/collections/preview", conversionLimiter, validateBody(analyzeRequestSchema), collections.preview);

  /**
   * @openapi
   * /collections/generate:
   *   post:
   *     tags: [Collections]
   *     operationId: generateCollection
   *     summary: Generate and download collections
   *     description: |
   *       Generates the requested formats and returns the file as the response body:
   *       - `postman` alone: Postman v2.1 JSON (`application/json`)
   *       - `bruno` alone: Bruno collection as a ZIP (`application/zip`)
   *       - several formats or `splitByService: true`: a ZIP bundle of every artifact
   *
   *       Summary metadata is returned in `X-Specferry-*` headers so the body stays a plain file.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: "#/components/schemas/GenerateRequest"
   *           examples:
   *             postman:
   *               summary: Postman collection with a bearer token
   *               value:
   *                 source: { type: url, url: "https://petstore3.swagger.io/api/v3/openapi.json" }
   *                 formats: [postman]
   *                 options: { collectionName: Petstore, auth: { type: bearer, token: "{{token}}" } }
   *             both:
   *               summary: Postman and Bruno, one collection per service
   *               value:
   *                 source: { type: url, url: "https://petstore3.swagger.io/api/v3/openapi.json" }
   *                 formats: [postman, bruno]
   *                 options: { splitByService: true, environmentName: Local }
   *     responses:
   *       200:
   *         description: The generated file.
   *         headers:
   *           Content-Disposition:
   *             description: "`attachment` with an ASCII `filename` and an RFC 5987 `filename*`."
   *             schema: { type: string }
   *           X-Specferry-Filename:
   *             description: URI-encoded download filename.
   *             schema: { type: string }
   *           X-Specferry-Endpoints:
   *             description: Number of endpoints included.
   *             schema: { type: integer }
   *           X-Specferry-Services:
   *             description: Number of services (folders) included.
   *             schema: { type: integer }
   *           X-Specferry-Artifacts:
   *             description: Comma-separated, URI-encoded filenames of every generated artifact.
   *             schema: { type: string }
   *           X-Specferry-Warnings:
   *             description: Number of conversion warnings.
   *             schema: { type: integer }
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               description: Postman Collection v2.1 document.
   *           application/zip:
   *             schema:
   *               type: string
   *               format: binary
   *       400:
   *         $ref: "#/components/responses/BadRequest"
   *       413:
   *         $ref: "#/components/responses/PayloadTooLarge"
   *       422:
   *         $ref: "#/components/responses/UnprocessableSpecification"
   *       429:
   *         $ref: "#/components/responses/RateLimited"
   *       500:
   *         $ref: "#/components/responses/InternalError"
   *       502:
   *         $ref: "#/components/responses/UpstreamError"
   *       504:
   *         $ref: "#/components/responses/UpstreamTimeout"
   */
  router.post("/collections/generate", conversionLimiter, validateBody(generateRequestSchema), collections.generate);

  return router;
}
