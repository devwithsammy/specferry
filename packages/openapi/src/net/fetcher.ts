import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { readFile, stat } from "node:fs/promises";
import { Agent, fetch as undiciFetch } from "undici";
import { DEFAULT_LIMITS, ERROR_CODES, SPECFERRY_VERSION, SpecferryError } from "@specferry/shared";
import { blockedAddressReason, isBlockedHostname, isIpLiteral } from "./address-policy";

export interface FetchedDocument {
  /** Final URL after redirects. */
  url: string;
  status: number;
  contentType: string;
  body: string;
}

/** Abstraction over network access so hosts can inject their own transport (or mocks in tests). */
export interface DocumentFetcher {
  fetch(url: string, init?: { accept?: string }): Promise<FetchedDocument>;
}

export interface NetworkPolicy {
  /**
   * Allow requests to loopback, private, link-local and other non-public
   * addresses. Keep `false` for any server that fetches user-supplied URLs.
   * The CLI enables it because it runs on the developer's own machine.
   */
  allowPrivateNetworks?: boolean;
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxRedirects?: number;
  /** Extra request headers (e.g. Authorization for protected docs). */
  headers?: Record<string, string>;
  userAgent?: string;
}

const DEFAULT_ACCEPT = "application/json, application/yaml, application/x-yaml, text/yaml, text/html;q=0.9, */*;q=0.8";

function blockedError(url: string, reason: string): SpecferryError {
  return new SpecferryError(ERROR_CODES.BLOCKED_ADDRESS, `Refusing to fetch ${url}: it resolves to a ${reason}.`, {
    hint: "Private and local network addresses cannot be reached from the hosted service. Run the Specferry CLI on your machine instead: npx specferry convert <url>",
    details: { url, reason },
  });
}

