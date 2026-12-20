import { fileURLToPath } from "node:url";
import { DEFAULT_LIMITS, ERROR_CODES, SpecferryError, type ConversionWarning } from "@specferry/shared";
import type { DocumentFetcher } from "./net/fetcher";
import { readSpecFile } from "./net/fetcher";
import { isRecord, parseText } from "./parse";

export interface RefResolverOptions {
  /** Used to load external `http(s)` references. Omit to disable remote refs. */
  fetcher?: DocumentFetcher;
  /** Allow `file:` references. Only honoured when the root document itself is a local file. */
  allowFiles?: boolean;
  maxDocuments?: number;
}

interface Located {
  value: unknown;
  /** URI of the document the value lives in (base for nested relative refs). */
  base: string;
}

const ROOT_PLACEHOLDER = "specferry:root";

function decodePointerSegment(segment: string): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // keep raw segment
  }
  return decoded.replace(/~1/g, "/").replace(/~0/g, "~");
}

function splitRef(ref: string, base: string): { doc: string; pointer: string } | undefined {
  const hashIndex = ref.indexOf("#");
  const docPart = hashIndex === -1 ? ref : ref.slice(0, hashIndex);
  const pointer = hashIndex === -1 ? "" : ref.slice(hashIndex + 1);
  if (!docPart) return { doc: base, pointer };
  try {
    return { doc: new URL(docPart, base).toString(), pointer };
  } catch {
    return undefined;
  }
}

/** Last pointer segment, used to name circular references (e.g. `User`). */
export function refName(ref: string): string {
  const pointer = ref.split("#")[1] ?? ref;
  const last = pointer.split("/").filter(Boolean).pop();
  return last ? decodePointerSegment(last) : ref;
}

/**
 * Resolves internal and external JSON references.
 *
 * External documents are loaded up-front (`preload`) through the injected
 * fetcher, so they inherit its SSRF protection. After preloading, resolution
 * is synchronous. Dereferenced values are memoised per absolute reference and
 * cycles are replaced with an `x-circular-ref` stub, which keeps output finite
 * for recursive schemas (trees, linked lists, ...).
 */
export class RefResolver {
  readonly rootUri: string;
  readonly warnings: ConversionWarning[] = [];
  private readonly documents = new Map<string, unknown>();
  private readonly memo = new Map<string, unknown>();
  private readonly stack = new Set<string>();
  private readonly warned = new Set<string>();

  constructor(
    root: Record<string, unknown>,
    rootUri: string | undefined,
    private readonly options: RefResolverOptions = {},
  ) {
    this.rootUri = rootUri ?? ROOT_PLACEHOLDER;
    this.documents.set(this.rootUri, root);
  }

  get root(): Record<string, unknown> {
    return this.documents.get(this.rootUri) as Record<string, unknown>;
  }

  get externalDocumentCount(): number {
    return this.documents.size - 1;
  }

  /** Loads every external document referenced (transitively) from the root. */
  async preload(): Promise<void> {
    const queue: Array<{ value: unknown; base: string }> = [{ value: this.root, base: this.rootUri }];
    const max = this.options.maxDocuments ?? DEFAULT_LIMITS.maxExternalDocuments;

    while (queue.length) {
      const { value, base } = queue.shift()!;
      for (const ref of collectRefs(value)) {
        const target = splitRef(ref, base);
        if (!target || this.documents.has(target.doc) || target.doc === base) continue;
        if (this.documents.size > max) {
          throw new SpecferryError(ERROR_CODES.REF_RESOLUTION_FAILED, `The specification references more than ${max} external documents.`);
        }
        const loaded = await this.loadExternal(target.doc, ref);
        if (loaded === undefined) continue;
        this.documents.set(target.doc, loaded);
        queue.push({ value: loaded, base: target.doc });
      }
    }
  }

