# specferry (CLI)

Convert Swagger/OpenAPI docs into Postman and Bruno collections from your terminal. This includes docs served from **localhost**, VPNs and private networks, because the conversion engine runs on your machine. The hosted backend is never involved.

```bash
npx specferry convert http://localhost:4004/api/docs/ --format both
```

## Commands

### `specferry convert [source]`

`source` can be a spec URL, a Swagger UI or Redoc page URL, or a path to a `.json`, `.yaml` or `.yml` file.

```bash
specferry convert https://api.example.com/openapi.json
specferry convert http://localhost:4004/api/docs/
specferry convert ./openapi.json --format bruno
specferry convert ./openapi.json --format postman
specferry convert ./openapi.json --format both --output ./collections
```

By default, files go to `./collections`. Postman is written as `<name>.postman_collection.json`. Bruno is written as an importable folder (use **Open Collection** in Bruno), or as a `.zip` with `--bruno-zip`.

| Flag | Description |
| --- | --- |
| `-f, --format <postman\|bruno\|both>` | Output format (default `both`) |
| `-o, --output <dir>` | Output directory (default `./collections`) |
| `--bruno-zip` | Write the Bruno collection as a ZIP |
| `--zip` | Bundle all output into one ZIP |
| `--force` | Overwrite existing files |
| `-n, --name`, `--description` | Collection name / description |
| `-g, --group-by <tag\|path\|none>` | Folder layout (default `tag`) |
| `--split` | One collection per service |
| `-m, --methods GET,POST` | Only these methods |
| `-s, --services users,orders` | Only these services (tags) |
| `-e, --endpoints "get /users,post /users"` | Only these endpoints |
| `--no-deprecated` / `--no-examples` / `--no-response-examples` / `--no-descriptions` | Leave things out |
| `--base-url <url>` | Override the `baseUrl` variable |
| `--var name=value` | Extra variable (repeatable) |
| `--auth <inherit\|none\|bearer\|basic\|apikey>` | Auth override (default: from the spec) |
| `--token`, `--username`, `--password`, `--api-key-name`, `--api-key-in`, `--api-key-value` | Auth values |
| `--env <name>` | Bruno environment name (default `Default`) |
| `-H, --header "Name: value"` | Header used to fetch protected docs (repeatable) |
| `--timeout <ms>` | Request timeout (default 15000) |
| `--strict-network` | Refuse private/local addresses (SSRF-safe mode) |
| `--json` | Machine-readable summary on stdout |
| `-q, --quiet` | Only print errors |
| `-i, --interactive` | Prompt for formats, name and output directory |

### `specferry analyze <source>`

Prints metadata, auth schemes and services without writing files. Add `--list` to show every endpoint, or `--json` for the full analysis.

### `specferry discover <url>`

Finds the OpenAPI document behind a docs page and prints its URL.

## CI usage

Output is non-interactive when stdout/stderr are not TTYs or `CI` is set. Human output goes to stderr, and `--json` output goes to stdout.

```bash
npx specferry convert "$SPEC_URL" --format both --output ./collections --force --json > specferry.json
```

### Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected error |
| 2 | Invalid usage or options |
| 3 | Source problem: not found, unreachable, blocked, discovery failed |
| 4 | Invalid or unsupported specification |
| 5 | Nothing to generate (filters matched no endpoints) |
| 6 | Output could not be written (exists without `--force`, permissions) |

## Development

```bash
pnpm --filter specferry dev convert ../../examples/bookstore-openapi3.yaml   # from source
pnpm --filter specferry build && node bin/specferry.js --help                   # bundled build
```

The build bundles the `@specferry/*` workspace packages into `dist/` (third-party dependencies stay external), so the package can be published to npm on its own with `pnpm --filter specferry publish`.