/** Validates scheme, credentials and hostname of a URL before any connection is made. */
export function assertFetchableUrl(rawUrl: string, policy: NetworkPolicy): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SpecferryError(ERROR_CODES.INVALID_URL, `"${rawUrl}" is not a valid URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SpecferryError(ERROR_CODES.UNSUPPORTED_PROTOCOL, `Unsupported protocol "${url.protocol}". Only http and https are allowed.`);
  }
  if (!policy.allowPrivateNetworks) {
    if (url.username || url.password) {
      throw new SpecferryError(ERROR_CODES.INVALID_URL, "URLs containing credentials are not accepted.");
    }
    const host = url.hostname;
    if (isBlockedHostname(host)) throw blockedError(rawUrl, "local or internal hostname");
    if (isIpLiteral(host)) {
      const reason = blockedAddressReason(host);
      if (reason) throw blockedError(rawUrl, reason);
    }
  }
  return url;
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * DNS lookup used for every outgoing connection. Because the socket connects to
 * exactly the address validated here, DNS rebinding between "check" and
 * "connect" is impossible.
 */
export function guardedLookup(hostname: string, options: { all?: boolean; family?: number } | number, callback: LookupCallback): void {
  const opts = typeof options === "number" ? { family: options } : options ?? {};
  dnsLookup(hostname, { all: true, family: opts.family ?? 0 }, (err, addresses) => {
    if (err) return callback(err, opts.all ? [] : "");
    const list = addresses as LookupAddress[];
    for (const entry of list) {
      const reason = blockedAddressReason(entry.address);
      if (reason) {
        const blocked = new Error(`BLOCKED:${reason}`) as NodeJS.ErrnoException;
        blocked.code = "ESPECFERRYBLOCKED";
        return callback(blocked, opts.all ? [] : "");
      }
    }
    if (list.length === 0) {
      const notFound = new Error(`No addresses for ${hostname}`) as NodeJS.ErrnoException;
      notFound.code = "ENOTFOUND";
      return callback(notFound, opts.all ? [] : "");
    }
    if (opts.all) return callback(null, list);
    const first = list[0]!;
    callback(null, first.address, first.family);
  });
}

function findCause(error: unknown): NodeJS.ErrnoException | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth++) {
    const candidate = current as NodeJS.ErrnoException & { cause?: unknown };
    if (candidate.code && typeof candidate.code === "string" && !candidate.code.startsWith("UND_ERR")) return candidate;
    current = candidate.cause;
  }
  return undefined;
}

async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number, url: string): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new SpecferryError(ERROR_CODES.RESPONSE_TOO_LARGE, `Response from ${url} exceeds the ${Math.round(limit / 1024 / 1024)} MB limit.`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Creates an HTTP fetcher with SSRF protection:
 * - http/https only, no embedded credentials;
 * - hostnames and every resolved IP checked against private/reserved ranges;
 * - connections pinned to the validated IP (no DNS rebinding);
 * - redirects followed manually and re-validated hop by hop;
 * - request timeout and response size limit.
 */
export function createHttpFetcher(policy: NetworkPolicy = {}): DocumentFetcher {
  const timeoutMs = policy.timeoutMs ?? DEFAULT_LIMITS.timeoutMs;
  const maxBytes = policy.maxResponseBytes ?? DEFAULT_LIMITS.maxResponseBytes;
  const maxRedirects = policy.maxRedirects ?? DEFAULT_LIMITS.maxRedirects;
  const dispatcher = new Agent({
    connect: policy.allowPrivateNetworks ? { timeout: timeoutMs } : { timeout: timeoutMs, lookup: guardedLookup as never },
    headersTimeout: timeoutMs,
    bodyTimeout: timeoutMs,
  });

  return {
    async fetch(inputUrl, init = {}) {
      let current = assertFetchableUrl(inputUrl, policy).toString();
      const signal = AbortSignal.timeout(timeoutMs);

      for (let hop = 0; hop <= maxRedirects; hop++) {
        let response: Awaited<ReturnType<typeof undiciFetch>>;
        try {
          response = await undiciFetch(current, {
            method: "GET",
            redirect: "manual",
            signal,
            dispatcher,
            headers: {
              accept: init.accept ?? DEFAULT_ACCEPT,
              "user-agent": policy.userAgent ?? `Specferry/${SPECFERRY_VERSION} (+https://github.com/specferry)`,
              ...policy.headers,
            },
          });
        } catch (error) {
          if (error instanceof SpecferryError) throw error;
          if ((error as Error).name === "TimeoutError" || (error as Error).name === "AbortError") {
            throw new SpecferryError(ERROR_CODES.FETCH_TIMEOUT, `Timed out after ${timeoutMs / 1000}s while fetching ${current}.`, { details: { url: current } });
          }
          const cause = findCause(error);
          if (cause?.code === "ESPECFERRYBLOCKED") throw blockedError(current, cause.message.replace(/^BLOCKED:/, ""));
          if (cause?.code === "ENOTFOUND" || cause?.code === "EAI_AGAIN") {
            throw new SpecferryError(ERROR_CODES.DNS_LOOKUP_FAILED, `Could not resolve host ${new URL(current).hostname}.`, { details: { url: current } });
          }
          if (cause?.code === "ECONNREFUSED") {
            throw new SpecferryError(ERROR_CODES.FETCH_FAILED, `Connection refused by ${new URL(current).host}. Is the server running?`, {
              details: { url: current },
            });
          }
          throw new SpecferryError(ERROR_CODES.FETCH_FAILED, `Could not fetch ${current}: ${cause?.message ?? (error as Error).message}`, {
            details: { url: current },
            cause: error,
          });
        }

        if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
          await response.body?.cancel().catch(() => undefined);
          const next = new URL(response.headers.get("location")!, current).toString();
          current = assertFetchableUrl(next, policy).toString();
          continue;
        }

        const declared = Number(response.headers.get("content-length") ?? "0");
        if (declared > maxBytes) {
          await response.body?.cancel().catch(() => undefined);
          throw new SpecferryError(ERROR_CODES.RESPONSE_TOO_LARGE, `Response from ${current} exceeds the ${Math.round(maxBytes / 1024 / 1024)} MB limit.`);
        }
        const bytes = await readLimited(response.body as ReadableStream<Uint8Array> | null, maxBytes, current);
        return {
          url: current,
          status: response.status,
          contentType: (response.headers.get("content-type") ?? "").toLowerCase(),
          body: new TextDecoder("utf-8").decode(bytes),
        };
      }
      throw new SpecferryError(ERROR_CODES.TOO_MANY_REDIRECTS, `Too many redirects while fetching ${inputUrl}.`);
    },
  };
}

/** Reads a local specification file with a size limit. */
export async function readSpecFile(path: string, maxBytes: number = DEFAULT_LIMITS.maxResponseBytes): Promise<string> {
  let info;
  try {
    info = await stat(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") {
      throw new SpecferryError(ERROR_CODES.FILE_ACCESS_DENIED, `Permission denied reading ${path}.`);
    }
    throw new SpecferryError(ERROR_CODES.FILE_NOT_FOUND, `File not found: ${path}`);
  }
  if (!info.isFile()) throw new SpecferryError(ERROR_CODES.FILE_NOT_FOUND, `${path} is not a file.`);
  if (info.size > maxBytes) {
    throw new SpecferryError(ERROR_CODES.RESPONSE_TOO_LARGE, `${path} exceeds the ${Math.round(maxBytes / 1024 / 1024)} MB limit.`);
  }
  return readFile(path, "utf8");
}
