import { describe, expect, it } from "vitest";
import { RefResolver, extractApiDefinition, parseSpecification, parseText, sampleFromSchema, groupEndpoints } from "@specferry/openapi";
import { example, readExample } from "../../../test-support/helpers";
import { pathToFileURL } from "node:url";

async function load(name: string, sourceUrl?: string) {
  const { document } = parseSpecification(readExample(name));
  const resolver = new RefResolver(document, pathToFileURL(example(name)).href, { allowFiles: true });
  await resolver.preload();
  return extractApiDefinition(document, resolver, { sourceUrl });
}

describe("parsing", () => {
  it("parses JSON and YAML", () => {
    expect(parseText(`{"a":1}`).format).toBe("json");
    expect(parseText("a: 1\nb: [1, 2]").value).toEqual({ a: 1, b: [1, 2] });
  });

  it("rejects non-spec documents and unsupported versions", () => {
    expect(() => parseSpecification(`{"hello": "world"}`)).toThrow(/not a Swagger or OpenAPI/);
    expect(() => parseSpecification("")).toThrow(/empty/);
    expect(() => parseSpecification("{ invalid json")).toThrow(/Invalid/);
  });

  it("bounds YAML alias expansion", () => {
    const bomb = ["a: &a [x, x, x, x, x, x, x, x, x]", ...Array.from({ length: 9 }, (_, i) => `${String.fromCharCode(98 + i)}: &${String.fromCharCode(98 + i)} [*${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}, *${String.fromCharCode(97 + i)}]`)].join("\n");
    expect(() => parseText(bomb)).toThrow();
  });
});

describe("OpenAPI 3.0 extraction", () => {
  it("extracts every operation including HEAD and untagged ones", async () => {
    const api = await load("bookstore-openapi3.yaml");
    expect(api.metadata).toMatchObject({ title: "Bookstore API", version: "2.4.0", specVersion: "openapi-3.0" });
    expect(api.endpoints).toHaveLength(13);
    expect(api.endpoints.map((e) => e.id)).toContain("head /health");
    expect(api.services.map((s) => s.name)).toEqual(["Books", "Authors", "Orders", "Default"]);
  });

  it("substitutes server variables", async () => {
    const api = await load("bookstore-openapi3.yaml");
    expect(api.servers[0]).toMatchObject({ url: "https://eu.api.bookstore.example/v2", template: "https://{region}.api.bookstore.example/v2" });
    expect(api.servers[0]!.variables[0]).toMatchObject({ name: "region", default: "eu", enum: ["eu", "us"] });
  });

  it("inherits path-level parameters and resolves parameter refs", async () => {
    const api = await load("bookstore-openapi3.yaml");
    const getBook = api.endpoints.find((e) => e.id === "get /books/{bookId}")!;
    expect(getBook.parameters).toEqual([expect.objectContaining({ name: "bookId", in: "path", required: true, example: 42, exampleFromSpec: true })]);
    const listBooks = api.endpoints.find((e) => e.operationId === "listBooks")!;
    expect(listBooks.parameters.map((p) => p.name)).toEqual(["page", "limit", "genre", "q"]);
    expect(listBooks.parameters[0]).toMatchObject({ example: 1, exampleFromSpec: true });
  });

  it("applies global, overridden, public and combined security", async () => {
    const api = await load("bookstore-openapi3.yaml");
    const byOp = (id: string) => api.endpoints.find((e) => e.operationId === id)!;
    expect(api.globalSecurity).toEqual([{ schemes: [{ key: "bearerAuth", scopes: [] }] }]);
    expect(byOp("createBook").security).toEqual(api.globalSecurity);
    expect(byOp("listBooks").security).toEqual([]);
    expect(byOp("listAuthors").security).toEqual([{ schemes: [{ key: "apiKeyAuth", scopes: [] }] }]);
    expect(byOp("placeOrder").security[0]!.schemes.map((s) => s.key)).toEqual(["bearerAuth", "apiKeyAuth"]);
    expect(api.securitySchemes).toEqual([
      expect.objectContaining({ key: "bearerAuth", type: "bearer", bearerFormat: "JWT" }),
      expect.objectContaining({ key: "apiKeyAuth", type: "apiKey", in: "header", name: "X-API-Key" }),
    ]);
  });

  it("extracts request bodies, named examples and multipart uploads", async () => {
    const api = await load("bookstore-openapi3.yaml");
    const create = api.endpoints.find((e) => e.operationId === "createBook")!;
    expect(create.requestBody!.contents[0]).toMatchObject({ mediaType: "application/json", exampleFromSpec: true });
    expect(create.requestBody!.contents[0]!.examples[0]).toMatchObject({ name: "dune", summary: "Dune" });
    const upload = api.endpoints.find((e) => e.operationId === "uploadCover")!;
    expect(upload.requestBody!.contents[0]!.mediaType).toBe("multipart/form-data");
  });

  it("handles allOf, readOnly and recursive schemas", async () => {
    const api = await load("bookstore-openapi3.yaml");
    const getBook = api.endpoints.find((e) => e.operationId === "getBook")!;
    expect(getBook.responses.find((r) => r.status === "200")!.contents[0]!.example).toMatchObject({ id: 42 });
    const listOrders = api.endpoints.find((e) => e.operationId === "placeOrder")!;
    const body = listOrders.requestBody!.contents[0]!.example as Record<string, unknown>;
    expect(body).toHaveProperty("items");
    expect(body).toHaveProperty("shippingAddress.country", "NG");
    expect(api.warnings.some((w) => w.code === "CIRCULAR_REF")).toBe(true);
  });

  it("marks deprecated operations and generates fallback names", async () => {
    const api = await load("bookstore-openapi3.yaml");
    expect(api.endpoints.find((e) => e.operationId === "legacySearch")!.deprecated).toBe(true);
    expect(api.endpoints.find((e) => e.operationId === "listAuthors")!.name).toBe("List authors");
    expect(api.endpoints.find((e) => e.id === "head /health")!.name).toBe("HEAD /health");
  });
});

