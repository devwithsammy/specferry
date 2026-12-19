# @specly/core

The Specly conversion engine: Swagger 2.0 / OpenAPI 3.x in, Postman v2.1 and Bruno collections out. It is framework-free, so it works in servers, CLIs, scripts, build steps and editor extensions.

```bash
pnpm add @specly/core
```

## Quick start

```ts
import { writeFile } from "node:fs/promises";
import { Specly } from "@specly/core";

const result = await Specly.convert({
  source: "https://api.example.com/openapi.json",
  formats: ["postman", "bruno"],
});

for (const artifact of result.artifacts) {
  await writeFile(artifact.filename, artifact.content); // Uint8Array
}
```

## `new Specly(engineOptions?)`

| Option | Default | Description |
| --- | --- | --- |
| `network.allowPrivateNetworks` | `false` | Allow loopback/private/link-local addresses. Keep `false` on servers. Set `true` for tools that run on a developer's machine. |
| `network.timeoutMs` | `15000` | Per-request timeout |
| `network.maxResponseBytes` | `15 MB` | Maximum document size |
| `network.maxRedirects` | `5` | Redirects are followed manually and re-validated |
| `network.headers` | none | Extra headers, for example to read protected docs |
| `fetcher` | SSRF-safe undici fetcher | Custom `DocumentFetcher` (`fetch(url) → { url, status, contentType, body }`) |
| `allowFileSources` | `true` | Allow `{ type: "file" }` sources and `file:` refs. Disable on servers. |
| `resolveExternalRefs` | `true` | Resolve remote/file `$ref`s |

## Sources

```ts
specly.generate({ source: "https://api.example.com/docs/" });          // URL: spec, Swagger UI or Redoc page
specly.generate({ source: "./openapi.yaml" });                         // string path → file source
specly.generate({ source: { type: "url", url: "http://localhost:4004/api/docs/" } });
specly.generate({ source: { type: "file", path: "./openapi.json" } });
specly.generate({ source: { type: "document", content: openApiObjectOrText, baseUrl?: "https://…" } });
```

## Methods

### `analyze({ source, options?, onProgress? }) → Promise<AnalysisResult>`

Discovers, parses and extracts the spec, then applies options (grouping and filters) without generating files.

```ts
const analysis = await specly.analyze({ source: "./openapi.yaml" });
analysis.metadata;    // { title, version, description, specVersion, rawSpecVersion, sourceUrl, ... }
analysis.statistics;  // { totalEndpoints, totalServices, deprecatedEndpoints, methods, excludedEndpoints, securitySchemes }
analysis.api;         // ApiDefinition: servers, securitySchemes, services, endpoints (fully normalised)
analysis.discovery;   // { specUrl?, filePath?, strategy, candidates, format }
analysis.warnings;    // ConversionWarning[]: unresolved refs, cycles, unsupported auth, ...
```

### `generate({ source, formats?, options?, onProgress? }) → Promise<ConversionResult>`

```ts
const result = await specly.generate({
  source: "http://localhost:4004/api/docs/",
  formats: ["postman", "bruno"],              // default: both
  options: { collectionName: "My API", groupBy: "tag", includeDeprecated: true },
});
result.artifacts; // CollectionArtifact[]: { format, filename, mimeType, content: Uint8Array, size, entries? }
```

The Bruno artifact is a ZIP. Its `entries` list the contained files, so hosts can write an importable folder instead of the archive.

### `load(source, onProgress?)`, `analyzeLoaded(loaded, options)`, `generateLoaded(loaded, formats, options)`

Split the pipeline so a host can load once and generate many times. The API uses this for its cache.

### Helpers

- `bundleArtifacts(artifacts, name)` puts several artifacts into one ZIP (`postman/…`, `bruno/…`).
- `createZip(entries)`, `normalizeSource(input)`, `resolveOptions(options)`.
- `generatePostmanCollection(api, options)` and `generateBrunoCollection(api, options)` run the generators directly.
- Everything from `@specly/shared` (types, Zod schemas, `SpeclyError`, `ERROR_CODES`).

## Conversion options

| Option | Default | Description |
| --- | --- | --- |
| `collectionName` | API title | |
| `collectionDescription` | API description | |
| `groupBy` | `"tag"` | `"tag"`, `"path"` or `"none"` (flat) |
| `splitByService` | `false` | One collection per service |
| `includeDeprecated` | `true` | |
| `includeRequestExamples` | `true` | Synthesise example values from schemas; spec-provided examples are always used |
| `includeResponseExamples` | `true` | Postman saved responses, plus a responses section in Bruno docs |
| `includeDescriptions` | `true` | |
| `baseUrl` | first server | Value of the `baseUrl` variable |
| `variables` | `{}` | Extra collection/environment variables |
| `auth` | `{ type: "inherit" }` | `inherit` (from the spec), `none`, `bearer`, `basic`, or `apiKey` (`name`, `in`, `value`) |
| `methods` | all | e.g. `["GET", "POST"]` |
| `services` | all | Service names or slugs |
| `endpointIds` | all | e.g. `["get /users/{id}"]` (`EndpointDefinition.id`) |
| `environmentName` | `"Default"` | Bruno environment file name |

## Progress

```ts
await specly.generate({
  source,
  onProgress: (e) => console.log(e.stage, e.status, e.message),
});
// discovering → parsing → extracting → organizing → generating
```

## Errors

Every failure is a `SpeclyError` with a stable `code` (and usually a `hint`):

`INVALID_SOURCE`, `INVALID_URL`, `UNSUPPORTED_PROTOCOL`, `BLOCKED_ADDRESS`, `DNS_LOOKUP_FAILED`, `FETCH_FAILED`, `FETCH_TIMEOUT`, `HTTP_ERROR`, `RESPONSE_TOO_LARGE`, `TOO_MANY_REDIRECTS`, `FILE_NOT_FOUND`, `FILE_ACCESS_DENIED`, `DISCOVERY_FAILED`, `PARSE_ERROR`, `INVALID_SPECIFICATION`, `UNSUPPORTED_VERSION`, `REF_RESOLUTION_FAILED`, `NO_ENDPOINTS`, `INVALID_OPTIONS`, `GENERATION_FAILED`.

```ts
import { isSpeclyError } from "@specly/core";
try { await specly.generate({ source }); }
catch (e) { if (isSpeclyError(e)) console.error(e.code, e.message, e.hint); }
```

## Using it from other tools

```ts
// VS Code extension, build script, or any tool on the developer's machine:
const specly = new Specly({ network: { allowPrivateNetworks: true } });

// Multi-tenant server:
const specly = new Specly({ network: { allowPrivateNetworks: false }, allowFileSources: false });
```
