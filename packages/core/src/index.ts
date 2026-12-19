/**
 * @specly/core - the Specly conversion engine.
 *
 * Framework-free: usable from servers, CLIs, scripts, editor extensions or
 * any other Node.js program.
 */
export { Specly, normalizeSource, type SpeclyEngineOptions, type AnalyzeInput, type GenerateInput, type LoadedApi } from "./specly";
export { resolveOptions, DEFAULT_OPTIONS } from "./options";
export { selectEndpoints, computeStatistics } from "./pipeline";
export { createZip, bundleArtifacts } from "./archive";

// Building blocks, re-exported so consumers only need one dependency.
export { createHttpFetcher, type DocumentFetcher, type FetchedDocument, type NetworkPolicy } from "@specly/openapi";
export { generatePostmanCollection, type PostmanCollection } from "@specly/generator-postman";
export { generateBrunoCollection, type BrunoCollection, type BrunoFile } from "@specly/generator-bruno";
export * from "@specly/shared";
