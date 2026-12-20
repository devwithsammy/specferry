import { describe, expect, it } from "vitest";
import { commonSpecCandidates, discoverSpecification, extractBalanced, findConfigScripts, parseUiConfig, type DocumentFetcher } from "@specferry/openapi";
import { SpecferryError } from "@specferry/shared";

const SPEC = { openapi: "3.0.0", info: { title: "T", version: "1" }, paths: { "/a": { get: { responses: { 200: { description: "ok" } } } } } };

/** In-memory fetcher: maps URL → { status, body, contentType }. */
function mockFetcher(routes: Record<string, { status?: number; body: string; contentType?: string }>): DocumentFetcher & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async fetch(url) {
      calls.push(url);
      const route = routes[url];
      if (!route) return { url, status: 404, contentType: "text/plain", body: "not found" };
      return { url, status: route.status ?? 200, contentType: route.contentType ?? "application/json", body: route.body };
    },
  };
}

describe("Swagger UI configuration parsing", () => {
  it("reads a single url", () => {
    const html = `<script>window.ui = SwaggerUIBundle({ url: "/v3/api-docs", dom_id: '#swagger-ui', validatorUrl: "https://validator.example" })</script>`;
    expect(parseUiConfig(html).url).toBe("/v3/api-docs");
  });

  it("reads urls with names and primaryName", () => {
    const js = `SwaggerUIBundle({ urls: [{url: "/v1/openapi.json", name: "v1"}, {"url": '/v2/openapi.json', "name": "v2"}], "urls.primaryName": "v2" })`;
    const config = parseUiConfig(js);
    expect(config.urls).toEqual([
      { url: "/v1/openapi.json", name: "v1" },
      { url: "/v2/openapi.json", name: "v2" },
    ]);
    expect(config.primaryName).toBe("v2");
    expect(config.url).toBeUndefined();
  });

  it("extracts an inline NestJS swaggerDoc without executing JS", () => {
    const js = `window.onload = function() {\n let options = {\n  "swaggerDoc": ${JSON.stringify(SPEC)},\n  "customOptions": {}\n};\n url = options.swaggerUrl || url };`;
    expect(parseUiConfig(js).inlineSpec).toEqual(SPEC);
  });

  it("reads configUrl, Redoc and Scalar sources", () => {
    expect(parseUiConfig(`SwaggerUIBundle({ configUrl: "/swagger-config" })`).configUrl).toBe("/swagger-config");
    expect(parseUiConfig(`<redoc spec-url="openapi.yaml"></redoc>`).url).toBe("openapi.yaml");
    expect(parseUiConfig(`<script id="api-reference" data-url="/openapi.json"></script>`).url).toBe("/openapi.json");
  });

  it("extracts balanced blocks that contain braces inside strings", () => {
    const text = `x = {"a": "}{", "b": [1, {"c": "]"}]} trailing`;
    expect(extractBalanced(text, 4)).toBe(`{"a": "}{", "b": [1, {"c": "]"}]}`);
  });

  it("finds same-origin init scripts and skips library bundles", () => {
    const html = `<script src="./swagger-ui-bundle.js"></script><script src="./swagger-ui-init.js"></script><script src="https://cdn.example/swagger-initializer.js"></script>`;
    expect(findConfigScripts(html, "http://localhost:4004/api/docs/")).toEqual(["http://localhost:4004/api/docs/swagger-ui-init.js"]);
  });

  it("builds conventional candidates, NestJS -json first", () => {
    const candidates = commonSpecCandidates("http://localhost:4004/api/docs/");
    expect(candidates[0]).toBe("http://localhost:4004/api/docs-json");
    expect(candidates).toContain("http://localhost:4004/openapi.json");
    expect(candidates).toContain("http://localhost:4004/v3/api-docs");
    expect(candidates.length).toBeLessThanOrEqual(16);
  });
});

