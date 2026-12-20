import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Specferry, bundleArtifacts, normalizeSource, type ProgressEvent } from "@specferry/core";
import { example, readExample, unzip, validatePostman } from "../../../test-support/helpers";

describe("normalizeSource", () => {
  it("detects URLs and files", () => {
    expect(normalizeSource("https://x.dev/openapi.json")).toEqual({ type: "url", url: "https://x.dev/openapi.json" });
    expect(normalizeSource("./openapi.json")).toEqual({ type: "file", path: "./openapi.json" });
    expect(() => normalizeSource("ftp://x")).toThrow(/Unsupported/);
    expect(() => normalizeSource("  ")).toThrow(/required/);
  });
});

describe("Specferry engine", () => {
  const specferry = new Specferry();

  it("analyzes without generating artifacts", async () => {
    const analysis = await specferry.analyze({ source: example("bookstore-openapi3.yaml") });
    expect(analysis.metadata.title).toBe("Bookstore API");
    expect(analysis.statistics).toMatchObject({ totalEndpoints: 13, totalServices: 4, deprecatedEndpoints: 1, methods: { GET: 7, POST: 2 } });
    expect(analysis.discovery.strategy).toBe("file");
  });

  it("generates Postman JSON and a Bruno ZIP in one pass", async () => {
    const result = await specferry.generate({ source: example("bookstore-openapi3.yaml"), formats: ["postman", "bruno"] });
    expect(result.artifacts.map((a) => [a.format, a.filename, a.mimeType])).toEqual([
      ["postman", "bookstore-api.postman_collection.json", "application/json"],
      ["bruno", "bookstore-api-bruno.zip", "application/zip"],
    ]);
    const postman = JSON.parse(new TextDecoder().decode(result.artifacts[0]!.content));
    expect(validatePostman(postman).valid).toBe(true);
    const zip = unzip(result.artifacts[1]!.content);
    expect(Object.keys(zip)).toEqual(expect.arrayContaining(["Bookstore API/bruno.json", "Bookstore API/Books/Get a book.bru"]));
    expect(result.artifacts[1]!.size).toBe(result.artifacts[1]!.content.byteLength);
  });

  it("accepts already-loaded documents (object and string)", async () => {
    const text = readExample("petstore-swagger2.json");
    const fromString = await specferry.generate({ source: { type: "document", content: text }, formats: ["postman"] });
    const fromObject = await specferry.generate({ source: { type: "document", content: JSON.parse(text) }, formats: ["postman"] });
    expect(fromString.statistics.totalEndpoints).toBe(10);
    expect(fromObject.statistics.totalEndpoints).toBe(10);
  });

  it("reports progress through every stage in order", async () => {
    const events: ProgressEvent[] = [];
    await specferry.generate({ source: example("petstore-swagger2.json"), formats: ["bruno"], onProgress: (e) => events.push(e) });
    expect(events.filter((e) => e.status === "completed").map((e) => e.stage)).toEqual(["discovering", "parsing", "extracting", "organizing", "generating"]);
  });

  it("filters by method, service, endpoint and deprecation", async () => {
    const byMethod = await specferry.analyze({ source: example("bookstore-openapi3.yaml"), options: { methods: ["GET"] } });
    expect(byMethod.statistics.totalEndpoints).toBe(7);
    expect(byMethod.statistics.excludedEndpoints).toBe(6);
    const byService = await specferry.analyze({ source: example("bookstore-openapi3.yaml"), options: { services: ["orders"] } });
    expect(byService.api.endpoints.map((e) => e.id)).toEqual(["post /orders", "get /orders"]);
    const byId = await specferry.analyze({ source: example("bookstore-openapi3.yaml"), options: { endpointIds: ["get /books", "delete /books/{bookId}"] } });
    expect(byId.statistics.totalServices).toBe(1);
    const noDeprecated = await specferry.analyze({ source: example("bookstore-openapi3.yaml"), options: { includeDeprecated: false } });
    expect(noDeprecated.statistics.totalEndpoints).toBe(12);
  });

  it("splits collections by service", async () => {
    const result = await specferry.generate({ source: example("bookstore-openapi3.yaml"), formats: ["postman", "bruno"], options: { splitByService: true } });
    expect(result.artifacts.filter((a) => a.format === "postman").map((a) => a.filename)).toEqual([
      "bookstore-api-books.postman_collection.json",
      "bookstore-api-authors.postman_collection.json",
      "bookstore-api-orders.postman_collection.json",
      "bookstore-api-default.postman_collection.json",
    ]);
    const zip = unzip(result.artifacts.find((a) => a.format === "bruno")!.content);
    expect(Object.keys(zip).filter((p) => p.endsWith("bruno.json")).length).toBe(4);
  });

  it("bundles artifacts into a single archive", async () => {
    const result = await specferry.generate({ source: example("petstore-swagger2.json"), formats: ["postman", "bruno"] });
    const bundle = bundleArtifacts(result.artifacts, result.metadata.title);
    expect(bundle.filename).toBe("swagger-petstore-specferry.zip");
    const files = Object.keys(unzip(bundle.content));
    expect(files).toContain("postman/swagger-petstore.postman_collection.json");
    expect(files).toContain("bruno/Swagger Petstore/bruno.json");
  });

  it("validates options and formats", async () => {
    await expect(specferry.generate({ source: example("petstore-swagger2.json"), options: { groupBy: "nope" as never } })).rejects.toMatchObject({ code: "INVALID_OPTIONS" });
    await expect(specferry.generate({ source: example("petstore-swagger2.json"), formats: ["insomnia" as never] })).rejects.toMatchObject({ code: "INVALID_OPTIONS" });
    await expect(specferry.generate({ source: example("petstore-swagger2.json"), options: { endpointIds: [] } })).rejects.toMatchObject({ code: "NO_ENDPOINTS" });
  });

  it("rejects invalid specifications with clear errors", async () => {
    await expect(specferry.generate({ source: { type: "document", content: "not: [a spec" } })).rejects.toMatchObject({ code: "PARSE_ERROR" });
    await expect(specferry.generate({ source: { type: "document", content: { hello: "world" } } })).rejects.toMatchObject({ code: "INVALID_SPECIFICATION" });
    await expect(specferry.generate({ source: { type: "document", content: { swagger: "1.2" } } })).rejects.toMatchObject({ code: "UNSUPPORTED_VERSION" });
    await expect(specferry.generate({ source: "./does-not-exist.yaml" })).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
  });

  it("disables file sources when configured (server mode)", async () => {
    const server = new Specferry({ allowFileSources: false });
    await expect(server.analyze({ source: example("petstore-swagger2.json") })).rejects.toMatchObject({ code: "FILE_ACCESS_DENIED" });
  });

  it("supports the static one-shot API", async () => {
    const result = await Specferry.convert({ source: example("petstore-swagger2.json"), formats: ["postman"] });
    expect(result.success).toBe(true);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });
});