describe("Swagger 2.0 extraction", () => {
  it("normalises host/basePath/schemes into a server", async () => {
    const api = await load("petstore-swagger2.json");
    expect(api.metadata.specVersion).toBe("swagger-2.0");
    expect(api.servers).toEqual([{ url: "https://petstore.swagger.io/v2", template: "https://petstore.swagger.io/v2", variables: [] }]);
    expect(api.endpoints).toHaveLength(10);
  });

  it("converts body and formData parameters into request bodies", async () => {
    const api = await load("petstore-swagger2.json");
    const addPet = api.endpoints.find((e) => e.operationId === "addPet")!;
    expect(addPet.requestBody!.contents.map((c) => c.mediaType)).toEqual(["application/json", "application/xml"]);
    expect(addPet.requestBody!.contents[0]!.example).toMatchObject({ name: "doggie" });
    const form = api.endpoints.find((e) => e.operationId === "updatePetWithForm")!;
    expect(form.requestBody!.contents[0]!.mediaType).toBe("application/x-www-form-urlencoded");
    const upload = api.endpoints.find((e) => e.operationId === "uploadFile")!;
    expect(upload.requestBody!.contents[0]!.mediaType).toBe("multipart/form-data");
    expect((upload.requestBody!.contents[0]!.schema!.properties as Record<string, { format?: string }>).file!.format).toBe("binary");
  });

  it("uses x-example and maps OAuth2 / basic / apiKey definitions", async () => {
    const api = await load("petstore-swagger2.json");
    expect(api.endpoints.find((e) => e.operationId === "getPetById")!.parameters[0]).toMatchObject({ example: 10, exampleFromSpec: true });
    const oauth = api.securitySchemes.find((s) => s.key === "petstore_auth")!;
    expect(oauth.flows![0]).toMatchObject({ type: "implicit", authorizationUrl: "https://petstore.swagger.io/oauth/authorize" });
    expect(api.securitySchemes.find((s) => s.key === "basic")!.type).toBe("basic");
  });

  it("keeps response examples by media type", async () => {
    const api = await load("petstore-swagger2.json");
    const find = api.endpoints.find((e) => e.operationId === "findPetsByStatus")!;
    expect(find.responses[0]!.contents[0]).toMatchObject({ mediaType: "application/json", exampleFromSpec: true });
  });
});