describe("discoverSpecification", () => {
  it("returns a direct JSON spec", async () => {
    const fetcher = mockFetcher({ "https://api.example.com/openapi.json": { body: JSON.stringify(SPEC) } });
    const result = await discoverSpecification("https://api.example.com/openapi.json", fetcher);
    expect(result.discovery.strategy).toBe("direct");
    expect(result.document.openapi).toBe("3.0.0");
  });

  it("returns a direct YAML spec", async () => {
    const fetcher = mockFetcher({
      "https://api.example.com/openapi.yaml": { body: "openapi: 3.1.0\ninfo:\n  title: Y\n  version: '1'\npaths: {}\n", contentType: "application/yaml" },
    });
    const result = await discoverSpecification("https://api.example.com/openapi.yaml", fetcher);
    expect(result.discovery.format).toBe("yaml");
  });

  it("follows Swagger UI url configuration relative to the page", async () => {
    const fetcher = mockFetcher({
      "https://api.example.com/docs/": { contentType: "text/html", body: `<html><script>SwaggerUIBundle({url: "../specs/openapi.json"})</script></html>` },
      "https://api.example.com/specs/openapi.json": { body: JSON.stringify(SPEC) },
    });
    const result = await discoverSpecification("https://api.example.com/docs/", fetcher);
    expect(result.discovery).toMatchObject({ strategy: "swagger-ui-config", specUrl: "https://api.example.com/specs/openapi.json" });
  });

  it("reads NestJS swagger-ui-init.js with an inline document", async () => {
    const fetcher = mockFetcher({
      "http://localhost:4004/api/docs/": {
        contentType: "text/html",
        body: `<html><body><div id="swagger-ui"></div><script src="./swagger-ui-bundle.js"></script><script src="./swagger-ui-init.js"></script></body></html>`,
      },
      "http://localhost:4004/api/docs/swagger-ui-init.js": {
        contentType: "application/javascript",
        body: `window.onload = function() { let options = { "swaggerDoc": ${JSON.stringify(SPEC)}, "customOptions": {} }; }`,
      },
    });
    const result = await discoverSpecification("http://localhost:4004/api/docs/", fetcher);
    expect(result.discovery.strategy).toBe("swagger-ui-inline");
    expect(result.document.info).toEqual(SPEC.info);
  });

  it("selects the primary spec from multiple urls and reports candidates", async () => {
    const fetcher = mockFetcher({
      "https://x.dev/docs": {
        contentType: "text/html",
        body: `<script>SwaggerUIBundle({ urls: [{url:"/a.json",name:"A"},{url:"/b.json",name:"B"}], "urls.primaryName": "B" })</script>`,
      },
      "https://x.dev/b.json": { body: JSON.stringify({ ...SPEC, info: { title: "B", version: "1" } }) },
    });
    const result = await discoverSpecification("https://x.dev/docs", fetcher);
    expect(result.discovery.candidates.map((c) => c.name)).toEqual(["A", "B"]);
    expect((result.document.info as { title: string }).title).toBe("B");
  });

  it("probes common paths when the page has no configuration", async () => {
    const fetcher = mockFetcher({
      "http://localhost:3000/api": { contentType: "text/html", body: "<html>custom docs</html>" },
      "http://localhost:3000/api-json": { body: JSON.stringify(SPEC) },
    });
    const result = await discoverSpecification("http://localhost:3000/api", fetcher);
    expect(result.discovery).toMatchObject({ strategy: "common-path", specUrl: "http://localhost:3000/api-json" });
  });

  it("fails with a helpful error when nothing is found", async () => {
    const fetcher = mockFetcher({ "https://nothing.dev/": { contentType: "text/html", body: "<html>hello</html>" } });
    const error = await discoverSpecification("https://nothing.dev/", fetcher).catch((e) => e);
    expect(error).toBeInstanceOf(SpecferryError);
    expect(error.code).toBe("DISCOVERY_FAILED");
    expect(error.hint).toMatch(/direct link/);
    expect(error.details.tried.length).toBeGreaterThan(3);
  });

  it("reports when a referenced spec is not valid", async () => {
    const fetcher = mockFetcher({
      "https://x.dev/docs": { contentType: "text/html", body: `<script>SwaggerUIBundle({url: "/spec.json"})</script>` },
      "https://x.dev/spec.json": { body: `{"hello": "world"}` },
    });
    await expect(discoverSpecification("https://x.dev/docs", fetcher)).rejects.toMatchObject({ code: "INVALID_SPECIFICATION" });
  });
});
