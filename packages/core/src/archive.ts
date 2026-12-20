import { zipSync, type Zippable } from "fflate";
import { MIME_TYPES, slugify, type CollectionArtifact } from "@specferry/shared";

const encoder = new TextEncoder();
// Fixed timestamp keeps archives byte-for-byte reproducible.
const MTIME = new Date("2025-01-01T00:00:00Z");

export function toBytes(content: string | Uint8Array): Uint8Array {
  return typeof content === "string" ? encoder.encode(content) : content;
}

/** Creates a ZIP archive from `path → content` entries. */
export function createZip(entries: Array<{ path: string; content: string | Uint8Array }>): Uint8Array {
  const tree: Zippable = {};
  for (const entry of entries) tree[entry.path] = [toBytes(entry.content), { mtime: MTIME }];
  return zipSync(tree, { level: 6 });
}

/**
 * Bundles several artifacts into one ZIP (e.g. a Postman collection plus a
 * Bruno archive, or one collection per service). Archives are expanded so the
 * bundle contains plain files.
 */
export function bundleArtifacts(artifacts: CollectionArtifact[], name: string): CollectionArtifact {
  const entries: Array<{ path: string; content: Uint8Array }> = [];
  for (const artifact of artifacts) {
    if (artifact.entries?.length) {
      for (const entry of artifact.entries) entries.push({ path: `${artifact.format}/${entry.path}`, content: entry.content });
    } else {
      entries.push({ path: `${artifact.format}/${artifact.filename}`, content: artifact.content });
    }
  }
  const content = createZip(entries);
  return {
    format: artifacts[0]?.format ?? "postman",
    filename: `${slugify(name, "collection")}-specferry.zip`,
    mimeType: MIME_TYPES.zip,
    content,
    size: content.byteLength,
    entries,
  };
}