describe("Specferry engine over HTTP", () => {
  let server: Server;
  let base: string;
  const bookstore = readFileSync(example("bookstore-openapi3.yaml"), "utf8");

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/api/docs/") {
        res.setHeader("content-type", "text/html");
        res.end(`<!doctype html><html><body><div id="swagger-ui"></div><script src="./swagger-ui-bundle.js"></script><script src="./swagger-ui-init.js"></script></body></html>`);
      } else if (req.url === "/api/docs/swagger-ui-init.js") {
        res.setHeader("content-type", "application/javascript");
        res.end(`window.onload = function() { const ui = SwaggerUIBundle({ url: "/api/openapi.yaml", dom_id: "#swagger-ui" }); }`);
      } else if (req.url === "/api/openapi.yaml") {
        res.setHeader("content-type", "application/yaml");
        res.end(bookstore);
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("converts a local Swagger UI page when private networks are allowed (CLI mode)", async () => {
    const local = new Specferry({ network: { allowPrivateNetworks: true } });
    const result = await local.generate({ source: `${base}/api/docs/`, formats: ["postman"] });
    expect(result.discovery).toMatchObject({ strategy: "swagger-ui-config", specUrl: `${base}/api/openapi.yaml` });
    expect(result.statistics.totalEndpoints).toBe(13);
  });

  it("refuses the same URL in the default (hosted, SSRF-safe) mode", async () => {
    await expect(new Specferry().analyze({ source: `${base}/api/docs/` })).rejects.toMatchObject({ code: "BLOCKED_ADDRESS", hint: expect.stringMatching(/npx specferry/) });
  });
});
