# Specferry web app

Next.js (App Router) frontend for Specferry. It contains **no conversion logic**: it talks to the Specferry API over HTTP and imports only types and Zod schemas from `@specferry/shared`.

```bash
cp .env.example .env.local          # NEXT_PUBLIC_API_URL=http://localhost:4000
pnpm --filter @specferry/shared build  # once
pnpm --filter @specferry/web dev       # http://localhost:3000
```

## Flow

1. **Source.** Paste a URL, paste a document, or upload a file. Localhost and private URLs are detected in the browser and handed off to the CLI with a ready-to-copy command; they are never sent to the server.
2. **Progress.** `POST /specifications/analyze` with `Accept: application/x-ndjson`. Each stage in the progress list is driven by a real engine event. There are no simulated percentages.
3. **Explorer.** Services rail with tri-state checkboxes, a filterable endpoint list, and expandable details (parameters, body example, responses, auth).
4. **Export.** `POST /collections/generate` with the selected `endpointIds`. The response is a binary file and is saved straight to disk.

## Stack

Next.js 15, React 19, Tailwind CSS v4, shadcn-style components on Radix primitives (`components/ui`, see `components.json`), Lucide icons, TanStack Query (mutations), Zustand (generator state), React Hook Form + Zod (form validation), next-themes, IBM Plex via `@fontsource` (self-hosted, so no external font requests).

## Design system

The visual identity takes its cue from technical drawings, because specifications are the blueprints of an API.

| Token | Light ("Drafting") | Dark ("Blueprint") | Use |
| --- | --- | --- | --- |
| `paper` | `#F5F7FA` | `#0C1422` | page background |
| `surface` | `#FFFFFF` | `#111B2D` | panels |
| `ink` | `#121722` | `#E5EBF5` | text |
| `graphite` | `#586174` | `#8C98AE` | secondary text |
| `rule` | `#D9DEE7` | `#22304A` | borders |
| `cobalt` | `#2B54E6` | `#7A98FF` | the single accent: actions, focus, selection |

- **Type:** IBM Plex in three widths. Plex Sans Condensed for headlines, Plex Sans for the interface, and Plex Mono only for real code (paths, commands, JSON).
- **Signature details:** a blueprint grid and corner registration ticks frame the generator. They appear once and nowhere else.
- **HTTP methods** reuse palette hues (GET verdigris, POST cobalt, PUT violet, PATCH amber, DELETE red) at small sizes, so they inform without shouting.
- Keyboard focus is always visible, `prefers-reduced-motion` is respected, and layouts are tuned from 360 px to wide desktop.

## Structure

```
app/                     layout, page, providers, global tokens (globals.css)
components/generator/    form, advanced options, local-mode hand-off, progress, results, explorer
components/marketing/    example preview, how it works, CLI and engine sections
components/ui/           shadcn-style primitives (button, input, tabs, switch, checkbox, tooltip…)
lib/api.ts               typed API client (NDJSON progress stream, binary download)
lib/store.ts             Zustand store for the conversion workflow
```
