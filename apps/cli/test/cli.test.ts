import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bruno, example, root, validatePostman } from "../../../test-support/helpers";

const ENTRY = join(root, "apps/cli/src/index.ts");

/** Runs the real CLI entry point (from source) in a child process. */
function cli(args: string[], cwd = mkdtempSync(join(tmpdir(), "specferry-cli-"))): Promise<{ code: number; stdout: string; stderr: string; cwd: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--conditions=source", "--import", "tsx", ENTRY, ...args], {
      cwd: root,
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code: code ?? -1, stdout, stderr, cwd }));
  });
}

const tmp = () => mkdtempSync(join(tmpdir(), "specferry-out-"));

describe("specferry CLI", () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const spec = readFileSync(example("bookstore-openapi3.yaml"), "utf8");
    // Mimics a NestJS app: Swagger UI at /api/docs/, JSON at /api/docs-json.
    server = createServer((req, res) => {
      if (req.url === "/api/docs/") {
        res.setHeader("content-type", "text/html");
        res.end(`<html><body><div id="swagger-ui"></div><script src="./swagger-ui-bundle.js"></script><script src="./swagger-ui-init.js"></script></body></html>`);
      } else if (req.url === "/api/docs/swagger-ui-init.js") {
        res.setHeader("content-type", "application/javascript");
        res.end(`window.onload = function() { let url = window.location.origin; let options = { "customOptions": {} }; }`);
      } else if (req.url === "/api/docs-json") {
        res.setHeader("content-type", "application/yaml");
        res.end(spec);
      } else {
        res.statusCode = 404;
        res.end("Not found");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("prints help with every command", async () => {
    const { code, stdout } = await cli(["--help"]);
    expect(code).toBe(0);
    expect(stdout).toMatch(/convert/);
    expect(stdout).toMatch(/analyze/);
    expect(stdout).toMatch(/discover/);
  });

  it("converts a local file into Postman + Bruno", async () => {
    const out = tmp();
    const { code, stderr } = await cli(["convert", example("bookstore-openapi3.yaml"), "--format", "both", "--output", out]);
    expect(stderr).toMatch(/13 endpoints/);
    expect(code).toBe(0);
    const postman = JSON.parse(readFileSync(join(out, "bookstore-api.postman_collection.json"), "utf8"));
    expect(validatePostman(postman).valid).toBe(true);
    const brunoDir = join(out, "Bookstore API");
    expect(readdirSync(brunoDir).sort()).toEqual(["Authors", "Books", "Default", "Orders", "bruno.json", "collection.bru", "environments"]);
    expect(bruno.bruToJsonV2(readFileSync(join(brunoDir, "Books", "Get a book.bru"), "utf8")).http.url).toBe("{{baseUrl}}/books/:bookId");
  });

  it("converts a Swagger UI page running on localhost (discovers /api/docs-json)", async () => {
    const out = tmp();
    const { code, stdout } = await cli(["convert", `${base}/api/docs/`, "--format", "postman", "--output", out, "--json"]);
    expect(code).toBe(0);
    const summary = JSON.parse(stdout);
    expect(summary.discovery).toMatchObject({ strategy: "common-path", specUrl: `${base}/api/docs-json` });
    expect(summary.statistics.totalEndpoints).toBe(13);
    expect(summary.outputs[0].path).toBe(join(out, "bookstore-api.postman_collection.json"));
  });

  it("refuses localhost in --strict-network mode with exit code 3", async () => {
    const { code, stderr } = await cli(["convert", `${base}/api/docs/`, "--strict-network", "--output", tmp()]);
    expect(code).toBe(3);
    expect(stderr).toMatch(/BLOCKED_ADDRESS/);
  });

  it("analyzes with --json", async () => {
    const { code, stdout } = await cli(["analyze", example("petstore-swagger2.json"), "--json"]);
    expect(code).toBe(0);
    const analysis = JSON.parse(stdout);
    expect(analysis.metadata.title).toBe("Swagger Petstore");
    expect(analysis.api.endpoints).toHaveLength(10);
  });

  it("lists endpoints in human output", async () => {
    const { code, stderr } = await cli(["analyze", example("petstore-swagger2.json"), "--list"]);
    expect(code).toBe(0);
    expect(stderr).toMatch(/GET\s+\/pet\/findByStatus/);
  });

  it("applies filters and writes a Bruno zip", async () => {
    const out = tmp();
    const { code, stdout } = await cli(["convert", example("bookstore-openapi3.yaml"), "-f", "bruno", "--bruno-zip", "--methods", "GET", "-o", out, "--json"]);
    expect(code).toBe(0);
    expect(JSON.parse(stdout).statistics.totalEndpoints).toBe(7);
    expect(existsSync(join(out, "bookstore-api-bruno.zip"))).toBe(true);
  });

  it("refuses to overwrite without --force (exit 6) and overwrites with it", async () => {
    const out = tmp();
    const args = ["convert", example("petstore-swagger2.json"), "-f", "postman", "-o", out];
    expect((await cli(args)).code).toBe(0);
    const second = await cli(args);
    expect(second.code).toBe(6);
    expect(second.stderr).toMatch(/--force/);
    expect((await cli([...args, "--force"])).code).toBe(0);
  });

  it("returns meaningful exit codes", async () => {
    expect((await cli(["convert", example("petstore-swagger2.json"), "--format", "insomnia"])).code).toBe(2);
    expect((await cli(["convert", "./missing.yaml", "-o", tmp()])).code).toBe(3);
    expect((await cli(["convert", example("../package.json"), "-o", tmp()])).code).toBe(4);
    expect((await cli(["convert", example("petstore-swagger2.json"), "--methods", "TRACE", "-o", tmp()])).code).toBe(5);
    expect((await cli(["convert"])).code).toBe(2);
  });

  it("discovers the spec URL", async () => {
    const { code, stdout } = await cli(["discover", `${base}/api/docs/`, "--json"]);
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ specUrl: `${base}/api/docs-json`, title: "Bookstore API" });
  });
});
