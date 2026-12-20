# Architecture

## Principle: one engine, many hosts

All conversion logic lives in framework-free TypeScript packages under `packages/`. The three applications are hosts:

- `apps/cli` imports `@specferry/core` and runs it locally (private networks allowed).
- `apps/api` imports `@specferry/core` and runs it with an SSRF-safe network policy and file access disabled.
- `apps/web` contains **no** conversion code. It calls the API over HTTP and imports only types and Zod schemas from `@specferry/shared`.

None of the engine packages depend on Express, Next.js, React or Commander.

## Package graph

```
@specferry/shared   ← types, Zod schemas, SpecferryError, auth planner, request helpers (no Node APIs)
   ▲
@specferry/openapi  ← net (SSRF-safe fetcher), discovery, parse, refs, extract, grouping, sampling
   ▲
@specferry/generator-postman   @specferry/generator-bruno   ← depend on @specferry/shared only
   ▲                              ▲
@specferry/core ─────────────────────┘  ← Specferry class: load → select → generate → package (ZIP)
```

The generators only ever see Specferry's normalised `ApiDefinition`, never a raw spec. A new output format (Insomnia, HTTPie, Hoppscotch…) is a new package that maps `ApiDefinition` to files. Nothing upstream has to change.

## Pipeline

| Stage | Where | Notes |
| --- | --- | --- |
| `discovering` | `openapi/discovery.ts`, `openapi/load.ts` | URL → direct spec, Swagger UI/Redoc config (`url`, `urls` + `primaryName`, `configUrl`, inline `swaggerDoc`/`spec`), then a bounded list of conventional paths (`/api-json`, `/v3/api-docs`, `/openapi.json`, …). Pages are read as text and never executed. |
| `parsing` | `openapi/parse.ts`, `openapi/refs.ts` | JSON/YAML (alias expansion bounded). External `$ref`s are preloaded through the same guarded fetcher; `file:` refs only from file roots. |
| `extracting` | `openapi/extract.ts` | Swagger 2.0 and OpenAPI 3.0/3.1 normalised into `EndpointDefinition`s. Path-level parameter inheritance, operation-level security overrides, `body`/`formData` → request bodies, examples (spec first, then synthesised from schema), circular schema stubs. Incomplete operations are kept and reported as warnings, never skipped silently. |
| `organizing` | `core/pipeline.ts`, `openapi/grouping.ts` | Group by tag / path / none, then apply method, service, endpoint and deprecation filters. |
| `generating` | generators + `core/archive.ts` | Postman JSON, Bruno file tree (zipped with `fflate`), optional split per service and bundle. |

Each stage emits `ProgressEvent`s through `onProgress`. The CLI renders them as spinners, and the API streams them to the browser as NDJSON, so the web app's progress list reflects what the engine is actually doing.

## Authentication mapping

`@specferry/shared/auth-plan.ts` turns security schemes and requirements into format-agnostic descriptors:

- The first representable scheme in the global requirement becomes the **collection** auth.
- Requests that use it **inherit**, requests with different security **override**, and `security: []` becomes **no auth**.
- Additional API keys in an AND-requirement become extra headers or query params.
- Secrets are always variables (`{{bearerToken}}`, `{{apiKeyAuth}}`…), declared as Postman collection variables and as Bruno `vars:secret`.
- Supported: bearer, basic, digest, API key (header/query/cookie), OAuth 2.0 (all four flows), OpenID Connect (as a bearer token).

## Localhost and SSRF

A hosted service can't reach a developer's `localhost`, and it must not be allowed to reach internal addresses on its own network. Specferry handles both with two execution paths:

- **Remote mode (API):** `allowPrivateNetworks: false`. Hostname blocklist, IP-literal checks, DNS validation inside the socket's `lookup` hook (no rebinding window), manual redirects re-validated per hop, http/https only, no URL credentials, timeouts, and a byte cap on streamed bodies.
- **Local mode (CLI):** same engine, `allowPrivateNetworks: true`. The web app spots localhost and private URLs before sending them and shows the matching `npx specferry` command. The API returns `BLOCKED_ADDRESS` with the same hint if one slips through, for example a public hostname that resolves to a private IP.

## Why there's no database

The brief allows MongoDB "only where persistence is needed". The MVP needs none: conversions are pure functions of their input, and the analyze → select → generate flow is covered by a bounded in-memory TTL cache (`AnalysisCacheRepository`). If accounts or saved collections are added later, they belong in a new repository behind the same service layer, with no engine changes.

## API layering

```
routes/index.ts            route table, per-route rate limits, Zod validation (schemas from @specferry/shared)
controllers/*.controller   HTTP concerns: NDJSON streaming, binary downloads, headers
services/conversion.service orchestration and caching; calls @specferry/core only
repositories/analysis-cache in-memory LRU + TTL
middleware/                validation, error mapping (SpecferryError code → HTTP status)
```

## Extending

- **New output format:** add `packages/generators/<name>`, export `generate<Name>Collection(api, options)`, register it in `core/specferry.ts#render`, and add the format to `OUTPUT_FORMATS` in shared.
- **New host (for example a VS Code extension):** depend on `@specferry/core`, construct `new Specferry({ network: { allowPrivateNetworks: true } })`, call `generate`, and write `artifact.content` or `artifact.entries` to disk.
