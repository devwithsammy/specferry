import { readFileSync } from "node:fs";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { CONVERSION_STAGES, ERROR_CODES, HTTP_METHODS, OUTPUT_FORMATS, Specferry, type DocumentFetcher } from "@specferry/core";
import { createApp } from "../src/app";
import { swaggerSpec } from "../src/docs";
import { loadEnv } from "../src/config/env";
import { example, unzip, validatePostman } from "../../../test-support/helpers";

const bookstore = readFileSync(example("bookstore-openapi3.yaml"), "utf8");
const petstore = readFileSync(example("petstore-swagger2.json"), "utf8");

/** Fake "internet" so remote URL flows can be tested deterministically. */
function fakeInternet(): DocumentFetcher & { calls: string[] } {
  const routes: Record<string, { body: string; type: string }> = {
    "https://api.example.com/docs/": { type: "text/html", body: `<script>SwaggerUIBundle({ url: "/openapi.yaml" })</script>` },
    "https://api.example.com/openapi.yaml": { type: "application/yaml", body: bookstore },
    "https://petstore.example.com/swagger.json": { type: "application/json", body: petstore },
  };
  const calls: string[] = [];
  return {
    calls,
    async fetch(url) {
      calls.push(url);
      const route = routes[url];
      return route ? { url, status: 200, contentType: route.type, body: route.body } : { url, status: 404, contentType: "text/plain", body: "" };
    },
  };
}

const env = loadEnv({ NODE_ENV: "test", CORS_ORIGINS: "http://localhost:3000", RATE_LIMIT_CONVERSION: "1000", RATE_LIMIT_GLOBAL: "1000" });

