import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { CollectionArtifact } from "@specferry/core";
import { CliError, EXIT } from "./exit-codes";

export interface WrittenOutput {
  format: CollectionArtifact["format"];
  /** Absolute path of the file or folder that was written. */
  path: string;
  kind: "file" | "folder";
  bytes: number;
  files: number;
}

export interface WriteOptions {
  outputDir: string;
  /** Write Bruno collections as a ZIP instead of an importable folder. */
  brunoZip: boolean;
  force: boolean;
}

/** Joins a relative archive path under `base`, refusing anything that escapes it. */
function safeJoin(base: string, entryPath: string): string {
  const target = resolve(base, ...entryPath.split("/"));
  if (target !== base && !target.startsWith(base + sep)) {
    throw new CliError(`Refusing to write outside the output directory: ${entryPath}`, EXIT.OUTPUT);
  }
  return target;
}

async function writeChecked(path: string, content: Uint8Array) {
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  } catch (error) {
    throw new CliError(`Could not write ${path}: ${(error as Error).message}`, EXIT.OUTPUT);
  }
}

function ensureWritable(path: string, force: boolean) {
  if (!force && existsSync(path)) {
    throw new CliError(`${path} already exists.`, EXIT.OUTPUT, "Use --force to overwrite, or choose another --output directory.");
  }
}

/** Writes generated artifacts to disk and returns what was written. */
export async function writeArtifacts(artifacts: CollectionArtifact[], options: WriteOptions): Promise<WrittenOutput[]> {
  const outputDir = resolve(options.outputDir);
  const written: WrittenOutput[] = [];

  // Validate every target first so a conflict never leaves a half-written output.
  for (const artifact of artifacts) {
    if (artifact.format === "bruno" && !options.brunoZip && artifact.entries) {
      for (const root of new Set(artifact.entries.map((e) => e.path.split("/")[0]!))) ensureWritable(safeJoin(outputDir, root), options.force);
    } else {
      ensureWritable(safeJoin(outputDir, artifact.filename), options.force);
    }
  }

  for (const artifact of artifacts) {
    if (artifact.format === "bruno" && !options.brunoZip && artifact.entries) {
      const roots = new Map<string, { bytes: number; files: number }>();
      for (const entry of artifact.entries) {
        await writeChecked(safeJoin(outputDir, entry.path), entry.content);
        const root = entry.path.split("/")[0]!;
        const stats = roots.get(root) ?? { bytes: 0, files: 0 };
        stats.bytes += entry.content.byteLength;
        stats.files += 1;
        roots.set(root, stats);
      }
      for (const [root, stats] of roots) written.push({ format: "bruno", path: join(outputDir, root), kind: "folder", ...stats });
    } else {
      const path = safeJoin(outputDir, artifact.filename);
      await writeChecked(path, artifact.content);
      written.push({ format: artifact.format, path, kind: "file", bytes: artifact.size, files: 1 });
    }
  }
  return written;
}

export function displayPath(path: string): string {
  const rel = relative(process.cwd(), path);
  return rel && !rel.startsWith("..") ? `.${sep}${rel}` : path;
}
