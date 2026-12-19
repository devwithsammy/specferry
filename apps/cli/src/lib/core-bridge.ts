import { SPECLY_VERSION, isSpeclyError, type ProgressListener, type Specly } from "@specly/core";

export { SPECLY_VERSION, isSpeclyError };

/** Runs discovery + extraction only (used by `specly discover`). */
export function loadSpecificationForDiscovery(engine: Specly, url: string, onProgress: ProgressListener) {
  return engine.load(url.trim(), onProgress);
}
