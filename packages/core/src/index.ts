/**
 * @specferry/core - the Specferry conversion engine.
 *
 * Framework-free: usable from servers, CLIs, scripts, editor extensions or
 * any other Node.js program.
 */
export { Specferry, normalizeSource, type SpecferryEngineOptions, type AnalyzeInput, type GenerateInput, type LoadedApi } from "./specferry";
export { resolveOptions, DEFAULT_OPTIONS } from "./options";
export { selectEndpoints, computeStatistics } from "./pipeline";
export { createZip, bundleArtifacts } from "./archive";

// Building blocks, re-exported so consumers only need one dependency.
export { createHttpFetcher, type DocumentFetcher, type FetchedDocument, type NetworkPolicy } from "@specferry/openapi";
export { generatePostmanCollection, type PostmanCollection } from "@specferry/generator-postman";
export { generateBrunoCollection, type BrunoCollection, type BrunoFile } from "@specferry/generator-bruno";
export * from "@specferry/shared";
