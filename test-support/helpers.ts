import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { unzipSync } from "fflate";

const require = createRequire(import.meta.url);

export const root = fileURLToPath(new URL("..", import.meta.url));
export const example = (name: string) => `${root}examples/${name}`;
export const readExample = (name: string) => readFileSync(example(name), "utf8");

let validator: ReturnType<Ajv["compile"]> | undefined;
/** Validates a collection against the official Postman v2.1.0 JSON Schema. */
export function validatePostman(collection: unknown): { valid: boolean; errors: string[] } {
  if (!validator) {
    const schema = JSON.parse(readFileSync(`${root}packages/generators/postman/test/fixtures/postman-collection-v2.1.0.schema.json`, "utf8"));
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    validator = ajv.compile(schema);
  }
  const valid = validator(collection) as boolean;
  return { valid, errors: (validator.errors ?? []).map((e) => `${e.instancePath} ${e.message}`) };
}

/** Bruno's official parser for .bru files. */
export const bruno = require(require.resolve("@usebruno/lang", { paths: [`${root}packages/generators/bruno`] })) as {
  bruToJsonV2: (bru: string) => any;
  collectionBruToJson: (bru: string) => any;
  bruToEnvJsonV2: (bru: string) => any;
};

export function unzip(bytes: Uint8Array): Record<string, string> {
  const files = unzipSync(bytes);
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new TextDecoder().decode(v)]));
}
