# Specferry API

A thin Express 5 layer over `@specferry/core`. It validates requests, calls the engine with an SSRF-safe network policy (and file access disabled), and returns JSON or binary files.

```bash
cp .env.example .env
pnpm --filter @specferry/api dev      # http://localhost:4000
pnpm --filter @specferry/api build && pnpm --filter @specferry/api start
```

## API docs

Swagger UI is served at [`/api/docs`](http://localhost:4000/api/docs). It is built with `swagger-jsdoc` from the `@openapi` comments above each route in `src/routes/index.ts`, plus the shared schemas in `src/docs/components.yaml`. Update the annotation when you add or change a route (tests check that every route is documented, every `$ref` resolves and the enums match the engine).

## Endpoints

All routes live under `/api/v1`. Request bodies are JSON and validated with the Zod schemas from `@specferry/shared`.

### `GET /health`
`{ "status": "ok", "version": "0.1.0", "uptimeSeconds": 12 }`

### `POST /specifications/discover`
```json
{ "url": "https://api.example.com/docs/" }
```
Returns `{ discovery: { specUrl, strategy, candidates, format }, metadata, endpoints }`.

### `POST /specifications/analyze`
```json
{ "source": { "type": "url", "url": "https://api.example.com/openapi.json" }, "options": { "groupBy": "tag" } }
```
`source` can also be `{ "type": "document", "content": "<json or yaml text>" | { ...object } }`. The response contains `metadata`, `statistics`, `discovery`, `servers`, `securitySchemes`, `services`, `endpoints` (parameters, request body examples, responses and security, with raw schemas stripped) and `warnings`.

**Streaming progress:** send `Accept: application/x-ndjson` to receive one JSON object per line:
```
{"type":"progress","event":{"stage":"discovering","status":"started","message":"…"}}
…
{"type":"result","data":{…analysis…}}        // or {"type":"error","status":422,"error":{…}}
```

### `POST /collections/preview`
Same body as analyze. Returns a compact list of the endpoints and services that would be generated with these options.

### `POST /collections/generate`
```json
{
  "source": { "type": "url", "url": "https://api.example.com/openapi.json" },
  "formats": ["postman", "bruno"],
  "options": { "endpointIds": ["get /users", "post /users"], "auth": { "type": "bearer" } }
}
```
Returns the file itself, not JSON:

| Formats | Body | Content-Type |
| --- | --- | --- |
| `["postman"]` | Postman Collection v2.1 | `application/json` |
| `["bruno"]` | Bruno collection ZIP | `application/zip` |
| both, or `splitByService` | ZIP bundle (`postman/…`, `bruno/…`) | `application/zip` |

Headers: `Content-Disposition`, `X-Specferry-Filename`, `X-Specferry-Endpoints`, `X-Specferry-Services`, `X-Specferry-Artifacts`, `X-Specferry-Warnings`.

## Errors

```json
{ "error": { "code": "BLOCKED_ADDRESS", "message": "…", "hint": "Run the Specferry CLI on your machine instead: npx specferry convert <url>", "requestId": "…" } }
```

| Status | Codes |
| --- | --- |
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_OPTIONS`, `INVALID_URL`, `UNSUPPORTED_PROTOCOL` |
| 413 | `PAYLOAD_TOO_LARGE`, `RESPONSE_TOO_LARGE` |
| 422 | `BLOCKED_ADDRESS`, `DISCOVERY_FAILED`, `PARSE_ERROR`, `INVALID_SPECIFICATION`, `UNSUPPORTED_VERSION`, `NO_ENDPOINTS`, `DNS_LOOKUP_FAILED` |
| 429 | `RATE_LIMITED` |
| 502 / 504 | `FETCH_FAILED`, `HTTP_ERROR`, `TOO_MANY_REDIRECTS` / `FETCH_TIMEOUT` |

## Security

- **SSRF:** private/reserved/metadata addresses are blocked. DNS answers are validated in the connect-time lookup, so the socket is pinned to the checked IP. Redirects are re-validated, only http/https is allowed, credentials in URLs are rejected, and timeouts and size caps apply. External `$ref`s go through the same fetcher.
- No local file access: file sources are excluded by validation and disabled in the engine.
- Helmet security headers, a CORS allowlist (`CORS_ORIGINS`), JSON body limit (`BODY_LIMIT`), global and per-conversion rate limits, and request IDs.
- Structured `pino` logging. Request bodies and auth headers are never logged.

## Configuration

See `.env.example`. Notable settings: `CORS_ORIGINS`, `BODY_LIMIT`, `RATE_LIMIT_GLOBAL`, `RATE_LIMIT_CONVERSION`, `CACHE_TTL_SECONDS`, `FETCH_TIMEOUT_MS`, `FETCH_MAX_BYTES` and `TRUST_PROXY`. `ALLOW_PRIVATE_NETWORKS` exists only for isolated self-hosted setups; never enable it on a public deployment.

## Structure

```
src/
├── app.ts              middleware stack and dependency wiring (createApp is used by tests)
├── server.ts           listen, timeouts, graceful shutdown
├── config/env.ts       Zod-validated environment
├── routes/             route table and rate limits
├── controllers/        HTTP concerns (NDJSON streaming, binary responses)
├── services/           ConversionService: orchestrates @specferry/core and the cache
├── repositories/       in-memory LRU/TTL analysis cache
├── middleware/         validation, error mapping, 404
└── lib/                logger, HTTP error mapping
```
