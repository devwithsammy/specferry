/**
 * Minimal, dependency-free writer for Bruno's `.bru` markup language.
 *
 * Bru files are made of blocks:
 *   - dictionary blocks: `name {\n  key: value\n}`
 *   - text blocks:       `body:json {\n  ...indented text...\n}`
 *   - list blocks:       `vars:secret [\n  a,\n  b\n]`
 * A line containing only `}` at column 0 closes a block, so all block content
 * is indented by two spaces.
 */

export interface BruPair {
  key: string;
  value: string;
  enabled?: boolean;
}

const QUOTABLE = /[:"{}\s]/;

/** Keys may not contain whitespace or `:`; such keys are written quoted. */
export function bruKey(key: string): string {
  if (!key) return '""';
  return QUOTABLE.test(key) || key.startsWith("~") || key.startsWith("@") ? `"${key.replace(/"/g, '\\"')}"` : key;
}

/** Values are single-line: newlines are collapsed so they can never break the block. */
export function bruValue(value: string): string {
  return value.replace(/\r?\n+/g, " ").trim();
}

export function indent(text: string, spaces = 2): string {
  const pad = " ".repeat(spaces);
  return text
    .split(/\r?\n/)
    .map((line) => (line.length ? pad + line : line))
    .join("\n");
}

export function dictBlock(name: string, pairs: BruPair[]): string {
  if (!pairs.length) return `${name} {\n}\n`;
  const lines = pairs.map((p) => `${p.enabled === false ? "~" : ""}${bruKey(p.key)}: ${bruValue(p.value)}`);
  return `${name} {\n${indent(lines.join("\n"))}\n}\n`;
}

export function textBlock(name: string, text: string): string {
  return `${name} {\n${indent(text.replace(/\r\n/g, "\n"))}\n}\n`;
}

export function listBlock(name: string, items: string[]): string {
  return `${name} [\n${items.map((item) => `  ${item}`).join(",\n")}\n]\n`;
}

export function joinBlocks(blocks: Array<string | undefined | false>): string {
  return blocks.filter(Boolean).join("\n");
}