  private async loadExternal(uri: string, ref: string): Promise<unknown> {
    const protocol = uri.split(":")[0];
    try {
      if (protocol === "http" || protocol === "https") {
        if (!this.options.fetcher) return this.unresolved(ref, "remote references are disabled");
        const response = await this.options.fetcher.fetch(uri, { accept: "application/json, application/yaml, */*;q=0.5" });
        if (response.status >= 400) return this.unresolved(ref, `HTTP ${response.status}`);
        return parseText(response.body, response.contentType).value;
      }
      if (protocol === "file") {
        if (!this.options.allowFiles || !this.rootUri.startsWith("file:")) {
          return this.unresolved(ref, "local file references are not allowed for this source");
        }
        return parseText(await readSpecFile(fileURLToPath(uri)), uri).value;
      }
      return this.unresolved(ref, `unsupported reference location "${uri}"`);
    } catch (error) {
      if (error instanceof SpecferryError && error.code === ERROR_CODES.BLOCKED_ADDRESS) throw error;
      return this.unresolved(ref, (error as Error).message);
    }
  }

  private unresolved(ref: string, reason: string, pointer?: string): undefined {
    const key = `${ref}|${reason}`;
    if (!this.warned.has(key)) {
      this.warned.add(key);
      this.warnings.push({ code: "UNRESOLVED_REF", message: `Could not resolve $ref "${ref}": ${reason}.`, pointer });
    }
    return undefined;
  }

  /** Follows a `$ref` chain and returns the target value with the document it lives in. */
  locate(ref: string, base: string): (Located & { key: string }) | undefined {
    const target = splitRef(ref, base);
    if (!target) return this.unresolved(ref, "invalid reference");
    const doc = this.documents.get(target.doc);
    if (doc === undefined) return this.unresolved(ref, "document not loaded");
    let value: unknown = doc;
    for (const raw of target.pointer.split("/").slice(1)) {
      const segment = decodePointerSegment(raw);
      if (Array.isArray(value)) value = value[Number(segment)];
      else if (isRecord(value)) value = value[segment];
      else value = undefined;
      if (value === undefined) return this.unresolved(ref, "target not found");
    }
    return { value, base: target.doc, key: `${target.doc}#${target.pointer}` };
  }

  /** Returns a deep copy of `node` with every `$ref` replaced by its target. */
  deref<T = unknown>(node: T, base: string = this.rootUri, depth = 0): T {
    if (Array.isArray(node)) return node.map((item) => this.deref(item, base, depth + 1)) as T;
    if (!isRecord(node)) return node;
    if (depth > 200) return {} as T;

    if (typeof node.$ref === "string") {
      const ref = node.$ref;
      const located = this.locate(ref, base);
      const { $ref: _ignored, ...siblings } = node;
      if (!located) return { "x-unresolved-ref": ref, ...siblings } as T;

      let resolved: unknown;
      if (this.stack.has(located.key)) {
        const name = refName(ref);
        if (!this.warned.has(`circular:${located.key}`)) {
          this.warned.add(`circular:${located.key}`);
          this.warnings.push({ code: "CIRCULAR_REF", message: `Circular reference to "${name}" was truncated in examples.`, pointer: ref });
        }
        resolved = { type: "object", "x-circular-ref": name, description: `Circular reference to ${name}` };
      } else if (this.memo.has(located.key)) {
        resolved = this.memo.get(located.key);
      } else {
        this.stack.add(located.key);
        resolved = this.deref(located.value, located.base, depth + 1);
        this.stack.delete(located.key);
        this.memo.set(located.key, resolved);
      }
      if (Object.keys(siblings).length && isRecord(resolved)) {
        return { ...resolved, ...(this.deref(siblings, base, depth + 1) as Record<string, unknown>) } as T;
      }
      return resolved as T;
    }

    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      // `examples` / `example` values are data, never dereferenced as schemas,
      // but OpenAPI Example Objects may themselves be $refs, so keep resolving.
      out[key] = this.deref(value, base, depth + 1);
    }
    return out as T;
  }
}

/** Collects every `$ref` string under a value (does not follow them). */
export function collectRefs(value: unknown, out: Set<string> = new Set(), depth = 0): Set<string> {
  if (depth > 500) return out;
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, out, depth + 1);
  } else if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (key === "$ref" && typeof child === "string") out.add(child);
      else collectRefs(child, out, depth + 1);
    }
  }
  return out;
}
