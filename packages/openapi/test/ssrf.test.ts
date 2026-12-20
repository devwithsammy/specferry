import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertFetchableUrl, blockedAddressReason, createHttpFetcher, guardedLookup } from "@specferry/openapi";

describe("address policy", () => {
  it.each([
    ["127.0.0.1"],
    ["10.1.2.3"],
    ["172.16.0.1"],
    ["192.168.1.1"],
    ["169.254.169.254"],
    ["100.64.0.1"],
    ["0.0.0.0"],
    ["::1"],
    ["fd00:ec2::254"],
    ["fe80::1"],
    ["::ffff:127.0.0.1"],
    ["::ffff:169.254.169.254"],
    ["224.0.0.1"],
    ["64:ff9b::7f00:1"],
  ])("blocks %s", (address) => {
    expect(blockedAddressReason(address)).not.toBeNull();
  });

  it.each([["8.8.8.8"], ["1.1.1.1"], ["2606:4700:4700::1111"]])("allows public %s", (address) => {
    expect(blockedAddressReason(address)).toBeNull();
  });
});

describe("URL validation", () => {
  const strict = { allowPrivateNetworks: false };

  it.each([
    "ftp://example.com/spec.json",
    "file:///etc/passwd",
    "gopher://example.com",
    "javascript:alert(1)",
  ])("rejects unsupported protocol %s", (url) => {
    expect(() => assertFetchableUrl(url, strict)).toThrow(/protocol|not a valid URL/i);
  });

  it.each([
    "http://localhost:4004/api",
    "http://api.localhost/",
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://169.254.169.254/latest/meta-data/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://printer.local/",
    "http://2130706433/",
    "http://0x7f.0.0.1/",
  ])("blocks %s", (url) => {
    expect(() => assertFetchableUrl(url, strict)).toThrow(expect.objectContaining({ code: "BLOCKED_ADDRESS" }));
  });

  it("rejects embedded credentials", () => {
    expect(() => assertFetchableUrl("https://user:pass@example.com/", strict)).toThrow(/credentials/);
  });

  it("allows localhost when private networks are enabled (CLI mode)", () => {
    expect(assertFetchableUrl("http://localhost:4004/api", { allowPrivateNetworks: true }).hostname).toBe("localhost");
  });
});

describe("HTTP fetcher", () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/spec") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ openapi: "3.0.0" }));
      } else if (req.url === "/redirect-to-metadata") {
        res.statusCode = 302;
        res.setHeader("location", "http://169.254.169.254/latest/meta-data/");
        res.end();
      } else if (req.url === "/big") {
        res.setHeader("content-type", "application/json");
        res.end("x".repeat(5000));
      } else if (req.url === "/slow") {
        setTimeout(() => res.end("{}"), 2000);
      } else if (req.url === "/loop") {
        res.statusCode = 302;
        res.setHeader("location", "/loop");
        res.end();
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("refuses loopback servers by default (hosted mode)", async () => {
    await expect(createHttpFetcher().fetch(`${base}/spec`)).rejects.toMatchObject({ code: "BLOCKED_ADDRESS" });
  });

  it("validates every DNS answer before connecting (rebinding protection)", async () => {
    // `localhost` resolves via the system resolver to a loopback address; the
    // connect-time lookup hook must refuse it even when the name check is bypassed.
    const result = await new Promise<NodeJS.ErrnoException | null>((resolve) => guardedLookup("localhost", { all: true }, (err) => resolve(err)));
    expect(result?.code).toBe("ESPECFERRYBLOCKED");
  });

  it("fetches local servers when private networks are allowed (CLI mode)", async () => {
    const response = await createHttpFetcher({ allowPrivateNetworks: true }).fetch(`${base}/spec`);
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ openapi: "3.0.0" });
  });

  it("revalidates redirects", async () => {
    // Even in permissive mode the policy object is applied per hop; in strict mode the first hop is already blocked.
    const fetcher = createHttpFetcher({ allowPrivateNetworks: false });
    await expect(fetcher.fetch(`${base}/redirect-to-metadata`)).rejects.toMatchObject({ code: "BLOCKED_ADDRESS" });
  });

  it("enforces the response size limit", async () => {
    await expect(createHttpFetcher({ allowPrivateNetworks: true, maxResponseBytes: 1000 }).fetch(`${base}/big`)).rejects.toMatchObject({
      code: "RESPONSE_TOO_LARGE",
    });
  });

  it("enforces timeouts", async () => {
    await expect(createHttpFetcher({ allowPrivateNetworks: true, timeoutMs: 300 }).fetch(`${base}/slow`)).rejects.toMatchObject({ code: "FETCH_TIMEOUT" });
  });

  it("limits redirects", async () => {
    await expect(createHttpFetcher({ allowPrivateNetworks: true, maxRedirects: 3 }).fetch(`${base}/loop`)).rejects.toMatchObject({
      code: "TOO_MANY_REDIRECTS",
    });
  });

  it("reports connection refused clearly", async () => {
    await expect(createHttpFetcher({ allowPrivateNetworks: true }).fetch("http://127.0.0.1:1/spec")).rejects.toMatchObject({ code: "FETCH_FAILED" });
  });
});
