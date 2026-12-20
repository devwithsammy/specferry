import { describe, expect, it } from "vitest";
import { Specferry, resolveOptions, type ConversionOptions } from "@specferry/core";
import { generatePostmanCollection, type PostmanCollection, type PostmanFolder, type PostmanRequestItem } from "@specferry/generator-postman";
import { example, validatePostman } from "../../../../test-support/helpers";

const specferry = new Specferry();

async function build(name: string, options: ConversionOptions = {}): Promise<PostmanCollection> {
  const loaded = await specferry.load(example(name));
  const analysis = specferry.analyzeLoaded(loaded, options);
  return generatePostmanCollection(analysis.api, resolveOptions(options));
}

function requests(collection: PostmanCollection): PostmanRequestItem[] {
  const out: PostmanRequestItem[] = [];
  const walk = (items: Array<PostmanRequestItem | PostmanFolder>) => {
    for (const item of items) "request" in item ? out.push(item) : walk(item.item);
  };
  walk(collection.item);
  return out;
}

const find = (c: PostmanCollection, name: string) => requests(c).find((r) => r.name === name)!;

describe("Postman generator", () => {
  it.each(["bookstore-openapi3.yaml", "petstore-swagger2.json", "multi-file/openapi.yaml"])("produces a schema-valid v2.1 collection for %s", async (name) => {
    const collection = await build(name);
    const result = validatePostman(collection);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("stays schema-valid with every option toggled", async () => {
    const collection = await build("bookstore-openapi3.yaml", {
      groupBy: "none",
      includeDescriptions: false,
      includeRequestExamples: false,
      includeResponseExamples: false,
      auth: { type: "apiKey", name: "X-Key", in: "query", value: "abc" },
      variables: { tenant: "acme" },
    });
    expect(validatePostman(collection).valid).toBe(true);
    expect(collection.item.every((i) => "request" in i)).toBe(true);
  });

  it("creates one folder per tag with every endpoint", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    expect(collection.item.map((i) => i.name)).toEqual(["Books", "Authors", "Orders", "Default"]);
    expect(requests(collection)).toHaveLength(13);
    expect(collection.info).toMatchObject({ name: "Bookstore API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" });
  });

  it("builds URLs with baseUrl, path variables and query params", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    expect(collection.variable.find((v) => v.key === "baseUrl")!.value).toBe("https://eu.api.bookstore.example/v2");
    const getBook = find(collection, "Get a book");
    expect(getBook.request.url).toMatchObject({ raw: "{{baseUrl}}/books/:bookId", host: ["{{baseUrl}}"], path: ["books", ":bookId"] });
    expect(getBook.request.url.variable).toEqual([{ key: "bookId", value: "42", description: "Identifier of the book." }]);
    const list = find(collection, "List books");
    expect(list.request.url.query!.map((q) => [q.key, q.value, q.disabled ?? false])).toEqual([
      ["page", "1", true],
      ["limit", "20", true],
      ["genre", "fiction", true],
      ["q", "dune", true],
    ]);
    const legacy = find(collection, "Legacy search (deprecated)");
    expect(legacy.request.url.raw).toBe("{{baseUrl}}/books/search?term=string");
  });

  it("maps auth: collection bearer, public noauth, api key override and combined requirements", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    expect(collection.auth).toEqual({ type: "bearer", bearer: [{ key: "token", value: "{{bearerToken}}", type: "string" }] });
    expect(find(collection, "List books").request.auth).toEqual({ type: "noauth" });
    expect(find(collection, "Create a book").request.auth).toBeUndefined();
    expect(find(collection, "List authors").request.auth).toMatchObject({ type: "apikey" });
    const order = find(collection, "Place an order");
    expect(order.request.auth).toBeUndefined();
    expect(order.request.header).toContainEqual({ key: "X-API-Key", value: "{{apiKeyAuth}}" });
    expect(collection.variable.map((v) => v.key)).toEqual(expect.arrayContaining(["bearerToken", "apiKeyAuth"]));
  });

  it("maps OAuth2 and basic auth from Swagger 2.0", async () => {
    const collection = await build("petstore-swagger2.json");
    const add = find(collection, "Add a new pet to the store");
    const auth = add.request.auth ?? collection.auth!;
    expect(auth.type).toBe("oauth2");
    expect(auth.oauth2).toContainEqual({ key: "grant_type", value: "implicit", type: "string" });
    expect(auth.oauth2).toContainEqual({ key: "scope", value: "write:pets read:pets", type: "string" });
    expect(find(collection, "Logs user into the system").request.auth?.type).toBe("basic");
  });

  it("emits raw JSON, urlencoded and formdata bodies", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    const create = find(collection, "Create a book");
    expect(create.request.body).toMatchObject({ mode: "raw", options: { raw: { language: "json" } } });
    expect(JSON.parse(create.request.body!.raw!)).toEqual({ title: "Dune", isbn: "9780441172719", authorId: 7, genre: "fiction", price: 9.99 });
    expect(create.request.header).toContainEqual({ key: "Content-Type", value: "application/json" });
    const cover = find(collection, "Upload a cover image");
    expect(cover.request.body!.formdata).toEqual([
      { key: "file", type: "file", src: [] },
      { key: "caption", value: "First edition cover", type: "text" },
    ]);
    expect(cover.request.header.find((h) => h.key === "Content-Type")).toBeUndefined();

    const pets = await build("petstore-swagger2.json");
    expect(find(pets, "Updates a pet in the store with form data").request.body!.mode).toBe("urlencoded");
  });

  it("adds saved response examples", async () => {
    const collection = await build("bookstore-openapi3.yaml");
    const getBook = find(collection, "Get a book");
    expect(getBook.response[0]).toMatchObject({ code: 200, status: "OK", _postman_previewlanguage: "json" });
    expect(JSON.parse(getBook.response[0]!.body).title).toMatch(/Hitchhiker/);
  });

  it("respects collection overrides", async () => {
    const collection = await build("bookstore-openapi3.yaml", {
      collectionName: "Shop",
      baseUrl: "http://localhost:4004/v2/",
      variables: { baseUrl: "http://override", tenant: "acme" },
    });
    expect(collection.info.name).toBe("Shop");
    expect(collection.variable.find((v) => v.key === "baseUrl")!.value).toBe("http://override");
    expect(collection.variable.find((v) => v.key === "tenant")!.value).toBe("acme");
  });
});