describe("Specferry API", () => {
  let internet: ReturnType<typeof fakeInternet>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    internet = fakeInternet();
    app = createApp({ env, specferry: new Specferry({ fetcher: internet, allowFileSources: false }) });
  });

  it("reports health with security headers and a request id", async () => {
    const res = await request(app).get("/api/v1/health").expect(200);
    expect(res.body).toMatchObject({ status: "ok", version: "0.1.0" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-request-id"]).toBeTruthy();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("discovers the spec behind a Swagger UI URL", async () => {
    const res = await request(app).post("/api/v1/specifications/discover").send({ url: "https://api.example.com/docs/" }).expect(200);
    expect(res.body).toMatchObject({
      discovery: { strategy: "swagger-ui-config", specUrl: "https://api.example.com/openapi.yaml" },
      metadata: { title: "Bookstore API", version: "2.4.0" },
      endpoints: 13,
    });
  });

  it("analyzes a URL and returns explorer-ready endpoints without raw schemas", async () => {
    const res = await request(app)
      .post("/api/v1/specifications/analyze")
      .send({ source: { type: "url", url: "https://api.example.com/openapi.yaml" } })
      .expect(200);
    expect(res.body.metadata.title).toBe("Bookstore API");
    expect(res.body.statistics.totalEndpoints).toBe(13);
    expect(res.body.services.map((s: { name: string }) => s.name)).toEqual(["Books", "Authors", "Orders", "Default"]);
    const getBook = res.body.endpoints.find((e: { id: string }) => e.id === "get /books/{bookId}");
    expect(getBook.parameters[0]).toMatchObject({ name: "bookId", in: "path", type: "integer (int64)", example: 42 });
    expect(getBook.parameters[0].schema).toBeUndefined();
    expect(res.body.servers[0].url).toBe("https://eu.api.bookstore.example/v2");
    expect(res.body.securitySchemes).toHaveLength(2);
  });

  it("streams real progress events as NDJSON", async () => {
    const res = await request(app)
      .post("/api/v1/specifications/analyze")
      .set("accept", "application/x-ndjson")
      .send({ source: { type: "url", url: "https://api.example.com/docs/" } })
      .buffer(true)
      .parse((response, callback) => {
        let data = "";
        response.on("data", (chunk: Buffer) => (data += chunk.toString()));
        response.on("end", () => callback(null, data));
      })
      .expect(200);
    expect(res.headers["content-type"]).toMatch(/application\/x-ndjson/);
    const lines = (res.body as string).trim().split("\n").map((l) => JSON.parse(l));
    const stages = lines.filter((l) => l.type === "progress" && l.event.status === "completed").map((l) => l.event.stage);
    expect(stages).toEqual(["discovering", "parsing", "extracting", "organizing"]);
    expect(lines.at(-1)).toMatchObject({ type: "result", data: { metadata: { title: "Bookstore API" } } });
  });

  it("streams errors as a final NDJSON line", async () => {
    const res = await request(app)
      .post("/api/v1/specifications/analyze")
      .set("accept", "application/x-ndjson")
      .send({ source: { type: "document", content: "{ not json" } })
      .buffer(true)
      .parse((response, callback) => {
        let data = "";
        response.on("data", (chunk: Buffer) => (data += chunk.toString()));
        response.on("end", () => callback(null, data));
      });
    const last = JSON.parse((res.body as string).trim().split("\n").at(-1)!);
    expect(last).toMatchObject({ type: "error", status: 422, error: { code: "PARSE_ERROR" } });
  });

  it("previews with filters applied", async () => {
    const res = await request(app)
      .post("/api/v1/collections/preview")
      .send({ source: { type: "document", content: petstore }, options: { methods: ["GET"] } })
      .expect(200);
    expect(res.body.statistics).toMatchObject({ totalEndpoints: 4, excludedEndpoints: 6 });
    expect(res.body.endpoints.every((e: { method: string }) => e.method === "GET")).toBe(true);
  });

  it("generates a Postman collection as a binary JSON download", async () => {
    const res = await request(app)
      .post("/api/v1/collections/generate")
      .send({ source: { type: "url", url: "https://petstore.example.com/swagger.json" }, formats: ["postman"] })
      .expect(200);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.headers["content-disposition"]).toContain('filename="swagger-petstore.postman_collection.json"');
    expect(res.headers["x-specferry-endpoints"]).toBe("10");
    expect(validatePostman(res.body).valid).toBe(true);
  });

  it("generates a Bruno ZIP and bundles multiple formats", async () => {
    const binary = (r: request.Test) =>
      r.buffer(true).parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on("data", (c: Buffer) => chunks.push(c));
        response.on("end", () => callback(null, Buffer.concat(chunks)));
      });

    const brunoRes = await binary(
      request(app).post("/api/v1/collections/generate").send({ source: { type: "document", content: petstore }, formats: ["bruno"] }),
    ).expect(200);
    expect(brunoRes.headers["content-type"]).toBe("application/zip");
    expect(Object.keys(unzip(new Uint8Array(brunoRes.body)))).toContain("Swagger Petstore/bruno.json");

    const both = await binary(
      request(app)
        .post("/api/v1/collections/generate")
        .send({ source: { type: "document", content: petstore }, formats: ["postman", "bruno"], options: { collectionName: "Pets" } }),
    ).expect(200);
    expect(both.headers["content-disposition"]).toContain("pets-specferry.zip");
    const files = Object.keys(unzip(new Uint8Array(both.body)));
    expect(files).toContain("postman/pets.postman_collection.json");
    expect(files).toContain("bruno/Pets/bruno.json");
  });

  it("honours endpoint selection", async () => {
    const res = await request(app)
      .post("/api/v1/collections/generate")
      .send({ source: { type: "document", content: petstore }, formats: ["postman"], options: { endpointIds: ["get /pet/{petId}", "delete /pet/{petId}"] } })
      .expect(200);
    expect(res.headers["x-specferry-endpoints"]).toBe("2");
  });

  it("caches loaded specifications between analyze and generate", async () => {
    const source = { type: "url", url: "https://api.example.com/openapi.yaml" };
    await request(app).post("/api/v1/specifications/analyze").send({ source }).expect(200);
    await request(app).post("/api/v1/collections/generate").send({ source, formats: ["postman"] }).expect(200);
    expect(internet.calls.filter((u) => u.endsWith("openapi.yaml"))).toHaveLength(1);
  });

  it("validates request bodies", async () => {
    const missing = await request(app).post("/api/v1/collections/generate").send({ source: { type: "url", url: "https://x.dev" } }).expect(400);
    expect(missing.body.error.code).toBe("VALIDATION_ERROR");
    const badUrl = await request(app).post("/api/v1/specifications/analyze").send({ source: { type: "url", url: "file:///etc/passwd" } }).expect(400);
    expect(badUrl.body.error.message).toMatch(/http/);
    const fileSource = await request(app).post("/api/v1/specifications/analyze").send({ source: { type: "file", path: "/etc/passwd" } }).expect(400);
    expect(fileSource.body.error.code).toBe("VALIDATION_ERROR");
    const badOption = await request(app)
      .post("/api/v1/collections/generate")
      .send({ source: { type: "document", content: petstore }, formats: ["postman"], options: { evil: true } })
      .expect(400);
    expect(badOption.body.error.code).toBe("VALIDATION_ERROR");
    const badJson = await request(app).post("/api/v1/specifications/analyze").set("content-type", "application/json").send("{oops").expect(400);
    expect(badJson.body.error.code).toBe("INVALID_JSON");
  });

  it("maps engine errors to HTTP statuses", async () => {
    const notFound = await request(app).post("/api/v1/specifications/analyze").send({ source: { type: "url", url: "https://empty.example.com/nothing" } }).expect(422);
    expect(notFound.body.error).toMatchObject({ code: "DISCOVERY_FAILED", hint: expect.any(String) });
    const invalid = await request(app).post("/api/v1/specifications/analyze").send({ source: { type: "document", content: { hello: "world" } } }).expect(422);
    expect(invalid.body.error.code).toBe("INVALID_SPECIFICATION");
    const none = await request(app)
      .post("/api/v1/collections/generate")
      .send({ source: { type: "document", content: petstore }, formats: ["postman"], options: { methods: ["TRACE"] } })
      .expect(422);
    expect(none.body.error.code).toBe("NO_ENDPOINTS");
  });

  it("enforces CORS origins", async () => {
    const allowed = await request(app).options("/api/v1/health").set("origin", "http://localhost:3000").set("access-control-request-method", "GET");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    const denied = await request(app).get("/api/v1/health").set("origin", "https://evil.example");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns 404 JSON for unknown routes and 413 for oversized bodies", async () => {
    expect((await request(app).get("/api/v1/nope").expect(404)).body.error.code).toBe("NOT_FOUND");
    const small = createApp({ env: { ...env, BODY_LIMIT: "1kb" }, specferry: new Specferry({ fetcher: internet }) });
    const res = await request(small).post("/api/v1/specifications/analyze").send({ source: { type: "document", content: petstore } }).expect(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rate limits conversion routes", async () => {
    const limited = createApp({ env: { ...env, RATE_LIMIT_CONVERSION: 2 }, specferry: new Specferry({ fetcher: internet }) });
    const send = () => request(limited).post("/api/v1/collections/preview").send({ source: { type: "document", content: petstore } });
    await send().expect(200);
    await send().expect(200);
    const res = await send().expect(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
  });
});

