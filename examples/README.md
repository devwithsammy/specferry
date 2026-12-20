# Example specifications

| File | Covers |
| --- | --- |
| `bookstore-openapi3.yaml` | OpenAPI 3.0: server variables, tags, shared `$ref` parameters, path-level parameter inheritance, bearer + API key (including combined requirements and public endpoints), named request examples, multipart upload, cookie/header params, deprecated operations, `allOf`, `readOnly`, a recursive schema, HEAD |
| `petstore-swagger2.json` | Swagger 2.0: host/basePath/schemes, `body` and `formData` parameters, file upload, OAuth 2.0 implicit, API key, basic auth, `x-example`, response examples by media type |
| `multi-file/openapi.yaml` | OpenAPI 3.1 split across files: external path items, schemas and parameters, `type: [string, "null"]`, `examples` arrays, OAuth 2.0 client credentials, relative server URL |

Try them:

```bash
pnpm specferry analyze examples/bookstore-openapi3.yaml --list
pnpm specferry convert examples/multi-file/openapi.yaml --format both --output ./collections
```
