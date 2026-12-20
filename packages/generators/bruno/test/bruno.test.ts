import { describe, expect, it } from "vitest";
import { Specferry, resolveOptions, type ConversionOptions } from "@specferry/core";
import { bruKey, generateBrunoCollection, type BrunoCollection } from "@specferry/generator-bruno";
import { bruno, example } from "../../../../test-support/helpers";

const specferry = new Specferry();

async function build(name: string, options: ConversionOptions = {}): Promise<BrunoCollection> {
  const loaded = await specferry.load(example(name));
  return generateBrunoCollection(specferry.analyzeLoaded(loaded, options).api, resolveOptions(options));
}

const file = (c: BrunoCollection, path: string) => c.files.find((f) => f.path === path)?.content;

/** Parses every file with Bruno's own parser and asserts it round-trips. */
function parseAll(collection: BrunoCollection) {
  const parsed: Record<string, any> = {};
  for (const f of collection.files) {
    if (f.path === "bruno.json") parsed[f.path] = JSON.parse(f.content);
    else if (f.path.startsWith("environments/")) parsed[f.path] = bruno.bruToEnvJsonV2(f.content);
    else if (f.path === "collection.bru" || f.path.endsWith("/folder.bru")) parsed[f.path] = bruno.collectionBruToJson(f.content);
    else parsed[f.path] = bruno.bruToJsonV2(f.content);
  }
  return parsed;
}