describe("hosted engine SSRF protection", () => {
  const app = createApp({ env });

  it.each([
    "http://localhost:4004/api/docs/",
    "http://127.0.0.1:8080/openapi.json",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.5/swagger.json",
    "http://[::1]/openapi.json",
  ])("refuses %s with a CLI hint", async (url) => {
    const res = await request(app).post("/api/v1/specifications/analyze").send({ source: { type: "url", url } }).expect(422);
    expect(res.body.error.code).toBe("BLOCKED_ADDRESS");
    expect(res.body.error.hint).toMatch(/npx specferry convert/);
  });

  it("does not resolve external file refs from pasted documents", async () => {
    const doc = { openapi: "3.0.0", info: { title: "x", version: "1" }, paths: { "/a": { $ref: "file:///etc/passwd" } } };
    const res = await request(app).post("/api/v1/specifications/analyze").send({ source: { type: "document", content: doc } }).expect(200);
    expect(res.body.warnings.some((w: { code: string }) => w.code === "UNRESOLVED_REF")).toBe(true);
  });

  it("refuses external refs pointing at internal addresses", async () => {
    const doc = { openapi: "3.0.0", info: { title: "x", version: "1" }, paths: { "/a": { $ref: "http://169.254.169.254/latest/meta-data/#/x" } } };
    const res = await request(app).post("/api/v1/specifications/analyze").send({ source: { type: "document", content: doc } }).expect(422);
    expect(res.body.error.code).toBe("BLOCKED_ADDRESS");
  });
});

describe("API docs", () => {
  const app = createApp({ env, specferry: new Specferry({ fetcher: fakeInternet(), allowFileSources: false }) });

  const spec = swaggerSpec as { openapi: string; paths: Record<string, unknown>; components: { schemas: Record<string, any> } };

  it("builds the OpenAPI document from the route annotations", () => {
    expect(spec.openapi).toBe("3.0.3");
    expect(Object.keys(spec.paths).sort()).toEqual(
      ["/collections/generate", "/collections/preview", "/health", "/specifications/analyze", "/specifications/discover"].sort(),
    );
  });

  it("only contains $refs that resolve", () => {
    const doc = spec;
    const refs: string[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node && typeof node === "object") {
        for (const [key, value] of Object.entries(node)) {
          if (key === "$ref" && typeof value === "string") refs.push(value);
          else walk(value);
        }
      }
    };
    walk(doc);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      const target = ref
        .replace(/^#\//, "")
        .split("/")
        .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part.replace(/~1/g, "/").replace(/~0/g, "~")], doc);
      expect(target, ref).toBeDefined();
    }
  });

  it("keeps documented enums in sync with the engine", () => {
    const schemas = spec.components.schemas;
    expect(schemas.ErrorCode.enum).toEqual(expect.arrayContaining(Object.values(ERROR_CODES)));
    expect(schemas.HttpMethod.enum).toEqual([...HTTP_METHODS]);
    expect(schemas.OutputFormat.enum).toEqual([...OUTPUT_FORMATS]);
    expect(schemas.ProgressEvent.properties.stage.enum).toEqual([...CONVERSION_STAGES]);
  });

  it("serves Swagger UI", async () => {
    const res = await request(app).get("/api/docs/").expect(200).expect("content-type", /html/);
    expect(res.text).toContain("swagger-ui");
  });
});
