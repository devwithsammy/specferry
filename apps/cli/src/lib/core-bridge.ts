import { SPECFERRY_VERSION, isSpecferryError, type ProgressListener, type Specferry } from "@specferry/core";

export { SPECFERRY_VERSION, isSpecferryError };

/** Runs discovery + extraction only (used by `specferry discover`). */
export function loadSpecificationForDiscovery(engine: Specferry, url: string, onProgress: ProgressListener) {
  return engine.load(url.trim(), onProgress);
}