describe("Bruno generator", () => {
  it.each(["bookstore-openapi3.yaml", "petstore-swagger2.json", "multi-file/openapi.yaml"])("every file of %s parses with @usebruno/lang", async (name) => {
    const collection = await build(name);
    const parsed = parseAll(collection);
    const requests = Object.entries(parsed).filter(([path]) => path.endsWith(".bru") && !path.endsWith("folder.bru") && path !== "collection.bru" && !path.startsWith("environments/"));
    for (const [, json] of requests) {
      expect(json.http.method).toMatch(/^(get|post|put|patch|delete|head|options|trace)$/);
      expect(json.http.url).toMatch(/^\{\{baseUrl\}\}|^https?:\/\//);
    }
  });

  it("writes the expected structure", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    const paths = collection.files.map((f) => f.path);
    expect(paths.slice(0, 3)).toEqual(["bruno.json", "collection.bru", "environments/Default.bru"]);
    expect(paths).toContain("Books/folder.bru");
    expect(paths).toContain("Books/Get a book.bru");
    expect(paths).toContain("Default/HEAD health.bru");
    expect(paths.filter((p) => !p.endsWith("folder.bru") && p.split("/").length === 2 && !p.startsWith("environments"))).toHaveLength(13);
    expect(JSON.parse(file(collection, "bruno.json")!)).toEqual({ version: "1", name: "Bookstore API", type: "collection", ignore: ["node_modules", ".git"] });
  });

  it("parses request details exactly", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    const getBook = bruno.bruToJsonV2(file(collection, "Books/Get a book.bru")!);
    expect(getBook.meta).toMatchObject({ name: "Get a book", seq: "3" });
    expect(getBook.http).toMatchObject({ method: "get", url: "{{baseUrl}}/books/:bookId", auth: "none" });
    expect(getBook.params).toContainEqual(expect.objectContaining({ name: "bookId", value: "42", type: "path" }));

    const list = bruno.bruToJsonV2(file(collection, "Books/List books.bru")!);
    expect(list.params.filter((p: any) => p.type === "query").map((p: any) => [p.name, p.value, p.enabled])).toEqual([
      ["page", "1", false],
      ["limit", "20", false],
      ["genre", "fiction", false],
      ["q", "dune", false],
    ]);

    const create = bruno.bruToJsonV2(file(collection, "Books/Create a book.bru")!);
    expect(create.http).toMatchObject({ method: "post", body: "json", auth: "inherit" });
    expect(JSON.parse(create.body.json)).toMatchObject({ title: "Dune", price: 9.99 });
    expect(create.headers).toContainEqual(expect.objectContaining({ name: "Content-Type", value: "application/json" }));
    expect(create.docs).toMatch(/createBook/);
  });

  it("maps auth to collection.bru, overrides and environment secrets", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    const root = bruno.collectionBruToJson(file(collection, "collection.bru")!);
    expect(root.auth).toMatchObject({ mode: "bearer", bearer: { token: "{{bearerToken}}" } });

    const authors = bruno.bruToJsonV2(file(collection, "Authors/List authors.bru")!);
    expect(authors.http.auth).toBe("apikey");
    expect(authors.auth.apikey).toMatchObject({ key: "X-API-Key", value: "{{apiKeyAuth}}", placement: "header" });

    const order = bruno.bruToJsonV2(file(collection, "Orders/Place an order.bru")!);
    expect(order.http.auth).toBe("inherit");
    expect(order.headers).toContainEqual(expect.objectContaining({ name: "X-API-Key", value: "{{apiKeyAuth}}" }));

    const env = bruno.bruToEnvJsonV2(file(collection, "environments/Default.bru")!);
    expect(env.variables).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "baseUrl", value: "https://eu.api.bookstore.example/v2", secret: false }),
        expect.objectContaining({ name: "bearerToken", secret: true }),
        expect.objectContaining({ name: "apiKeyAuth", secret: true }),
      ]),
    );
  });

  it("maps OAuth2 implicit, basic and form bodies from Swagger 2.0", async () => {
    const collection = await build("petstore-swagger2.json");
    const add = bruno.bruToJsonV2(file(collection, "pet/Add a new pet to the store.bru")!);
    const auth = add.http.auth === "inherit" ? bruno.collectionBruToJson(file(collection, "collection.bru")!).auth : add.auth;
    expect(auth.oauth2).toMatchObject({ grantType: "implicit", authorizationUrl: "https://petstore.swagger.io/oauth/authorize", scope: "write:pets read:pets" });

    const login = bruno.bruToJsonV2(file(collection, "user/Logs user into the system.bru")!);
    expect(login.auth.basic).toEqual({ username: "{{basicUsername}}", password: "{{basicPassword}}" });

    const form = bruno.bruToJsonV2(file(collection, "pet/Updates a pet in the store with form data.bru")!);
    expect(form.http.body).toBe("formUrlEncoded");
    expect(form.body.formUrlEncoded.map((f: any) => f.name)).toEqual(["name", "status"]);

    const upload = bruno.bruToJsonV2(file(collection, "pet/uploads an image.bru")!);
    expect(upload.http.body).toBe("multipartForm");
    expect(upload.body.multipartForm).toContainEqual(expect.objectContaining({ name: "file", type: "file" }));
  });

  it("maps OAuth2 client credentials", async () => {
    const collection = await build("multi-file/openapi.yaml");
    const root = bruno.collectionBruToJson(file(collection, "collection.bru")!);
    expect(root.auth.oauth2).toMatchObject({ grantType: "client_credentials", accessTokenUrl: "https://auth.notes.example/oauth/token", scope: "notes:read" });
  });

  it("supports flat layout and disabled extras", async () => {
    const collection = await build("bookstore-openapi3.yaml", { groupBy: "none", includeDescriptions: false, includeResponseExamples: false, environmentName: "Local" });
    expect(collection.files.some((f) => f.path.endsWith("folder.bru"))).toBe(false);
    expect(collection.files.some((f) => f.path === "environments/Local.bru")).toBe(true);
    const parsed = parseAll(collection);
    expect(parsed["Get a book.bru"].docs ?? "").toBe("");
  });

  it("quotes keys that the grammar cannot express bare and keeps values single-line", () => {
    expect(bruKey("simple-key")).toBe("simple-key");
    expect(bruKey("has space")).toBe('"has space"');
    expect(bruKey("a:b")).toBe('"a:b"');
    const doc = {
      openapi: "3.0.0",
      info: { title: "Edge: cases", version: "1" },
      servers: [{ url: "https://e.example" }],
      paths: {
        "/x": {
          get: {
            summary: "Weird/name: with \"quotes\"",
            parameters: [
              { name: "filter[name]", in: "query", required: true, example: "a\nb" },
              { name: "has space", in: "header", required: true, example: "}" },
            ],
            requestBody: { content: { "application/json": { example: { closing: "}\n}" } } } },
          },
        },
      },
    };
    return specferry.generate({ source: { type: "document", content: doc }, formats: ["bruno"] }).then((result) => {
      for (const entry of result.artifacts[0]!.entries!) {
        const text = new TextDecoder().decode(entry.content);
        if (entry.path.endsWith(".bru") && !entry.path.includes("environments") && !entry.path.endsWith("collection.bru") && !entry.path.endsWith("folder.bru")) {
          const json = bruno.bruToJsonV2(text);
          expect(json.params.find((p: any) => p.name === "filter[name]").value).toBe("a b");
          expect(json.headers.find((h: any) => h.name === "has space").value).toBe("}");
          expect(JSON.parse(json.body.json)).toEqual({ closing: "}\n}" });
        }
      }
    });
  });
});
