# Specferry

**From API specs to ready-to-use collections.**

Specferry converts Swagger 2.0 and OpenAPI 3.x documentation into complete, importable **Postman (v2.1)** and **Bruno** collections. You can feed it a raw JSON/YAML spec, a Swagger UI or Redoc page, a local file, or a pasted document.

There are three ways to use it, and all three run the same engine:

| Surface | Where | Use it when |
| --- | --- | --- |
| **Web app** | `apps/web` (Next.js) | You have a public docs URL or a spec file and want a download in the browser |
| **CLI** | `apps/cli` (`npx specferry`) | Your API runs on **localhost** or a private network, or you're in CI |
| **REST API** | `apps/api` (Express) | Another app or integration needs conversions over HTTP |
| **Library** | `packages/core` (`@specferry/core`) | You want conversions inside your own Node.js program |

```
                 ┌──────────────┐   HTTP    ┌──────────────┐
  Browser ─────▶ │  apps/web    │ ────────▶ │  apps/api    │──┐
                 └──────────────┘           └──────────────┘  │
                                                              ▼
  Terminal ────▶ ┌──────────────┐  import   ┌──────────────────────────┐
                 │  apps/cli    │ ────────▶ │  @specferry/core (engine)   │
                 └──────────────┘           │   ├─ @specferry/openapi     │
  Your code ─────────────────────── import ▶│   ├─ generator-postman   │
                                            │   └─ generator-bruno     │
                                            └──────────────────────────┘
```

## Quick start

Requirements: Node.js ≥ 20.11 and pnpm ≥ 9 (`corepack enable`).

```bash
pnpm install
pnpm build:packages            # build the engine packages once
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm dev                       # API on :4000, web app on :3000
```

Open http://localhost:3000, paste a spec URL (for example `https://petstore3.swagger.io/api/v3/openapi.json`) or use the **Paste** / **Upload** tabs with a file from `examples/`.

### Convert a local API with the CLI

```bash
pnpm --filter specferry build
node apps/cli/bin/specferry.js convert http://localhost:4004/api/docs/ --format both
# once published: npx specferry convert http://localhost:4004/api/docs/ --format both
```

### Use the engine in code

```ts
import { Specferry } from "@specferry/core";

const result = await Specferry.convert({ source: "./openapi.yaml", formats: ["postman", "bruno"] });
```

## Repository layout

```
specferry/
├── apps/
│   ├── web/            Next.js App Router frontend (talks to the API over HTTP only)
│   ├── api/            Express REST API (thin layer over @specferry/core)
│   └── cli/            `specferry` CLI (imports @specferry/core directly)
├── packages/
│   ├── core/           @specferry/core: the conversion engine and public API
│   ├── openapi/        @specferry/openapi: safe fetching, discovery, parsing, $ref resolution, extraction
│   ├── generators/
│   │   ├── postman/    @specferry/generator-postman: Postman Collection v2.1
│   │   └── bruno/      @specferry/generator-bruno: .bru files, bruno.json, environments
│   ├── shared/         @specferry/shared: domain types, Zod schemas, errors, helpers
│   └── config/         shared tsconfig and tsup presets
├── examples/           sample specs (OpenAPI 3.0, Swagger 2.0, multi-file OpenAPI 3.1)
├── test-support/       test helpers (Postman schema validation, Bruno parser)
├── docs/               architecture documentation
└── docker-compose.yml
```

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Builds the packages, then runs the API and web app in watch mode |
| `pnpm build` | Builds every package and app |
| `pnpm test` | Runs every test (engine, generators, CLI, API) |
| `pnpm typecheck` | Type-checks every workspace |
| `pnpm specferry <args>` | Runs the CLI from source |

## Testing

`pnpm test` runs about 140 tests with Vitest:

- **Postman output** is validated against the official Postman Collection v2.1.0 JSON Schema (bundled from `postmanlabs/schemas`).
- **Bruno output** is parsed with Bruno's own parser, `@usebruno/lang`, so every `.bru`, `folder.bru`, `collection.bru` and environment file is checked against the real grammar.
- **Discovery** covers Swagger UI `url`/`urls`/`configUrl`, NestJS inline `swaggerDoc`, Redoc/Scalar, and conventional path probing.
- **SSRF protection** is tested against private ranges, metadata endpoints, DNS answers, redirects, size limits and timeouts.
- **The CLI** runs as a real child process against a local Swagger UI server.
- **The API** is tested with Supertest, including NDJSON progress streaming and binary downloads.

## Security model

- The **hosted API** never fetches private, loopback, link-local or cloud-metadata addresses. Hostnames are checked, every DNS answer is validated at connect time (the socket is pinned to the checked IP, so DNS rebinding can't slip through), and redirects are re-validated hop by hop. Timeouts, response size limits, protocol restrictions, request-size limits, rate limiting, Helmet headers and a CORS allowlist also apply.
- File sources and `file:` references are disabled on the server.
- The **CLI** allows local addresses because it runs on your machine. That is what makes localhost conversion a first-class feature instead of a hole in the server. `--strict-network` turns the safe mode back on.
- Swagger UI pages are inspected statically. Their JavaScript is never executed.

## Docker

```bash
docker compose up --build      # web on :3000, API on :4000
```

No database is required. Conversions are stateless, and the API only keeps a short-lived in-memory cache so the analyze → generate flow fetches a remote spec once. MongoDB was left out on purpose because nothing in the core product needs persistence (see `docs/architecture.md`).

## Documentation

- [Architecture](docs/architecture.md)
- [Conversion engine (`@specferry/core`)](packages/core/README.md)
- [CLI](apps/cli/README.md)
- [REST API](apps/api/README.md)
- [Web app](apps/web/README.md)
- [Examples](examples/README.md)