describe("OpenAPI 3.1 with external references", () => {
  it("resolves path items, schemas and parameters across files", async () => {
    const api = await load("multi-file/openapi.yaml");
    expect(api.metadata.specVersion).toBe("openapi-3.1");
    expect(api.endpoints.map((e) => e.id)).toEqual(["get /notes", "post /notes", "get /notes/{noteId}"]);
    const create = api.endpoints.find((e) => e.operationId === "createNote")!;
    expect(create.requestBody!.contents[0]!.example).toEqual({ title: "Groceries", body: "Milk, eggs" });
    expect(create.security[0]!.schemes[0]).toEqual({ key: "oauth", scopes: ["notes:write"] });
    expect(api.endpoints[2]!.parameters[0]).toMatchObject({ name: "noteId", in: "path" });
    expect(api.warnings.filter((w) => w.code === "UNRESOLVED_REF")).toEqual([]);
  });

  it("resolves relative servers against the source URL", async () => {
    const api = await load("multi-file/openapi.yaml", "https://notes.example/docs/openapi.yaml");
    expect(api.servers[0]!.url).toBe("https://notes.example/api");
  });

  it("refuses file references from non-file roots", async () => {
    const doc = { openapi: "3.0.0", info: { title: "x", version: "1" }, paths: { "/a": { $ref: "file:///etc/passwd" } } };
    const resolver = new RefResolver(doc, "https://example.com/openapi.json", { allowFiles: true });
    await resolver.preload();
    const api = extractApiDefinition(doc, resolver, {});
    expect(api.warnings.some((w) => w.code === "UNRESOLVED_REF" && /not allowed/.test(w.message))).toBe(true);
  });
});

describe("robustness", () => {
  it("keeps operations without responses or ids and adds undocumented path params", async () => {
    const doc = { openapi: "3.0.0", info: { title: "x", version: "1" }, paths: { "/users/{id}/posts/{postId}": { get: {}, delete: { parameters: [{ in: "query" }] } } } };
    const resolver = new RefResolver(doc, undefined);
    const api = extractApiDefinition(doc, resolver);
    expect(api.endpoints).toHaveLength(2);
    expect(api.endpoints[0]!.parameters.map((p) => p.name).sort()).toEqual(["id", "postId"]);
    expect(api.warnings.some((w) => w.code === "INVALID_OPERATION")).toBe(true);
    expect(api.warnings.some((w) => w.code === "NO_SERVERS")).toBe(true);
  });

  it("reports unresolved and duplicate references", async () => {
    const doc = {
      openapi: "3.0.0",
      info: { title: "x", version: "1" },
      paths: {
        "/a": { get: { operationId: "dup", responses: { 200: { $ref: "#/components/responses/Missing" } } } },
        "/b": { get: { operationId: "dup" } },
      },
    };
    const resolver = new RefResolver(doc, undefined);
    const api = extractApiDefinition(doc, resolver);
    expect(api.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(["UNRESOLVED_REF", "DUPLICATE_OPERATION_ID"]));
  });
});

describe("schema sampling", () => {
  it("prefers explicit values and respects formats", () => {
    expect(sampleFromSchema({ type: "string", format: "email" })).toBe("user@example.com");
    expect(sampleFromSchema({ type: "string", enum: ["a", "b"] })).toBe("a");
    expect(sampleFromSchema({ type: ["null", "integer"], minimum: 5 })).toBe(5);
    expect(sampleFromSchema({ oneOf: [{ type: "null" }, { type: "boolean" }] })).toBe(true);
    expect(sampleFromSchema({ type: "object", properties: { id: { type: "integer", readOnly: true }, name: { type: "string" } } })).toEqual({ name: "string" });
    expect(sampleFromSchema({ type: "object", properties: { pw: { type: "string", writeOnly: true } } }, "response")).toEqual({});
  });
});

describe("grouping", () => {
  it("groups by path after stripping common prefixes", async () => {
    const api = await load("bookstore-openapi3.yaml");
    const grouped = groupEndpoints(api.endpoints, "path");
    expect(grouped.services.map((s) => s.name)).toEqual(["books", "authors", "orders", "health"]);
  });
});
